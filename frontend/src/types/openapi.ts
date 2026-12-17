// OpenAPI 3.0 / 3.1 类型定义（以 OpenAPI 原始文档为事实来源）
//
// 设计约定：
// - 覆盖文档渲染、调试、示例生成与导出所需的全部常用字段，尽量贴近规范原文命名；
// - 3.0 与 3.1 的差异同时保留：`type` 允许数组（3.1），`nullable` 允许存在（3.0）；
// - 组合关键字（allOf / anyOf / oneOf）与 $ref 不在此层做任何语义合并，由解析层处理；
// - 「无类型约束」的 Schema（空对象 / 仅 title、description）是合法的 Any，不做特判。

// ---- JSON Schema（OpenAPI 3.0 子集 + 3.1 子集） ----

/** JSON Schema 基本数据类型（3.1 允许 type 为数组，表示类型联合，如 ["string","null"]） */
export type SchemaPrimitiveType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'object'
  | 'array'
  | 'null'

export type SchemaType = SchemaPrimitiveType | SchemaPrimitiveType[]

/** 引用对象。OpenAPI 3.1 允许 $ref 与 description / summary 并存；3.0 中 $ref 独占 */
export interface ReferenceObject {
  $ref: string
  summary?: string
  description?: string
}

/** 常见长度 / 数值 / 数组约束（3.0 与 3.1 命名一致） */
export interface SchemaConstraints {
  minLength?: number
  maxLength?: number
  pattern?: string
  format?: string
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number | boolean
  exclusiveMaximum?: number | boolean
  multipleOf?: number
  minItems?: number
  maxItems?: number
  uniqueItems?: boolean
  minProperties?: number
  maxProperties?: number
}

/** 非校验类注解信息 */
export interface SchemaAnnotations {
  title?: string
  description?: string
  default?: unknown
  deprecated?: boolean
  readOnly?: boolean
  writeOnly?: boolean
  example?: unknown
  /** OpenAPI 3.0 媒体级别 / 3.1 schema 级别的多示例（3.1 中 example 已被 examples 取代） */
  examples?: unknown[]
  externalDocs?: { url: string; description?: string }
}

/** 3.0 与 3.1 的可空表达差异 */
export interface SchemaNullability {
  /** OpenAPI 3.0：仅在不使用 oneOf 的情况下标记可空；3.1 中不再使用 */
  nullable?: boolean
}

/** 字符串 / 数组 / 对象的内容编码细节 */
export interface SchemaContentKeywords {
  contentEncoding?: string
  contentMediaType?: string
  contentSchema?: unknown
}

export interface SchemaObject
  extends SchemaConstraints,
    SchemaAnnotations,
    SchemaNullability,
    SchemaContentKeywords {
  type?: SchemaType
  /** 所有属性均为 Schema 或引用；允许布尔 Schema（3.1：true=任意，false=不允许） */
  properties?: Record<string, SchemaObject | ReferenceObject | boolean>
  /** 对象额外属性：schema（含布尔 schema）/ 布尔值；缺省等价于 true */
  additionalProperties?: SchemaObject | ReferenceObject | boolean
  /** 数组元素 schema；3.1 支持元组形式 */
  items?: SchemaObject | ReferenceObject | boolean | (SchemaObject | ReferenceObject | boolean)[]
  prefixItems?: (SchemaObject | ReferenceObject | boolean)[]
  required?: string[]
  enum?: unknown[]
  const?: unknown
  /** 组合关键字：保持原分支关系，解析层不做强制扁平化 */
  allOf?: (SchemaObject | ReferenceObject | boolean)[]
  anyOf?: (SchemaObject | ReferenceObject | boolean)[]
  oneOf?: (SchemaObject | ReferenceObject | boolean)[]
  not?: SchemaObject | ReferenceObject | boolean
  /** OpenAPI 3.1 允许 $ref 与其他关键字并存（会与被引用 schema 做 allOf 合并语义） */
  $ref?: string
  /** 允许携带规范外的扩展字段（x-*）或前端未建模的字段，避免静默丢失 */
  [keyword: string]: unknown
}

/** JSON Schema 在 3.1 中可为布尔；3.0 中不可 */
export type JSONSchema = SchemaObject | ReferenceObject | boolean

// ---- OpenAPI 对象 ----

export type HttpMethod =
  | 'get'
  | 'put'
  | 'post'
  | 'delete'
  | 'options'
  | 'head'
  | 'patch'
  | 'trace'

export type ParameterLocation = 'query' | 'header' | 'path' | 'cookie'

/** Schema 引用与对象引用在结构上一致，通过所在位置区分（见 schema-parse.ts 的 ResolveKind） */
export type SchemaReference = ReferenceObject

export interface ExampleObject {
  value?: unknown
  externalValue?: string
  summary?: string
  description?: string
}

export interface ParameterObject {
  name: string
  in: ParameterLocation
  description?: string
  required?: boolean
  deprecated?: boolean
  /** 参数级 schema（query/header 允许 content 替代 schema） */
  schema?: JSONSchema
  content?: Record<string, MediaTypeObject>
  example?: unknown
  examples?: Record<string, ExampleObject | ReferenceObject>
  style?: string
  explode?: boolean
  allowEmptyValue?: boolean
  allowReserved?: boolean
}

/** 兼容旧代码：允许直接把 ReferenceObject 当 ParameterObject 传入 */
export interface ParameterObjectOrRef extends Partial<ParameterObject> {
  $ref?: string
}

export interface MediaTypeObject {
  schema?: JSONSchema
  example?: unknown
  examples?: Record<string, ExampleObject | ReferenceObject>
  encoding?: Record<string, { headers?: Record<string, ParameterObject | ReferenceObject> }>
}

export interface RequestBodyObject {
  description?: string
  required?: boolean
  content: Record<string, MediaTypeObject>
  /** 3.1 允许 $ref 与其他字段并存；3.0 中 $ref 独占 */
  $ref?: string
}

export interface ResponseObject {
  description?: string
  headers?: Record<string, ParameterObject | ReferenceObject>
  content?: Record<string, MediaTypeObject>
  links?: Record<string, unknown>
  $ref?: string
}

/** OpenAPI Server Object（服务器地址可含 {variable} 占位，由 variables 的默认值替换） */
export interface ServerObject {
  url: string
  description?: string
  variables?: Record<string, { enum?: string[]; default?: string; description?: string }>
}

export interface OperationObject {
  tags?: string[]
  summary?: string
  description?: string
  externalDocs?: { url: string; description?: string }
  operationId?: string
  parameters?: (ParameterObject | ReferenceObject)[]
  requestBody?: RequestBodyObject | ReferenceObject
  /** 状态码键可为 '200' / '2XX' / 'default' 等 */
  responses?: Record<string, ResponseObject | ReferenceObject>
  callbacks?: Record<string, unknown>
  deprecated?: boolean
  security?: Record<string, string[]>[]
  servers?: ServerObject[]
  /** 接口排序扩展：优先 x-yao-api-order，兼容标准 x-order */
  'x-yao-api-order'?: number
  'x-order'?: number
  [keyword: string]: unknown
}

export interface PathItemObject {
  $ref?: string
  summary?: string
  description?: string
  get?: OperationObject
  put?: OperationObject
  post?: OperationObject
  delete?: OperationObject
  options?: OperationObject
  head?: OperationObject
  patch?: OperationObject
  trace?: OperationObject
  /** PathItem 级参数，会被 Operation 级同名同位置参数覆盖 */
  parameters?: (ParameterObject | ReferenceObject)[]
  servers?: ServerObject[]
  /** 聚合来源（后端合并远程 spec 时标记）：用于按所属 OpenAPI 文档来源解析相对服务器地址 */
  'x-yao-api-source'?: { name?: string; url: string }
}

export interface TagObject {
  name: string
  description?: string
  externalDocs?: { url: string; description?: string }
  'x-yao-api-order'?: number
  'x-order'?: number
  [keyword: string]: unknown
}

export interface ComponentsObject {
  schemas?: Record<string, JSONSchema>
  responses?: Record<string, ResponseObject | ReferenceObject>
  parameters?: Record<string, ParameterObject | ReferenceObject>
  requestBodies?: Record<string, RequestBodyObject | ReferenceObject>
  headers?: Record<string, ParameterObject | ReferenceObject>
  examples?: Record<string, ExampleObject | ReferenceObject>
  securitySchemes?: Record<string, unknown>
}

export interface OpenAPISpec {
  openapi: string
  info: {
    title: string
    version: string
    description?: string
    contact?: { name?: string; email?: string; url?: string }
    license?: { name?: string; url?: string }
    termsOfService?: string
  }
  servers?: ServerObject[]
  paths: Record<string, PathItemObject>
  components?: ComponentsObject
  tags?: TagObject[]
  security?: Record<string, string[]>[]
  externalDocs?: { url: string; description?: string }
  [keyword: string]: unknown
}

// ---- 前端视图模型 ----

export interface Endpoint {
  id: string
  method: HttpMethod
  path: string
  summary: string
  description?: string
  operation: OperationObject
  tag: string
  deprecated?: boolean
  order: number
}

export interface TagGroup {
  /** 稳定内部标识：业务分组 `tag:{name}`，工具自动生成的未分组 `auto:ungrouped`（展开态 / 节点 key 以此为准） */
  id: string
  /** 分组名：业务 tag 原样保留、永不翻译；自动分组沿用历史默认值 `(未分组)`，仅在显示 / 导出时翻译 */
  name: string
  /** 工具自动生成（接口未声明 tags） */
  synthetic?: boolean
  description?: string
  order: number
  endpoints: Endpoint[]
}

export interface GlobalHeader {
  name: string
  required?: boolean
  example?: string
}

// 自定义文档页：由 YaoDoc 托管的 Markdown，前端渲染为特殊标签。
export interface CustomDoc {
  name: string
  markdown: string
}

export interface DocConfig {
  title?: string
  group_order?: string[]
  global_headers?: GlobalHeader[]
  // 是否需要登录：二者成对设置才为 true（真实鉴权在服务端）。
  auth_enabled?: boolean
  // 自定义 Markdown 文档页列表。
  custom_docs?: CustomDoc[]
  // 宿主应用部署前缀（反向代理场景如 "/backend"，根部署为 ""），按当前请求由后端下发
  root_path?: string
  // 宿主 OpenAPI 文档地址（相对路径按应用根解析，也可为绝对 URL），用于解析相对 servers
  openapi_url?: string | null
  // 文档页 CSP connect-src 已放行的跨源目标（规范化后的 Origin），用于发送前提示
  allowed_connect_origins?: string[]
}
