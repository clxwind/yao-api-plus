// OpenAPI 3.1 类型子集 + 前端视图模型
// 只覆盖文档渲染所需字段，后续按需扩展（securitySchemes / oneOf / webhooks 等）。

export type HttpMethod =
  | 'get'
  | 'put'
  | 'post'
  | 'delete'
  | 'options'
  | 'head'
  | 'patch'
  | 'trace'

export interface ReferenceObject {
  $ref: string
}

export interface SchemaObject {
  type?: string | string[]
  format?: string
  title?: string
  description?: string
  enum?: unknown[]
  default?: unknown
  required?: string[]
  properties?: Record<string, SchemaObject | ReferenceObject>
  items?: SchemaObject | ReferenceObject
  nullable?: boolean
  example?: unknown
  $ref?: string
}

export interface ParameterObject {
  name: string
  in: 'query' | 'header' | 'path' | 'cookie'
  description?: string
  required?: boolean
  schema?: SchemaObject | ReferenceObject
  example?: unknown
}

export interface MediaTypeObject {
  schema?: SchemaObject | ReferenceObject
  example?: unknown
}

export interface RequestBodyObject {
  description?: string
  required?: boolean
  content?: Record<string, MediaTypeObject>
}

export interface ResponseObject {
  description?: string
  content?: Record<string, MediaTypeObject>
}

export interface OperationObject {
  tags?: string[]
  summary?: string
  description?: string
  operationId?: string
  parameters?: (ParameterObject | ReferenceObject)[]
  requestBody?: RequestBodyObject | ReferenceObject
  responses?: Record<string, ResponseObject | ReferenceObject>
  deprecated?: boolean
  // 扩展字段：接口排序（越大越靠前，或按约定处理）
  'x-order'?: number
}

export interface PathItemObject {
  get?: OperationObject
  put?: OperationObject
  post?: OperationObject
  delete?: OperationObject
  patch?: OperationObject
  options?: OperationObject
  head?: OperationObject
  trace?: OperationObject
  parameters?: (ParameterObject | ReferenceObject)[]
}

export interface TagObject {
  name: string
  description?: string
  'x-order'?: number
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
  servers?: { url: string; description?: string }[]
  paths: Record<string, PathItemObject>
  components?: {
    schemas?: Record<string, SchemaObject | ReferenceObject>
    securitySchemes?: Record<string, unknown>
  }
  tags?: TagObject[]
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
  name: string
  description?: string
  order: number
  endpoints: Endpoint[]
}

export interface GlobalHeader {
  name: string
  required?: boolean
  example?: string
}

// 自定义文档页：由 yao-api 托管的 Markdown，前端渲染为特殊标签。
// 设计文档 §6.6 / M2「自定义文档」。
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
}
