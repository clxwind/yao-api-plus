/**
 * 统一 OpenAPI / JSON Schema 解析层（框架无关、纯函数、可独立测试）。
 *
 * 设计原则：
 * - 原始 OpenAPI 数据是事实来源：所有解析结果都保留对原始 schema 的引用（`raw`）。
 * - 不做破坏性归一化：不折叠 type 数组、不删除 3.0 nullable、不扁平化 anyOf/oneOf/allOf。
 * - 「不确定」就返回 undefined / 标记，而不是猜测一个布尔值或伪造类型。
 * - 循环检测基于当前解析路径（栈），同一模型被多个兄弟字段复用不会被判为循环。
 * - 不处理外部 $ref（http(s):// 或跨文件），遇到时明确标记为 unresolvable。
 *
 * 分层：
 * 1. resolveSchema     —— 解 $ref，得到「被引用 schema + 引用链」
 * 2. inspectSchema     —— 单节点语义：类型文本、可空性、默认值、约束、组合分支
 * 3. buildObjectFields —— object schema → FieldNode[]（树形字段表格的数据基础）
 * 4. resolveOperationParameters —— PathItem / Operation 两级参数合并
 * 5. resolveRequestBody / resolveResponses —— 多 Content-Type、多状态码
 */

import type {
  JSONSchema,
  MediaTypeObject,
  OpenAPISpec,
  OperationObject,
  ParameterObject,
  ParameterObjectOrRef,
  PathItemObject,
  ReferenceObject,
  RequestBodyObject,
  ResponseObject,
  SchemaObject,
  SchemaPrimitiveType
} from '@/types/openapi'

// ---------------------------------------------------------------------------
// 基础判定
// ---------------------------------------------------------------------------

/** 规范内 $ref：JSON Pointer 形式 `#/a/b`，或空片段 `#`（指向整个文档） */
export function isInternalRef(ref: string | undefined): boolean {
  return isDocumentRef(ref)
}

/** 文档内引用：`#`（整个文档）或 `#/...`（JSON Pointer 片段） */
export function isDocumentRef(ref: string | undefined): boolean {
  return ref === '#' || (typeof ref === 'string' && ref.startsWith('#/'))
}

/**
 * 文档内但暂不支持的引用形式：`#Foo`（JSON Schema 2020-12 `$anchor`，OpenAPI 3.1 允许）。
 * 本解析层不实现 `$anchor` 查找，遇到时明确标记为 unsupported 而非 external。
 */
export function isUnsupportedRef(ref: string | undefined): boolean {
  return typeof ref === 'string' && ref.startsWith('#') && !isDocumentRef(ref)
}

/** 外部引用：不以 `#` 开头（http/https/file/绝对或相对路径，可带 `#fragment`） */
export function isExternalRef(ref: string | undefined): boolean {
  if (!ref) return false
  return !ref.startsWith('#')
}

export function isRefObject(schema: unknown): schema is ReferenceObject {
  return !!schema && typeof schema === 'object' && typeof (schema as ReferenceObject).$ref === 'string'
}

export function isBooleanSchema(schema: unknown): schema is boolean {
  return typeof schema === 'boolean'
}

export function isSchemaObject(schema: unknown): schema is SchemaObject {
  return !!schema && typeof schema === 'object' && !isRefObject(schema)
}

/** 引用对象中除 $ref 外是否还携带其他关键字（3.1 允许 $ref 与 summary/description 并存） */
export function refHasSiblings(ref: ReferenceObject): boolean {
  return Object.keys(ref).some((k) => k !== '$ref')
}

// ---------------------------------------------------------------------------
// 1. $ref 解析
// ---------------------------------------------------------------------------

/** 引用所处的对象类型：Schema 与 Parameter / RequestBody / Response 的对象形状不同 */
export type ResolveKind = 'schema' | 'parameter' | 'requestBody' | 'response'

export interface ResolvedSchema<T = JSONSchema> {
  /** 解析后的最终 schema（经过完整引用链）；无法解析时为 undefined */
  schema?: T
  /** 原始引用对象（若输入本身不是引用，则为 undefined） */
  ref?: string
  /** 引用链（含起点），例如 ['#/components/schemas/A', '#/components/schemas/B'] */
  refChain: string[]
  /** 被引用 schema 在 components 中的短名（最后一个可解析引用的指针末段） */
  refName?: string
  /** 引用无法解析（不存在 / 外部 / 暂不支持 / 对象形状不匹配 / 环形引用自身） */
  unresolvable: boolean
  /**
   * 无法解析的原因：
   * - not-found：文档内指针存在但目标不存在
   * - external：外部引用（不自动联网）
   * - unsupported：文档内但暂不支持的引用形式（如 `#anchor`）
   * - wrong-kind：目标可解析，但不是所期待的对象形状（如把 schema 当 parameter 引用）
   * - cyclic-self：引用链自身成环（A → B → A）
   */
  reason?: 'not-found' | 'external' | 'unsupported' | 'wrong-kind' | 'cyclic-self'
  /**
   * 引用链上每一跳 `$ref` 同级的其他关键字（剔除 $ref 后原样保留，由调用方按版本规则取舍）。
   * 顺序：越靠前越接近使用点。3.1 Schema Object 中这些字段与被引用 schema 合取；
   * 3.0 Reference Object 中应被忽略。
   */
  siblings: SchemaObject[]
}

/** 按 RFC 6901 §6 解码单个 pointer token：先百分号解码，再 `~1`→`/`、`~0`→`~` */
function decodePointerToken(raw: string): string {
  let s = raw
  try {
    s = decodeURIComponent(raw)
  } catch {
    // 非法百分号编码：按原样处理，交由查找失败兜底
  }
  return s.replace(/~1/g, '/').replace(/~0/g, '~')
}

/** 解析 JSON Pointer（仅处理规范内 `#/a/b/c`），`~1` → `/`、`~0` → `~` */
export function resolveJsonPointer(spec: OpenAPISpec, pointer: string): unknown {
  if (pointer === '#') return spec
  if (!pointer.startsWith('#/')) return undefined
  const parts = pointer.slice(2).split('/')
  let cur: unknown = spec
  for (const raw of parts) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[decodePointerToken(raw)]
  }
  return cur
}

/** 目标对象是否符合所期待的引用类型（仅用于非 schema 的对象引用） */
function matchesKind(target: unknown, kind: ResolveKind): boolean {
  if (!target || typeof target !== 'object' || Array.isArray(target)) return false
  const o = target as Record<string, unknown>
  switch (kind) {
    case 'parameter':
      return typeof o.name === 'string' && typeof o.in === 'string'
    case 'requestBody':
      return !!o.content && typeof o.content === 'object'
    case 'response':
      return typeof o.description === 'string' || !!o.content || !!o.headers
    default:
      return true
  }
}

/**
 * 解析引用链，返回最终 schema。
 *
 * - 不修改输入；不会递归解析 schema 内部的嵌套 $ref（由 inspect / buildFields 负责）。
 * - 支持任意文档内 JSON Pointer（不限于 `#/components/...`），按 RFC 6901 解码 token；
 *   对非 schema 的对象引用，解析后按对象形状校验（不匹配 → wrong-kind），而非按路径前缀拒绝。
 * - 检测「引用链自身成环」（A → B → A）；「A 的属性引用 A」不视为错误。
 * - 3.1 允许 `$ref` 与其他关键字并存：此处只返回被引用 schema，同级字段由调用方按版本规则处理。
 */
export function resolveSchema(
  input: JSONSchema | undefined,
  spec: OpenAPISpec | null | undefined,
  kind: ResolveKind = 'schema'
): ResolvedSchema {
  const refChain: string[] = []
  const siblings: SchemaObject[] = []
  let cur: unknown = input
  let ref: string | undefined
  let refName: string | undefined

  while (isRefObject(cur)) {
    const target = cur.$ref
    // 记录本跳 $ref 的同级字段（3.1 允许与关键字并存并合取；3.0 应忽略，由调用方按版本决定）
    const { $ref: _ignored, ...rest } = cur as ReferenceObject & Record<string, unknown>
    if (Object.keys(rest).length) siblings.push(rest as SchemaObject)
    if (refChain.includes(target)) {
      return { refChain: [...refChain, target], siblings, unresolvable: true, reason: 'cyclic-self', ref, refName }
    }
    refChain.push(target)
    if (!isDocumentRef(target)) {
      return {
        refChain,
        siblings,
        unresolvable: true,
        reason: isUnsupportedRef(target) ? 'unsupported' : 'external',
        ref: target
      }
    }
    if (!spec) {
      return { refChain, siblings, unresolvable: true, reason: 'not-found', ref: target }
    }
    const next = resolveJsonPointer(spec, target)
    if (next === undefined) {
      return { refChain, siblings, unresolvable: true, reason: 'not-found', ref: target, refName: pointerName(target) }
    }
    // 非 schema 的对象引用：目标若本身仍是引用对象则继续沿链解析；否则按形状校验
    if (kind !== 'schema' && !isRefObject(next) && !matchesKind(next, kind)) {
      return { refChain, siblings, unresolvable: true, reason: 'wrong-kind', ref: target, refName: pointerName(target) }
    }
    ref = target
    refName = pointerName(target)
    cur = next
  }

  if (refChain.length === 0) {
    return { schema: input, refChain, siblings, unresolvable: false }
  }
  return { schema: cur as JSONSchema, ref, refName, refChain, siblings, unresolvable: false }
}

function pointerName(pointer: string): string {
  const last = pointer.slice(2).split('/').pop() ?? ''
  return decodePointerToken(last)
}

// ---------------------------------------------------------------------------
// 2. 单节点语义：类型 / 可空 / 默认值 / 约束
// ---------------------------------------------------------------------------

/** 可空性三态：true=允许 null，false=明确不允许，undefined=无法判定（保留未知） */
export type Nullable = boolean | undefined

/** 「默认值是否存在」与「默认值为何」分开表达，区分 不存在 与 显式 default: null */
export interface DefaultValue {
  /** schema 中是否显式出现 default 关键字 */
  has: boolean
  /** 显式 default 的值（可能是 null） */
  value?: unknown
}

export type Combinator = 'allOf' | 'anyOf' | 'oneOf'

/** 组合关键字的一个分支（原样保留，不扁平化） */
export interface CombinatorBranch {
  /** 分支原始 schema（可能是 $ref / boolean / object） */
  raw: JSONSchema
  /** 若分支是 $ref，其解析信息 */
  resolved: ResolvedSchema
  /** 分支的类型文本（供展示） */
  typeText: string
}

/**
 * 约束项的类型（语言无关）。界面按当前语言渲染（见 i18n/labels.ts 的 constraintLabel）：
 * - range / gt / gte / lt / lte / extra 为中性符号文本（"1 ~ 10"、"> 0"、"{keyword}: {value}"），无需翻译；
 * - 其余类型对应消息键 `constraint.{kind}`，params 为插值参数。
 */
export type ConstraintKind =
  | 'range'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'multipleOf'
  | 'minLength'
  | 'maxLength'
  | 'charsRange'
  | 'pattern'
  | 'minItems'
  | 'maxItems'
  | 'itemsRange'
  | 'uniqueItems'
  | 'minProperties'
  | 'maxProperties'
  | 'propsRange'
  | 'noExtraProperties'
  | 'enum'
  | 'const'
  | 'extra'

/** 展示用约束项：kind + params 为结构化描述（不依赖界面语言）；raw 为原始关键字与值（供 tooltip 查看） */
export interface ConstraintItem {
  kind: ConstraintKind
  params: Record<string, unknown>
  raw?: string
}

export interface ConstraintSummary {
  /** 已格式化的约束（如 "≥ 1"、"3 ~ 32 个字符"、"正则约束"） */
  items: ConstraintItem[]
  /** 原始约束关键字（便于 UI 分列展示） */
  raw: Pick<
    SchemaObject,
    | 'minLength'
    | 'maxLength'
    | 'pattern'
    | 'minimum'
    | 'maximum'
    | 'exclusiveMinimum'
    | 'exclusiveMaximum'
    | 'multipleOf'
    | 'minItems'
    | 'maxItems'
    | 'uniqueItems'
    | 'minProperties'
    | 'maxProperties'
    | 'additionalProperties'
  >
}

/** 未建模但属于约束语义的关键字（展示时保留原始定义，不静默丢弃） */
const EXTRA_CONSTRAINT_KEYS = [
  'contains',
  'minContains',
  'maxContains',
  'propertyNames',
  'dependentRequired',
  'dependentSchemas',
  'unevaluatedProperties',
  'unevaluatedItems'
] as const

function jsonText(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}

/**
 * 把原始约束关键字格式化为结构化约束项（集中实现，供所有表格复用；显示文案由界面按语言渲染）。
 *
 * 版本差异：`exclusiveMinimum/Maximum` 在 3.0 中为布尔（修饰 minimum/maximum），
 * 在 3.1 中为数值（独立边界）。按其**实际类型**识别，不依赖文档版本号。
 *
 * 合并规则（仅在不损失信息时合并）：minimum + maximum 且均非排他 → `range`；
 * minLength + maxLength → `charsRange`；minItems + maxItems → `itemsRange`；
 * minProperties + maxProperties → `propsRange`。排他边界单独输出为 `gt` / `lt`，并保留 raw 供查看。
 */
export function formatConstraints(raw: ConstraintSummary['raw']): ConstraintItem[] {
  const out: ConstraintItem[] = []
  const has = (k: keyof ConstraintSummary['raw']) => raw[k] !== undefined
  const add = (kind: ConstraintKind, params: Record<string, unknown> = {}, r?: string) =>
    out.push(r ? { kind, params, raw: r } : { kind, params })

  // ---- 数值 ----
  const exMin = raw.exclusiveMinimum
  const exMax = raw.exclusiveMaximum
  const minExclusive = exMin === true // 3.0 布尔
  const maxExclusive = exMax === true
  const exMinNum = typeof exMin === 'number' ? exMin : undefined // 3.1 数值
  const exMaxNum = typeof exMax === 'number' ? exMax : undefined
  if (has('minimum') && has('maximum') && !minExclusive && !maxExclusive) {
    add('range', { min: raw.minimum, max: raw.maximum }, `minimum: ${jsonText(raw.minimum)}, maximum: ${jsonText(raw.maximum)}`)
  } else {
    if (has('minimum')) {
      add(minExclusive ? 'gt' : 'gte', { value: raw.minimum }, `minimum: ${jsonText(raw.minimum)}${minExclusive ? ', exclusiveMinimum: true' : ''}`)
    }
    if (has('maximum')) {
      add(maxExclusive ? 'lt' : 'lte', { value: raw.maximum }, `maximum: ${jsonText(raw.maximum)}${maxExclusive ? ', exclusiveMaximum: true' : ''}`)
    }
  }
  if (exMinNum !== undefined) add('gt', { value: exMinNum }, `exclusiveMinimum: ${exMinNum}`)
  if (exMaxNum !== undefined) add('lt', { value: exMaxNum }, `exclusiveMaximum: ${exMaxNum}`)
  if (has('multipleOf')) add('multipleOf', { value: raw.multipleOf }, `multipleOf: ${jsonText(raw.multipleOf)}`)

  // ---- 字符串 ----
  if (has('minLength') && has('maxLength')) {
    add('charsRange', { min: raw.minLength, max: raw.maxLength }, `minLength: ${raw.minLength}, maxLength: ${raw.maxLength}`)
  } else if (has('minLength')) {
    add('minLength', { value: raw.minLength }, `minLength: ${raw.minLength}`)
  } else if (has('maxLength')) {
    add('maxLength', { value: raw.maxLength }, `maxLength: ${raw.maxLength}`)
  }
  if (has('pattern')) add('pattern', {}, `pattern: ${jsonText(raw.pattern)}`)

  // ---- 数组 ----
  if (has('minItems') && has('maxItems')) {
    add('itemsRange', { min: raw.minItems, max: raw.maxItems }, `minItems: ${raw.minItems}, maxItems: ${raw.maxItems}`)
  } else if (has('minItems')) {
    add('minItems', { value: raw.minItems }, `minItems: ${raw.minItems}`)
  } else if (has('maxItems')) {
    add('maxItems', { value: raw.maxItems }, `maxItems: ${raw.maxItems}`)
  }
  if (raw.uniqueItems === true) add('uniqueItems', {}, 'uniqueItems: true')

  // ---- 对象 ----
  if (has('minProperties') && has('maxProperties')) {
    add('propsRange', { min: raw.minProperties, max: raw.maxProperties }, `minProperties: ${raw.minProperties}, maxProperties: ${raw.maxProperties}`)
  } else if (has('minProperties')) {
    add('minProperties', { value: raw.minProperties }, `minProperties: ${raw.minProperties}`)
  } else if (has('maxProperties')) {
    add('maxProperties', { value: raw.maxProperties }, `maxProperties: ${raw.maxProperties}`)
  }
  if (raw.additionalProperties === false) add('noExtraProperties', {}, 'additionalProperties: false')
  return out
}

export interface SchemaInfo {
  /** 输入的原始 schema（未经修改） */
  raw: JSONSchema | undefined
  /** 解析 $ref 后的实际 schema（可能为 boolean / undefined） */
  schema?: JSONSchema
  /** 原始 schema 的 $ref 解析结果 */
  resolution: ResolvedSchema
  /** 引用短名（如 OrderCreate），非引用时为 undefined */
  refName?: string
  /** 类型文本：'string' | 'string | null' | 'object' | 'array' | 'OrderCreate' | 'any' | ... */
  typeText: string
  /** 模型名（引用名 或 schema.title），便于 UI 以「模型」维度展示 */
  modelName?: string
  /** 是否无类型约束（空 schema / 仅注解 / true）：等价于 any，允许 null */
  isAny: boolean
  /** 是否允许 null（三态） */
  nullable: Nullable
  /** 是否为 3.1 type 数组写法 */
  typeIsArray: boolean
  /** 声明的基本类型（type 数组会全部列出）；组合/any/boolean 时为空数组 */
  primitiveTypes: SchemaPrimitiveType[]
  default: DefaultValue
  enumValues?: unknown[]
  constValue?: { exists: true; value: unknown }
  constraints: ConstraintSummary
  description?: string
  title?: string
  example?: unknown
  examples?: unknown[]
  deprecated: boolean
  readOnly: boolean
  writeOnly: boolean
  format?: string
  contentMediaType?: string
  /** 组合分支（仅当存在对应关键字时） */
  combinators?: Partial<Record<Combinator, CombinatorBranch[]>>
  /** oneOf / anyOf 的判别字段（FastAPI discriminated union 会生成） */
  discriminator?: { propertyName: string; mapping?: Record<string, string> }
  not?: SchemaInfo
  /** object 的 additionalProperties（原始），缺省等价于 true */
  additionalProperties?: JSONSchema
  /** array 的 items（原始） */
  items?: JSONSchema | JSONSchema[]
  prefixItems?: JSONSchema[]
  requiredFields: string[]
}

const PRIMITIVES: SchemaPrimitiveType[] = [
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
  'null'
]

function toPrimitiveType(t: unknown): SchemaPrimitiveType | undefined {
  return typeof t === 'string' && (PRIMITIVES as string[]).includes(t) ? (t as SchemaPrimitiveType) : undefined
}

/** 从 schema.type 提取基本类型列表（兼容 3.0 单值与 3.1 数组） */
export function extractPrimitiveTypes(schema: SchemaObject | undefined): SchemaPrimitiveType[] {
  if (!schema) return []
  const t = (schema as SchemaObject).type
  if (typeof t === 'string') {
    const p = toPrimitiveType(t)
    return p ? [p] : []
  }
  if (Array.isArray(t)) {
    return t.map(toPrimitiveType).filter((x): x is SchemaPrimitiveType => x !== undefined)
  }
  return []
}

/** 无类型约束：true 布尔 schema，或没有任何「类型 / 组合 / 结构」关键字的 object schema */
export function isUntypedSchema(schema: JSONSchema | undefined): boolean {
  if (schema === true) return true
  if (!schema || typeof schema !== 'object') return false
  const s = schema as SchemaObject
  if (s.type !== undefined) return false
  if (s.allOf || s.anyOf || s.oneOf || s.not) return false
  if (s.properties || s.items || s.prefixItems) return false
  if (s.additionalProperties !== undefined && s.additionalProperties !== true) return false
  if (s.enum || s.const !== undefined) return false
  return true
}

// ---------------------------------------------------------------------------
// 三态逻辑（true / false / undefined=未知）
// ---------------------------------------------------------------------------

/** 合取：任一 false → false；全部 true → true；否则未知。空集为真（无约束） */
function andAll(results: Nullable[]): Nullable {
  if (results.some((r) => r === false)) return false
  if (results.every((r) => r === true)) return true
  return undefined
}

/** 析取：任一 true → true；全部 false → false；否则未知 */
function orAll(results: Nullable[]): Nullable {
  if (results.some((r) => r === true)) return true
  if (results.every((r) => r === false)) return false
  return undefined
}

/**
 * 恰好一个（oneOf）：null 合法当且仅当恰好一个分支允许 null。
 * - 已知允许的分支 ≥ 2 → false（null 至少匹配两支，违反 exactly-one）
 * - 恰好 1 支已知允许且无未知分支 → true
 * - 0 支已知允许且无未知分支 → false
 * - 其余（存在未知分支使结果可能为 0/1/≥2）→ undefined
 */
function xorAll(results: Nullable[]): Nullable {
  const t = results.filter((r) => r === true).length
  const u = results.filter((r) => r === undefined).length
  if (t >= 2) return false
  if (t === 1 && u === 0) return true
  if (t === 0 && u === 0) return false
  return undefined
}

/** 否定：true↔false，未知保持未知 */
function notN(r: Nullable): Nullable {
  return r === undefined ? undefined : !r
}

/** OpenAPI 文档版本：'3.0' | '3.1'；无法判定（缺失 / Swagger 2.0 / 未知）时为 undefined */
export type SpecVersion = '3.0' | '3.1' | undefined

export function detectSpecVersion(spec: OpenAPISpec | null | undefined): SpecVersion {
  const v = spec?.openapi
  if (typeof v !== 'string') return undefined
  if (v.startsWith('3.0')) return '3.0'
  if (v.startsWith('3.1')) return '3.1'
  return undefined
}

/**
 * OpenAPI 3.0 `nullable: true` 是否生效：仅在同级显式定义了 `type` 时才生效（3.0 规范原文），
 * 且 3.1 已移除该关键字（3.1 文档中一律忽略）。版本未知时按 3.0 语义处理（兼容大量 3.0 风格文档）。
 */
function nullableApplies(s: SchemaObject, version: SpecVersion): boolean {
  if (s.nullable !== true) return false
  if (s.type === undefined) return false
  return version !== '3.1'
}

/** 同级关键字合取判定（不含 $ref 处理） */
function evaluateKeywordNullable(s: SchemaObject, spec: OpenAPISpec | null, stack: string[]): Nullable {
  const version = detectSpecVersion(spec)
  const results: Nullable[] = []

  // type：含 null → 允许；不含 → 禁止（3.0 nullable 可放宽）；存在但无法识别 → 未知
  const types = extractPrimitiveTypes(s)
  if (types.length) {
    let t: Nullable = types.includes('null')
    if (t === false && nullableApplies(s, version)) t = true
    results.push(t)
  } else if (s.type !== undefined) {
    results.push(undefined)
  }

  // enum / const：值集合决定 null 是否被排除（与 type 合取，例如 type 含 null 但 enum 不含 → false）
  if (Array.isArray(s.enum) && s.enum.length) results.push(s.enum.includes(null))
  if (s.const !== undefined) results.push(s.const === null)

  // 组合关键字：按各自语义组合分支的三态结果
  if (s.anyOf) results.push(orAll(s.anyOf.map((b) => evaluateNullable(b, spec, stack))))
  if (s.oneOf) results.push(xorAll(s.oneOf.map((b) => evaluateNullable(b, spec, stack))))
  if (s.allOf) results.push(andAll(s.allOf.map((b) => evaluateNullable(b, spec, stack))))
  if (s.not !== undefined) results.push(notN(evaluateNullable(s.not as JSONSchema, spec, stack)))

  // 无任何约束 null 的关键字（空 schema / 仅注解 / 仅结构关键字）→ 任意值包括 null 均合法
  return andAll(results)
}

/**
 * 判定单个 schema 是否允许 null（三态：true / false / undefined=无法可靠判定）。
 *
 * 语义模型：同级所有关键字**合取**（JSON Schema 语义），各关键字给出三态结果后用 andAll 合并：
 * - type：含 null 允许、不含禁止；3.0 `nullable` 仅在同级有 type 时放宽 type；3.1 忽略 nullable
 * - enum / const：值集合是否包含 null（与 type 合取，不被 type 的 null 覆盖）
 * - anyOf 析取、oneOf 恰好一支、allOf 合取、not 取反
 * - properties / items / format / 数值约束等不约束 null → 不参与判定
 * - 无任何约束关键字 → true（any）
 * - $ref：解析后判定；3.1 Schema Object 的 $ref 可与约束关键字并存，**引用链每一跳**的同级
 *   约束都与被引用 schema 合取；3.0 Reference Object 的同级字段按 JSON Reference 必须忽略
 * - 引用无法解析 / 路径成环 / 存在无法判定的分支 → undefined
 */
export function evaluateNullable(schema: JSONSchema | undefined, spec: OpenAPISpec | null, stack: string[] = []): Nullable {
  if (schema === true) return true
  if (schema === false) return false
  if (!schema) return undefined
  if (isRefObject(schema)) {
    const r = resolveSchema(schema, spec)
    if (r.unresolvable || r.schema === undefined) return undefined
    if (r.ref && stack.includes(r.ref)) return undefined
    const refResult = evaluateNullable(r.schema, spec, r.ref ? [...stack, r.ref] : stack)
    const version = detectSpecVersion(spec)
    // 3.0 Reference Object：$ref 之外的字段必须被忽略（JSON Reference）
    if (version === '3.0' || !r.siblings.length) return refResult
    // 3.1：每一跳的同级约束关键字都与被引用 schema 合取（等价于逐层 allOf）
    return andAll([refResult, ...r.siblings.map((sb) => evaluateKeywordNullable(sb, spec, stack))])
  }
  return evaluateKeywordNullable(schema as SchemaObject, spec, stack)
}

/** 类型文本：保留 type 数组的联合写法与 null；组合关键字按原语义呈现 */
export function schemaTypeText(
  schema: JSONSchema | undefined,
  spec: OpenAPISpec | null,
  stack: string[] = []
): string {
  if (schema === true) return 'any'
  if (schema === false) return 'never'
  if (!schema) return 'unknown'
  if (isRefObject(schema)) {
    const r = resolveSchema(schema, spec)
    if (r.unresolvable) return `${r.ref ?? '?'} (unresolved)`
    if (stack.includes(r.ref!)) return pointerName(r.ref!)
    return schemaTypeText(r.schema, spec, [...stack, r.ref!])
  }
  const s = schema as SchemaObject
  const types = extractPrimitiveTypes(s)
  if (types.length) {
    const parts = [...types]
    if (nullableApplies(s, detectSpecVersion(spec)) && !parts.includes('null')) parts.push('null')
    return parts.join(' | ')
  }
  if (isUntypedSchema(s)) return 'any'
  if (s.enum && s.enum.length) {
    const kinds = new Set(s.enum.map((v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)))
    return `enum(${[...kinds].join(' | ')})`
  }
  if (s.const !== undefined) return `const(${s.const === null ? 'null' : typeof s.const})`
  if (s.properties || s.additionalProperties !== undefined || s.required?.length) return 'object'
  if (s.items || s.prefixItems) return 'array'
  if (s.allOf) return 'allOf'
  if (s.anyOf) return 'anyOf'
  if (s.oneOf) return 'oneOf'
  if (s.not) return 'not'
  return 'unknown'
}

/** 模型名：引用短名优先，其次 title，其次 example 对象的 title */
export function schemaModelName(info: SchemaInfo): string | undefined {
  return info.refName ?? info.title
}

function buildConstraints(s: SchemaObject): ConstraintSummary {
  const raw: ConstraintSummary['raw'] = {}
  const set = (key: keyof ConstraintSummary['raw']) => {
    const v = s[key]
    if (v !== undefined) (raw as Record<string, unknown>)[key] = v
  }
  ;(
    [
      'minLength',
      'maxLength',
      'pattern',
      'minimum',
      'maximum',
      'exclusiveMinimum',
      'exclusiveMaximum',
      'multipleOf',
      'minItems',
      'maxItems',
      'uniqueItems',
      'minProperties',
      'maxProperties',
      'additionalProperties'
    ] as const
  ).forEach(set)
  // 未建模的约束关键字：以原始定义保留（中性文本 "{keyword}: {value}"）
  const extras: ConstraintItem[] = []
  for (const k of EXTRA_CONSTRAINT_KEYS) {
    if (s[k] !== undefined) {
      const value = jsonText(s[k])
      extras.push({ kind: 'extra', params: { keyword: k, value }, raw: `${k}: ${value}` })
    }
  }
  return { items: [...formatConstraints(raw), ...extras], raw }
}

function buildDefault(s: SchemaObject | undefined): DefaultValue {
  if (!s || typeof s !== 'object') return { has: false }
  return Object.prototype.hasOwnProperty.call(s, 'default') ? { has: true, value: s.default } : { has: false }
}

function buildCombinators(
  s: SchemaObject,
  spec: OpenAPISpec | null,
  stack: string[]
): SchemaInfo['combinators'] {
  const out: SchemaInfo['combinators'] = {}
  const build = (key: Combinator, branches: JSONSchema[] | undefined) => {
    if (!branches) return
    out[key] = branches.map((b) => {
      const resolved = resolveSchema(b, spec)
      return { raw: b, resolved, typeText: schemaTypeText(b, spec, stack) }
    })
  }
  build('allOf', s.allOf as JSONSchema[] | undefined)
  build('anyOf', s.anyOf as JSONSchema[] | undefined)
  build('oneOf', s.oneOf as JSONSchema[] | undefined)
  return Object.keys(out).length ? out : undefined
}

/**
 * 解析单个 schema 节点的语义（解析一层 $ref，不递归展开属性）。
 *
 * @param input    原始 schema（可能是 $ref）
 * @param spec     用于解析 $ref 的完整文档
 * @param stack    当前解析路径（引用指针栈），用于循环保护；调用方通常传 []
 */
export function inspectSchema(input: JSONSchema | undefined, spec: OpenAPISpec | null, stack: string[] = []): SchemaInfo {
  const raw = input
  const resolution = resolveSchema(input, spec)
  const schema = resolution.schema

  if (schema === false) {
    return {
      raw,
      schema,
      resolution,
      typeText: 'never',
      isAny: false,
      nullable: false,
      typeIsArray: false,
      primitiveTypes: [],
      default: { has: false },
      constraints: { items: [], raw: {} },
      deprecated: false,
      readOnly: false,
      writeOnly: false,
      requiredFields: []
    }
  }
  if (schema === true) {
    return {
      raw,
      schema,
      resolution,
      typeText: 'any',
      isAny: true,
      nullable: true,
      typeIsArray: false,
      primitiveTypes: [],
      default: { has: false },
      constraints: { items: [], raw: {} },
      deprecated: false,
      readOnly: false,
      writeOnly: false,
      requiredFields: []
    }
  }

  const s = (schema ?? {}) as SchemaObject
  const types = extractPrimitiveTypes(s)
  const nullable = evaluateNullable(input, spec, stack)
  const constraints = buildConstraints(s)

  // $ref 同级注解（使用点注解）优先于被引用 schema 的同名注解，沿引用链逐跳查找，
  // 越接近使用点的同级注解优先级越高：
  // - 3.1 Schema Object：$ref 可与任意关键字并存；
  // - 3.0 Reference Object：按 JSON Reference 其他字段必须被忽略，但 description 同级字段被
  //   主流工具（Swagger UI 等）广泛读取，且注解不影响校验语义，故仅保留 description；
  // - 版本未知：按 3.1 处理。
  const version = detectSpecVersion(spec)
  const findSibling = (key: string): { found: boolean; value?: unknown } => {
    for (const sb of resolution.siblings) {
      if (version === '3.0' && key !== 'description') continue
      if (Object.prototype.hasOwnProperty.call(sb, key)) return { found: true, value: (sb as Record<string, unknown>)[key] }
    }
    return { found: false }
  }
  const pick = <K extends 'title' | 'description' | 'default' | 'example' | 'examples' | 'deprecated' | 'readOnly' | 'writeOnly'>(
    key: K
  ): SchemaObject[K] => {
    const f = findSibling(key)
    if (f.found) return f.value as SchemaObject[K]
    return s[key]
  }
  const siblingDefault = findSibling('default')
  const siblingHasDefault = siblingDefault.found
  // 3.1：$ref 同级**约束**（minLength / enum / pattern 等）与被引用 schema 合取，需并入展示模型；
  // 3.0 Reference Object 的同级字段应被忽略
  const mergedConstraints =
    version === '3.0'
      ? constraints
      : {
          items: [...constraints.items, ...resolution.siblings.flatMap((sb) => buildConstraints(sb).items)],
          raw: constraints.raw
        }
  const siblingEnum =
    version === '3.0' || (s.enum && s.enum.length)
      ? undefined
      : resolution.siblings.find((sb) => Array.isArray(sb.enum) && sb.enum.length)?.enum
  const siblingConst =
    version === '3.0' || s.const !== undefined
      ? undefined
      : resolution.siblings.find((sb) => sb.const !== undefined)?.const

  const info: SchemaInfo = {
    raw,
    schema,
    resolution,
    refName: resolution.refName,
    typeText: schemaTypeText(input, spec, stack),
    isAny: isUntypedSchema(s) && !resolution.unresolvable,
    nullable,
    typeIsArray: Array.isArray(s.type),
    primitiveTypes: types,
    default: siblingHasDefault
      ? { has: true, value: siblingDefault.value }
      : buildDefault(s),
    constraints: mergedConstraints,
    description: pick('description'),
    title: pick('title'),
    example: pick('example'),
    examples: pick('examples'),
    deprecated: pick('deprecated') === true,
    readOnly: pick('readOnly') === true,
    writeOnly: pick('writeOnly') === true,
    format: s.format,
    contentMediaType: s.contentMediaType,
    requiredFields: Array.isArray(s.required) ? s.required.filter((x): x is string => typeof x === 'string') : []
  }
  if (s.enum) info.enumValues = s.enum
  else if (siblingEnum) info.enumValues = siblingEnum
  if (s.const !== undefined) info.constValue = { exists: true, value: s.const }
  else if (siblingConst !== undefined) info.constValue = { exists: true, value: siblingConst }
  if (s.not !== undefined) info.not = inspectSchema(s.not as JSONSchema, spec, stack)
  if (s.additionalProperties !== undefined) info.additionalProperties = s.additionalProperties as JSONSchema
  if (s.items !== undefined) info.items = s.items as JSONSchema | JSONSchema[]
  if (s.prefixItems) info.prefixItems = s.prefixItems as JSONSchema[]
  const comb = buildCombinators(s, spec, stack)
  if (comb) info.combinators = comb
  const disc = s.discriminator as { propertyName?: unknown; mapping?: unknown } | undefined
  if (disc && typeof disc === 'object' && typeof disc.propertyName === 'string') {
    info.discriminator = {
      propertyName: disc.propertyName,
      ...(disc.mapping && typeof disc.mapping === 'object' ? { mapping: disc.mapping as Record<string, string> } : {})
    }
  }
  return info
}

// ---------------------------------------------------------------------------
// 3. 字段展示模型（FieldNode）
// ---------------------------------------------------------------------------

/**
 * 字段种类：决定 UI 如何渲染一行。
 * - primitive：基本类型 / 枚举 / const / 带格式字符串
 * - object：有 properties 或 additionalProperties 的对象（children 为字段）
 * - array：数组（children 为元素结构，单个 FieldNode，name 为 '[item]'）
 * - dictionary：仅由 additionalProperties 定义值类型的字典（children 为单个值描述）
 * - combinator：anyOf / oneOf / allOf（candidates 为各分支）
 * - any：无类型约束（空 schema / 仅注解）
 * - unresolvable：$ref 无法解析（保留 ref 文本）
 * - recursive：循环引用（不再展开，保留 ref 文本）
 * - never：布尔 schema false
 */
export type FieldKind =
  | 'primitive'
  | 'object'
  | 'array'
  | 'dictionary'
  | 'combinator'
  | 'any'
  | 'unresolvable'
  | 'recursive'
  | 'never'

export interface FieldNode {
  /** 字段名；数组元素用 '[item]'，字典值用 '[value]'，根节点用 '(root)' */
  name: string
  /** 字段路径，如 'items[].product_id'，用于唯一 key 与循环检测 */
  path: string
  kind: FieldKind
  /** 类型文本（如 'string | null'、'integer'、'OrderCreate'、'any'） */
  typeText: string
  /** 模型名（引用名或 title） */
  modelName?: string
  /** 是否必填；对非对象字段（如数组元素）为 undefined */
  required: boolean | undefined
  /** 是否允许 null（三态） */
  nullable: Nullable
  default: DefaultValue
  description?: string
  enumValues?: unknown[]
  constValue?: unknown
  /** 约束项（结构化、语言无关；显示文案由界面按当前语言渲染） */
  constraints: ConstraintItem[]
  example?: unknown
  deprecated: boolean
  readOnly: boolean
  writeOnly: boolean
  format?: string
  contentMediaType?: string
  /** object：子字段；array：单个元素节点；dictionary：单个值节点 */
  children?: FieldNode[]
  /** combinator：候选分支；key 为 allOf / anyOf / oneOf */
  candidates?: Partial<Record<Combinator, FieldNode[]>>
  /** 引用信息（原始 $ref 文本与解析状态） */
  ref?: string
  unresolvableReason?: ResolvedSchema['reason']
  /** 节点所在层级（根为 0），供树组件默认展开策略使用 */
  depth: number
  /**
   * 简单可空联合标记：combinator 仅由「一个非 null 分支 + 一个 null 分支」构成（如 string | null），
   * UI 可直接显示简洁类型文本，无需展开候选分支。
   */
  simpleNullableUnion?: boolean
  /** oneOf / anyOf 的判别字段 */
  discriminator?: { propertyName: string; mapping?: Record<string, string> }
  /** 原始 schema（事实来源，供 UI 需要时读取未建模的关键字） */
  raw: JSONSchema | undefined
  /** 解析后的实际 schema（已解一层 $ref） */
  schema?: JSONSchema
}

/** 递归深度保护上限，防止恶意或极深的 schema 导致栈溢出 */
export const MAX_FIELD_DEPTH = 32

function primitiveNode(info: SchemaInfo, name: string, path: string, required: boolean | undefined): FieldNode {
  const node: FieldNode = {
    name,
    path,
    kind: 'primitive',
    typeText: info.typeText,
    modelName: schemaModelName(info),
    required,
    nullable: info.nullable,
    default: info.default,
    description: info.description,
    constraints: info.constraints.items,
    deprecated: info.deprecated,
    readOnly: info.readOnly,
    writeOnly: info.writeOnly,
    format: info.format,
    contentMediaType: info.contentMediaType,
    ref: info.resolution.ref,
    raw: info.raw,
    schema: info.schema,
    depth: 0
  }
  if (info.enumValues) node.enumValues = info.enumValues
  if (info.constValue) node.constValue = info.constValue.value
  if (info.example !== undefined) node.example = info.example
  if (info.discriminator) node.discriminator = info.discriminator
  return node
}

function baseNode(info: SchemaInfo, kind: FieldKind, name: string, path: string, required: boolean | undefined): FieldNode {
  return {
    ...primitiveNode(info, name, path, required),
    kind
  }
}

/**
 * 将任意 schema 转换为 FieldNode（递归）。
 *
 * @param input     原始 schema
 * @param spec      完整文档
 * @param name      节点显示名
 * @param path      节点路径（用于 key 与循环检测）
 * @param required  是否必填（父级 required 列表决定；根节点传 undefined）
 * @param stack     当前解析路径上的引用指针栈（循环检测只看路径，不看全局）
 * @param depth     当前深度
 */
function buildFieldNodeInternal(
  input: JSONSchema | undefined,
  spec: OpenAPISpec | null,
  name: string,
  path: string,
  required: boolean | undefined,
  stack: string[] = [],
  depth: number = 0
): FieldNode {
  const info = inspectSchema(input, spec, stack)

  // 引用无法解析：保留 ref 文本，明确标记，不伪造类型
  if (info.resolution.unresolvable) {
    return {
      ...baseNode(info, 'unresolvable', name, path, required),
      typeText: info.resolution.ref ?? 'unknown',
      ref: info.resolution.ref,
      unresolvableReason: info.resolution.reason
    }
  }

  // 循环引用：当前路径上已出现同一引用 → 停止展开，标记 recursive
  if (info.resolution.ref && stack.includes(info.resolution.ref)) {
    return {
      ...baseNode(info, 'recursive', name, path, required),
      typeText: info.refName ?? info.resolution.ref,
      ref: info.resolution.ref
    }
  }

  // 深度保护：超限后按 primitive 返回，类型文本仍保留
  if (depth >= MAX_FIELD_DEPTH) {
    return primitiveNode(info, name, path, required)
  }

  const nextStack = info.resolution.ref ? [...stack, info.resolution.ref] : stack

  if (info.schema === false) {
    return { ...baseNode(info, 'never', name, path, required), typeText: 'never', nullable: false }
  }
  if (info.schema === true || info.isAny) {
    return baseNode(info, 'any', name, path, required)
  }
  const s = info.schema as SchemaObject | undefined

  const hasCombinator = !!(s && (s.allOf || s.anyOf || s.oneOf))
  const types = info.primitiveTypes
  const isObjectLike =
    types.includes('object') ||
    (!types.length && !!(s?.properties || (s?.additionalProperties !== undefined && s.additionalProperties !== true)))

  // 组合关键字：保留分支关系，不做扁平化。若同时有 properties（allOf 常见写法），把字段也挂上
  if (hasCombinator) {
    const node = baseNode(info, 'combinator', name, path, required)
    node.candidates = {}
    const combinators = info.combinators ?? {}
    for (const key of ['allOf', 'anyOf', 'oneOf'] as Combinator[]) {
      const branches = combinators[key]
      if (!branches) continue
      node.candidates[key] = branches.map((b, i) =>
        buildFieldNode(b.raw, spec, `#${key}[${i}]`, `${path}.${key}[${i}]`, undefined, nextStack, depth + 1)
      )
    }
    // 简单可空联合：唯一的 anyOf/oneOf 恰好两支，其中一支为纯 null、另一支无 null
    const keys = Object.keys(node.candidates) as Combinator[]
    if (keys.length === 1 && (keys[0] === 'anyOf' || keys[0] === 'oneOf')) {
      const branches = node.candidates[keys[0]] ?? []
      const nullIdx = branches.findIndex((b) => b.kind === 'primitive' && b.typeText === 'null')
      const other = branches.find((_, i) => i !== nullIdx)
      if (branches.length === 2 && nullIdx !== -1 && other && !other.typeText.split(' | ').includes('null')) {
        node.simpleNullableUnion = true
      }
      const nonNull = branches.find((b) => b.typeText !== 'null')
      if (node.simpleNullableUnion && nonNull) {
        node.typeText = `${nonNull.typeText} | null`
        // 继承非 null 分支的 format / contentMediaType，便于文件等字段正确显示为 string<binary> | null
        node.format = nonNull.format
        node.contentMediaType = nonNull.contentMediaType
      }
    }
    if (s?.properties) {
      node.children = buildObjectFields(s, spec, path, nextStack, depth + 1)
    }
    return node
  }

  if (types.includes('array') && s?.items !== undefined) {
    const node = baseNode(info, 'array', name, path, required)
    const items = Array.isArray(s.items) ? (s.items[0] as JSONSchema | undefined) : (s.items as JSONSchema)
    node.children = [
      buildFieldNode(items, spec, '[item]', `${path}[]`, undefined, nextStack, depth + 1)
    ]
    return node
  }

  if (isObjectLike) {
    const onlyAdditional =
      !s?.properties && s?.additionalProperties !== undefined && s.additionalProperties !== true
    if (onlyAdditional) {
      const node = baseNode(info, 'dictionary', name, path, required)
      node.children = [
        buildFieldNode(s.additionalProperties as JSONSchema, spec, '[value]', `${path}{}`, undefined, nextStack, depth + 1)
      ]
      return node
    }
    const node = baseNode(info, 'object', name, path, required)
    // 仅 additionalProperties: true 且无 properties 的对象（如 dict[str, Any]）没有任何可展开的字段，
    // 不输出空 children，让 UI 以「无结构定义」呈现而非「空对象」
    const fields = buildObjectFields(s as SchemaObject, spec, path, nextStack, depth + 1)
    if (fields.length) node.children = fields
    return node
  }

  return primitiveNode(info, name, path, required)
}

/**
 * 将任意 schema 转换为 FieldNode（递归）。所有返回分支统一在此写入 depth。
 *
 * @param input     原始 schema
 * @param spec      完整文档
 * @param name      节点显示名
 * @param path      节点路径（用于 key 与循环检测）
 * @param required  是否必填（父级 required 列表决定；根节点传 undefined）
 * @param stack     当前解析路径上的引用指针栈（循环检测只看路径，不看全局）
 * @param depth     当前深度
 */
export function buildFieldNode(
  input: JSONSchema | undefined,
  spec: OpenAPISpec | null,
  name: string,
  path: string,
  required: boolean | undefined,
  stack: string[] = [],
  depth: number = 0
): FieldNode {
  const node = buildFieldNodeInternal(input, spec, name, path, required, stack, depth)
  node.depth = depth
  return node
}

/**
 * object schema → 字段列表。按 properties 声明顺序输出；required 由父级 required[] 决定。
 * 若 additionalProperties 是 schema，追加一个字典值说明节点。
 */
export function buildObjectFields(
  schema: SchemaObject,
  spec: OpenAPISpec | null,
  parentPath: string,
  stack: string[] = [],
  depth: number = 0
): FieldNode[] {
  const requiredSet = new Set(
    Array.isArray(schema.required) ? schema.required.filter((x): x is string => typeof x === 'string') : []
  )
  const out: FieldNode[] = []
  const props = schema.properties ?? {}
  const keys = Object.keys(props)
  const isTupleLike = keys.length === 1 && keys[0] === '0'
  // 3.1 允许 properties 键为数字字符串；这里不做特殊处理，仅按声明顺序输出
  void isTupleLike
  for (const key of keys) {
    const child = props[key]
    const childSchema = typeof child === 'boolean' ? child : (child as JSONSchema)
    out.push(buildFieldNode(childSchema, spec, key, `${parentPath}.${key}`, requiredSet.has(key), stack, depth))
  }
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== true && schema.additionalProperties !== false) {
    out.push(
      buildFieldNode(schema.additionalProperties as JSONSchema, spec, '[additional]', `${parentPath}.{key}`, undefined, stack, depth)
    )
  }
  return out
}

/** 根级便捷方法：把任意 schema 作为根节点解析（根节点无 required 语义） */
export function buildRootFieldNode(input: JSONSchema | undefined, spec: OpenAPISpec | null): FieldNode {
  return buildFieldNode(input, spec, '(root)', '$', undefined)
}

// ---------------------------------------------------------------------------
// 3.1 字段展示辅助（供 SchemaFieldTable 等组件使用，避免页面重复拼装）
// ---------------------------------------------------------------------------

/** 引用短名：`#/components/schemas/Foo` → Foo；外部引用保留原文 */
export function shortRefName(ref: string | undefined): string {
  if (!ref) return ''
  if (isDocumentRef(ref)) return ref === '#' ? '(document)' : decodePointerToken(ref.slice(2).split('/').pop() ?? '')
  return ref
}

function typeBase(node: FieldNode): string {
  // 仅引用节点以引用名（模型名）作为类型；普通字段一律用类型文本，
  // 避免 FastAPI 自动生成的 title（如 Id / Parent Id）被误当作类型展示
  return node.ref ? (node.modelName ?? node.typeText) : node.typeText
}

/**
 * 字段类型标签（紧凑）：
 * - 基础类型 / 模型名 / 可空联合：原样
 * - 数组：`T[]`（元素为联合时加括号，如 `(string | null)[]`）
 * - 字典：`Record<string, T>`
 * - 带 format：追加 `<format>`（如 `string<date-time>`、`string<binary>`）
 */
export function fieldTypeLabel(node: FieldNode): string {
  let t = typeBase(node)
  if (node.simpleNullableUnion && node.candidates) {
    // 简单可空联合：以非 null 分支的完整类型标签（含 format）+ | null
    const key = Object.keys(node.candidates)[0] as Combinator | undefined
    const nonNull = key ? node.candidates[key]?.find((b) => b.typeText !== 'null') : undefined
    t = nonNull ? `${fieldTypeLabel(nonNull)} | null` : t
  } else if (node.kind === 'array' && node.children?.[0]) {
    const inner = fieldTypeLabel(node.children[0])
    t = inner.includes('|') ? `(${inner})[]` : `${inner}[]`
  } else if (node.kind === 'dictionary' && node.children?.[0]) {
    t = `Record<string, ${fieldTypeLabel(node.children[0])}>`
  }
  if (node.format && !t.includes(node.format)) t = `${t}<${node.format}>`
  return t
}

/** 枚举 / const 的展示项：值列表本身为中性 JSON 文本，前缀文案由界面按语言渲染（原始值可查看） */
export function fieldEnumItems(node: FieldNode): ConstraintItem[] {
  const items: ConstraintItem[] = []
  if (node.enumValues && node.enumValues.length) {
    const rawList = node.enumValues.map((v) => (v === null ? 'null' : JSON.stringify(v))).join(' | ')
    items.push({ kind: 'enum', params: { values: rawList }, raw: `enum: [${node.enumValues.map(jsonText).join(', ')}]` })
  }
  if (node.constValue !== undefined) {
    items.push({ kind: 'const', params: { value: jsonText(node.constValue) }, raw: `const: ${jsonText(node.constValue)}` })
  }
  return items
}

/** 全部约束展示项：枚举 / const / 长度范围 / 数值范围 / pattern / 数组 / 对象 等（含原始值） */
export function fieldConstraintItems(node: FieldNode): ConstraintItem[] {
  return [...fieldEnumItems(node), ...node.constraints]
}

/** 默认值展示：'' = 无默认值；'null' = 显式 default: null；其余为 JSON 文本 */
export function fieldDefaultText(node: FieldNode): string {
  if (!node.default.has) return ''
  if (node.default.value === null) return 'null'
  try {
    return JSON.stringify(node.default.value)
  } catch {
    return String(node.default.value)
  }
}

/** 文件字段判定：format binary（含 contentMediaType）用于显示 file/binary 信息 */
export function isFileField(node: FieldNode): boolean {
  return node.format === 'binary' || !!node.contentMediaType
}

// ---------------------------------------------------------------------------
// 4. 参数解析（PathItem + Operation 两级合并）
// ---------------------------------------------------------------------------

export interface ResolvedParameter {
  /** 参数在文档中的唯一标识（name + in） */
  key: string
  name: string
  in: NonNullable<ParameterObject['in']>
  required: boolean
  description?: string
  deprecated: boolean
  style?: string
  explode?: boolean
  /** 参数 schema（已解一层 $ref；若参数用 content 表达则为 undefined） */
  schema?: JSONSchema
  /** 参数级 schema 解析结果（含未解析标记） */
  info: SchemaInfo
  /** 是否允许 null（三态，派生自 info） */
  nullable: Nullable
  /** 类型文本（派生自 info） */
  typeText: string
  /** content 表达的媒体类型（仅 parameter.content 存在时） */
  content?: Record<string, MediaTypeObject>
  example?: unknown
  examples?: ParameterObject['examples']
  /** 原始参数对象（或引用对象） */
  raw: ParameterObjectOrRef
  /** 是否来自 PathItem 级 */
  fromPathItem: boolean
  /** 覆盖来源：'operation' 表示 Operation 级覆盖了同名 PathItem 参数 */
  overriddenBy?: 'operation'
  /** 参数引用无法解析 */
  unresolvable?: boolean
  ref?: string
}

/** 规范要求 path 参数必须 required=true，此处按规范补齐 */
function normalizeParameterRequired(p: ParameterObject): boolean {
  if (p.in === 'path') return true
  return p.required === true
}

function resolveParameterObject(
  input: ParameterObjectOrRef,
  spec: OpenAPISpec | null
): { param?: ParameterObject; ref?: string; unresolvable: boolean } {
  if (isRefObject(input)) {
    const r = resolveSchema(input as unknown as JSONSchema, spec, 'parameter')
    if (r.unresolvable || !r.schema) return { ref: input.$ref, unresolvable: true }
    return { param: r.schema as unknown as ParameterObject, ref: r.ref, unresolvable: false }
  }
  return { param: input as ParameterObject, unresolvable: false }
}

/**
 * 合并 PathItem 级与 Operation 级参数：
 * - 以 `name + in` 为唯一键，Operation 级覆盖 PathItem 级（规范规定不能重复定义）；
 * - 保留出现顺序（PathItem 先、Operation 后，被覆盖的不重复出现）；
 * - 无法解析的引用保留占位，不伪造。
 */
export function resolveOperationParameters(
  pathItem: PathItemObject | undefined,
  operation: OperationObject | undefined,
  spec: OpenAPISpec | null
): ResolvedParameter[] {
  const map = new Map<string, ResolvedParameter>()
  const put = (raw: ParameterObjectOrRef, fromPathItem: boolean) => {
    const { param, ref, unresolvable } = resolveParameterObject(raw, spec)
    if (!param || unresolvable) {
      const fallbackKey = `${ref ?? 'unresolved'}#${map.size}`
      map.set(fallbackKey, {
        key: fallbackKey,
        name: ref ?? '(unresolved parameter)',
        in: 'query',
        required: false,
        deprecated: false,
        info: inspectSchema(undefined, spec),
        nullable: undefined,
        typeText: ref ?? 'unknown',
        raw,
        fromPathItem,
        unresolvable: true,
        ref: ref ?? (isRefObject(raw) ? (raw as ReferenceObject).$ref : undefined)
      })
      return
    }
    const key = `${param.name}__${param.in}`
    const resolvedParamSchema: JSONSchema | undefined = param.schema
    const info = inspectSchema(resolvedParamSchema, spec)
    map.set(key, {
      key,
      name: param.name,
      in: param.in,
      required: normalizeParameterRequired(param),
      description: param.description ?? info.description,
      deprecated: param.deprecated === true || info.deprecated,
      style: param.style,
      explode: param.explode,
      schema: resolvedParamSchema,
      info,
      nullable: info.nullable,
      typeText: info.typeText,
      content: param.content,
      example: param.example,
      examples: param.examples,
      raw,
      fromPathItem,
      ref
    })
  }
  pathItem?.parameters?.forEach((p) => put(p, true))
  operation?.parameters?.forEach((p) => {
    const { param, unresolvable } = resolveParameterObject(p, spec)
    if (unresolvable || !param) {
      put(p, false)
      return
    }
    const key = `${param.name}__${param.in}`
    const existing = map.get(key)
    put(p, false)
    const cur = map.get(key)
    if (cur && existing && existing.fromPathItem) cur.overriddenBy = 'operation'
  })
  return [...map.values()]
}

// ---------------------------------------------------------------------------
// 5. 请求体 / 响应（多 Content-Type / 多状态码）
// ---------------------------------------------------------------------------

export interface ResolvedMediaType {
  /** 媒体类型，如 application/json */
  contentType: string
  /** 媒体类型对象 */
  media: MediaTypeObject
  /** content schema 解析结果（与 RequestBody 对象本身的 $ref 区分开） */
  info: SchemaInfo
  /** 字段树（供表格展示） */
  field?: FieldNode
  example?: unknown
  examples?: MediaTypeObject['examples']
}

export interface ResolvedRequestBody {
  /** RequestBody 对象是否为 $ref，及其解析状态 */
  resolution: ResolvedSchema
  /** RequestBody 对象（已解一层 $ref）；无法解析时 undefined */
  body?: RequestBodyObject
  description?: string
  required: boolean
  /** 各 Content-Type 的解析结果，保持声明顺序 */
  mediaTypes: ResolvedMediaType[]
  /** 媒体类型优先选择（json > form > 其他），供调试区默认 */
  preferredContentType?: string
  unresolvable: boolean
  ref?: string
}

export function resolveRequestBody(
  input: OperationObject['requestBody'],
  spec: OpenAPISpec | null
): ResolvedRequestBody | undefined {
  if (input === undefined) return undefined
  const resolution = resolveSchema(input as unknown as JSONSchema, spec, 'requestBody')
  const base = {
    resolution,
    unresolvable: resolution.unresolvable,
    ref: resolution.ref
  }
  if (resolution.unresolvable || !resolution.schema) {
    return { ...base, required: false, mediaTypes: [] }
  }
  const body = resolution.schema as unknown as RequestBodyObject
  const mediaTypes = resolveMediaTypes(body.content ?? {}, spec)
  return {
    ...base,
    body,
    description: body.description,
    required: body.required === true,
    mediaTypes,
    preferredContentType: preferredContentType(mediaTypes.map((m) => m.contentType))
  }
}

export function resolveMediaTypes(content: Record<string, MediaTypeObject>, spec: OpenAPISpec | null): ResolvedMediaType[] {
  return Object.entries(content ?? {}).map(([contentType, media]) => {
    const info = inspectSchema(media?.schema, spec)
    const out: ResolvedMediaType = {
      contentType,
      media: media ?? {},
      info,
      example: media?.example,
      examples: media?.examples
    }
    if (media?.schema !== undefined) out.field = buildFieldNode(media.schema, spec, '(root)', '$', undefined)
    return out
  })
}

export interface ResolvedResponse {
  /** 状态码键：'200' / '2XX' / 'default' */
  status: string
  /** Response 对象引用解析状态 */
  resolution: ResolvedSchema
  response?: ResponseObject
  description?: string
  headers: ResolvedParameter[]
  mediaTypes: ResolvedMediaType[]
  unresolvable: boolean
  ref?: string
}

export function resolveResponses(
  responses: OperationObject['responses'] | undefined,
  spec: OpenAPISpec | null
): ResolvedResponse[] {
  return Object.entries(responses ?? {}).map(([status, raw]): ResolvedResponse => {
    const resolution = resolveSchema(raw as unknown as JSONSchema, spec, 'response')
    if (resolution.unresolvable || !resolution.schema) {
      return { status, resolution, unresolvable: true, ref: resolution.ref, headers: [], mediaTypes: [] }
    }
    const response = resolution.schema as unknown as ResponseObject
    return {
      status,
      resolution,
      ref: resolution.ref,
      response,
      unresolvable: false,
      description: response.description,
      headers: Object.entries(response.headers ?? {}).map(([name, h]) => {
        const rp = resolveParameterObject(h as ParameterObjectOrRef, spec)
        const param = rp.param
        const info = inspectSchema(param?.schema, spec)
        return {
          key: `${name}__header`,
          name,
          in: 'header' as const,
          required: param?.required === true,
          description: param?.description ?? info.description,
          deprecated: param?.deprecated === true,
          info,
          nullable: info.nullable,
          typeText: info.typeText,
          schema: param?.schema,
          raw: h as ParameterObjectOrRef,
          fromPathItem: false,
          ref: rp.ref,
          unresolvable: rp.unresolvable
        }
      }),
      mediaTypes: resolveMediaTypes(response.content ?? {}, spec)
    }
  })
}

/** 调试区默认媒体类型：优先 JSON，其次表单，再次其他 */
export function preferredContentType(list: string[]): string | undefined {
  const find = (pred: (ct: string) => boolean) => list.find((ct) => pred(ct.toLowerCase()))
  return (
    find((ct) => ct === 'application/json' || ct.endsWith('+json')) ??
    find((ct) => ct.startsWith('multipart/')) ??
    find((ct) => ct === 'application/x-www-form-urlencoded') ??
    list[0]
  )
}

// ---------------------------------------------------------------------------
// 6. 旧接口兼容（现有 schema.ts 的 schemaTypeName 由此提供保真实现）
// ---------------------------------------------------------------------------

/**
 * 面向展示的类型文本（兼容旧调用方）：解析 $ref，保留 type 数组联合与 3.0 nullable，
 * 组合关键字按原语义显示，无法解析的引用明确标记。
 */
export function displayTypeText(schema: unknown, spec: OpenAPISpec | null): string {
  return schemaTypeText(schema as JSONSchema | undefined, spec)
}
