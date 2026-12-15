import type {
  JSONSchema,
  OpenAPISpec,
  ReferenceObject,
  SchemaObject
} from '@/types/openapi'
import { displayTypeText, resolveSchema, isUntypedSchema, extractPrimitiveTypes } from './schema-parse'

// schema 展示辅助：处理 $ref 与 OpenAPI 3.0 / 3.1 的可空写法。
// 类型文本的语义判定统一由 schema-parse.ts 提供（保真：type 数组、3.0 nullable、组合关键字），
// 这里仅保留现有调用方依赖的薄封装，避免多处重复实现。

export function isRef(o: unknown): o is ReferenceObject {
  return !!o && typeof o === 'object' && '$ref' in (o as Record<string, unknown>)
}

export function refName(ref: string): string {
  const parts = ref.split('/')
  return parts[parts.length - 1] ?? ref
}

/**
 * 类型文本。无法解析的引用返回带 (unresolved) 标记的文本，而不是 '-'；
 * 无类型约束的 schema 返回 'any'；组合关键字按原语义（allOf / anyOf / oneOf）显示。
 */
export function schemaTypeName(schema?: unknown, spec?: OpenAPISpec | null): string {
  if (schema === undefined || schema === null) return '-'
  return displayTypeText(schema as JSONSchema, spec ?? null)
}

// 解析 OpenAPI 内部 $ref（目前仅支持 #/components/{schemas|...}/*）
export function resolveRef<T = SchemaObject>(ref: string, spec: OpenAPISpec | null): T | null {
  if (!spec || !ref.startsWith('#/')) return null
  const parts = ref.replace(/^#\//, '').split('/')
  let cur: unknown = spec
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return null
    cur = (cur as Record<string, unknown>)[p]
  }
  return (cur as T) ?? null
}

// ---------------------------------------------------------------------------
// 示例生成（结构化结果）
// ---------------------------------------------------------------------------

/**
 * 示例生成结果：
 * - ok：得到了示例值（**包括合法的 null / false / 0 / 空字符串 / 空数组 / 空对象**）
 * - unavailable：无法生成，附带原因（未声明 schema / 无类型约束 / 引用无法解析 / 不允许任何值）
 *
 * 注意：自动生成的示例不承诺严格符合 schema（循环引用截断、oneOf 取首支等），由调用方标注。
 */
export type ExampleGeneration =
  | { status: 'ok'; value: unknown }
  | { status: 'unavailable'; reason: 'no-schema' | 'untyped' | 'unresolved-ref' | 'never' | 'no-branch' }

const UNAVAILABLE_TEXT: Record<Exclude<ExampleGeneration, { status: 'ok' }>['reason'], string> = {
  'no-schema': '未声明 Schema',
  untyped: 'Schema 无类型约束（any），无可靠示例',
  'unresolved-ref': '引用无法解析',
  never: 'Schema 不允许任何值',
  'no-branch': '组合分支均无法生成示例'
}

export function exampleUnavailableText(reason: Exclude<ExampleGeneration, { status: 'ok' }>['reason']): string {
  return UNAVAILABLE_TEXT[reason]
}

/**
 * 生成示例值（结构化结果）。
 *
 * 语义约束：
 * - 无类型约束（any）→ unavailable（不能伪造具体值）
 * - 可空类型（type 数组含 null / 3.0 nullable / anyOf 含 null）优先取非 null 分支，
 *   保证示例「符合 schema」且尽量有信息量；`{type: 'null'}` / `const: null` 则返回 ok(null)
 * - $ref 与同级 example / default 并存时（3.1 允许），优先采用同级注解
 * - allOf 不做扁平化：若存在 properties 则按 object 生成，否则视为 any
 * - 循环引用处截断为 null（占位），示例整体仍视为生成成功
 */
export function generateExampleResult(
  schema: JSONSchema | null | undefined,
  spec: OpenAPISpec | null,
  seen: Set<string> = new Set()
): ExampleGeneration {
  if (schema === null || schema === undefined) return { status: 'unavailable', reason: 'no-schema' }
  if (schema === false) return { status: 'unavailable', reason: 'never' }

  if (isRef(schema)) {
    const name = refName(schema.$ref)
    // 3.1：$ref 可与 example / default 并存，同级注解优先
    const withSiblings = schema as ReferenceObject & { example?: unknown; default?: unknown }
    if (withSiblings.example !== undefined) return { status: 'ok', value: withSiblings.example }
    if (Object.prototype.hasOwnProperty.call(withSiblings, 'default')) return { status: 'ok', value: withSiblings.default }
    if (seen.has(name)) return { status: 'ok', value: null } // 循环引用截断
    const resolved = resolveSchema(schema, spec)
    if (resolved.unresolvable || resolved.schema === undefined) return { status: 'unavailable', reason: 'unresolved-ref' }
    seen.add(name)
    const r = generateExampleResult(resolved.schema, spec, seen)
    seen.delete(name)
    return r
  }

  if (schema === true) return { status: 'unavailable', reason: 'untyped' }
  const s = schema as SchemaObject
  // 显式 default：hasOwnProperty 判定，显式 default: null / false / 0 / '' 都是合法示例
  if (Object.prototype.hasOwnProperty.call(s, 'default')) return { status: 'ok', value: s.default }
  if (s.example !== undefined) return { status: 'ok', value: s.example }
  if (s.enum && s.enum.length) {
    const nonNull = s.enum.find((v) => v !== null)
    return { status: 'ok', value: nonNull !== undefined ? nonNull : s.enum[0] }
  }
  if (s.const !== undefined) return { status: 'ok', value: s.const }

  // anyOf / oneOf：选择第一个「非 null」分支生成示例（示例只需满足任一分支）
  const branches = (s.anyOf ?? s.oneOf) as JSONSchema[] | undefined
  if (branches && branches.length) {
    const nonNull = branches.filter((b) => {
      if (b === null) return false
      if (b === true) return true
      if (b === false) return false
      const t = extractPrimitiveTypes(b as SchemaObject)
      return !(t.length === 1 && t[0] === 'null')
    })
    for (const b of nonNull.length ? nonNull : branches) {
      const r = generateExampleResult(b, spec, seen)
      if (r.status === 'ok') return r
    }
    return { status: 'unavailable', reason: 'no-branch' }
  }

  const types = extractPrimitiveTypes(s)
  // 无类型约束（含空 schema / 仅 title、description）：any 没有可靠示例
  if (!types.length && isUntypedSchema(s)) return { status: 'unavailable', reason: 'untyped' }
  // 纯 null 类型：合法示例即 null
  if (types.length === 1 && types[0] === 'null') return { status: 'ok', value: null }

  // 字典：有 additionalProperties schema 且无 properties（无论是否显式 type: object）
  if (!s.properties && s.additionalProperties && s.additionalProperties !== true) {
    const r = generateExampleResult(s.additionalProperties as JSONSchema, spec, seen)
    return { status: 'ok', value: { key: r.status === 'ok' ? r.value : null } }
  }

  if (types.includes('array') || (!types.length && s.items)) {
    const items = Array.isArray(s.items) ? s.items[0] : s.items
    const r = generateExampleResult((items as JSONSchema | undefined) ?? null, spec, seen)
    return { status: 'ok', value: [r.status === 'ok' ? r.value : null] }
  }

  if (types.includes('object') || (!types.length && s.properties)) {
    const obj: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(s.properties ?? {})) {
      const r = generateExampleResult(v as JSONSchema, spec, seen)
      obj[k] = r.status === 'ok' ? r.value : null
    }
    return { status: 'ok', value: obj }
  }

  // 取第一个非 null 的基本类型生成标量示例
  const scalar = types.find((t) => t !== 'null') ?? types[0]
  return { status: 'ok', value: primitiveExample(scalar ?? 'string', s) }
}

/**
 * 兼容旧调用方：返回示例值；无法生成时返回 null。
 * 需要区分「无法生成」与「示例值 null」时请使用 generateExampleResult。
 */
export function generateExample(
  schema: JSONSchema | null | undefined,
  spec: OpenAPISpec | null,
  seen: Set<string> = new Set()
): unknown {
  const r = generateExampleResult(schema, spec, seen)
  return r.status === 'ok' ? r.value : null
}

function primitiveExample(type: string, s: SchemaObject): unknown {
  switch (type) {
    case 'integer':
    case 'number':
      if (typeof s.minimum === 'number') return s.minimum
      if (typeof s.maximum === 'number') return s.maximum
      return 0
    case 'boolean':
      return true
    case 'null':
      return null
    case 'string':
      if (s.format === 'date-time') return new Date().toISOString()
      if (s.format === 'date') return new Date().toISOString().slice(0, 10)
      if (s.format === 'time') return new Date().toISOString().slice(11, 19)
      if (s.format === 'email') return 'user@example.com'
      if (s.format === 'uuid') return '00000000-0000-0000-0000-000000000000'
      if (s.format === 'uri') return 'https://example.com'
      if (s.format === 'password') return '********'
      return 'string'
    default:
      return null
  }
}
