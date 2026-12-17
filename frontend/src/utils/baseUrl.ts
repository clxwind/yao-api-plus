import type { OpenAPISpec, OperationObject, PathItemObject, ServerObject } from '@/types/openapi'
import type { MessageDescriptor } from '@/i18n'

// 业务请求 Base URL 解析。
//
// 概念区分：
// - mount_path：文档工具自身的挂载路径，只负责页面 / 静态资源 / 内部数据接口，绝不拼进业务请求；
// - 浏览器访问源 origin：location.origin；
// - 宿主应用部署前缀 root_path：由后端按请求下发（ASGI root_path / SCRIPT_NAME），如 "/backend"；
// - OpenAPI 文档来源：主文档 = 宿主应用 openapi_url；聚合的远程文档 = 拉取地址（x-yao-api-source）；
// - OpenAPI servers：Operation > Path Item > 全局，取第一个（稳定默认，沿用现有行为）；
// - 用户手动 Base URL：优先于一切自动解析，清空后恢复自动。
//
// 解析优先级：手动 → Operation servers → Path Item servers → 全局 servers → origin + 部署前缀 → origin。
// 服务器地址中的变量按默认值替换；相对地址按「所属 OpenAPI 文档的来源」解析，而不是文档页面地址。
//
// 本模块不依赖界面语言：解析结果中的错误以消息描述符（MessageDescriptor，键 baseUrl.error.*）返回，
// 由界面按当前语言渲染；来源名称的翻译见 i18n/labels.ts 的 baseUrlSourceLabel。

export type BaseUrlSource = 'manual' | 'operation' | 'path-item' | 'spec' | 'root-path' | 'origin'

export interface ResolvedBaseUrl {
  /** 规范化后的绝对 http(s) 基址，不含末尾斜杠；无效时为空串 */
  url: string
  source: BaseUrlSource
  /** 服务器地址原始声明（来自 servers 时） */
  raw?: string
  /** 无法解析时的错误描述符（阻止发送），由界面按语言渲染 */
  error?: MessageDescriptor
}

export interface BaseUrlContext {
  spec: OpenAPISpec | null | undefined
  pathItem: PathItemObject | null | undefined
  operation: OperationObject | null | undefined
  /** 当前浏览器访问源（location.origin） */
  pageOrigin: string
  /** 宿主应用部署前缀（config.root_path），"" 或 "/backend" */
  rootPath: string
  /** 宿主 OpenAPI 文档地址（config.openapi_url），可缺省 */
  openapiUrl?: string | null
}

/** 仅接受 http / https 目标；拒绝 javascript:、file: 等非 HTTP(S) 协议 */
export function isHttpUrl(url: string): boolean {
  try {
    const p = new URL(url).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}

/** 规范化基址：去末尾斜杠、拒绝查询参数与片段 */
function normalizeBase(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (u.search || u.hash) return null
    // 拒绝嵌入用户名 / 密码的地址（http://user:pass@host/）
    if (u.username || u.password) return null
    return u.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

/**
 * 替换服务器地址中的 {variable}：按 OpenAPI 规范使用 variables[name].default（规范要求必须提供）；
 * 缺少 default 时视为无效声明并报错，不擅自选择其他服务器或枚举值。
 */
export function substituteServerVariables(server: ServerObject): { url: string; error?: MessageDescriptor } {
  const vars = server.variables ?? {}
  const missing: string[] = []
  const noDefault: string[] = []
  const url = server.url.replace(/\{([^/{}]+)\}/g, (whole, name: string) => {
    const v = vars[name]
    if (v && v.default !== undefined) return v.default
    if (v) noDefault.push(name)
    missing.push(name)
    return whole
  })
  if (missing.length) {
    if (noDefault.length) return { url: '', error: { key: 'baseUrl.error.variableNoDefault', params: { names: noDefault.join(', ') } } }
    return { url: '', error: { key: 'baseUrl.error.variableMissingDefault', params: { names: missing.join(', ') } } }
  }
  return { url }
}

/**
 * 所属 OpenAPI 文档的来源地址，用于按 RFC 3986 解析相对服务器地址。
 * - 聚合的远程文档：后端在 Path Item 上标记的 x-yao-api-source.url；
 * - 主文档：宿主 openapi_url（以 "/" 开头按应用根解析，即 origin + 部署前缀；绝对地址原样使用），
 *   缺省按 "{origin}{rootPath}/openapi.json"。
 */
export function resolveSpecSourceUrl(ctx: BaseUrlContext): string {
  const tagged = ctx.pathItem?.['x-yao-api-source']?.url
  if (tagged) return tagged
  if (ctx.openapiUrl && /^https?:\/\//i.test(ctx.openapiUrl)) return ctx.openapiUrl
  const appRoot = `${ctx.pageOrigin}${ctx.rootPath}/`
  if (ctx.openapiUrl) {
    // 以 "/" 开头的 openapi_url 是应用根相对地址：外部访问需带上部署前缀（如 /backend/openapi.json）
    if (ctx.openapiUrl.startsWith('/')) return `${ctx.pageOrigin}${ctx.rootPath}${ctx.openapiUrl}`
    return new URL(ctx.openapiUrl, appRoot).toString()
  }
  return new URL('openapi.json', appRoot).toString()
}

/**
 * 解析 servers 中声明的地址：
 * - 绝对 http(s) 地址原样使用；
 * - 以 "/" 开头的根相对地址按文档来源的 origin 解析（不再拼接部署前缀）；
 * - 其他相对地址按文档来源地址（目录）解析。
 */
export function resolveServerUrl(serverUrl: string, specSourceUrl: string): { url: string; error?: MessageDescriptor } {
  let absolute: string
  try {
    const source = new URL(specSourceUrl)
    absolute = serverUrl.startsWith('/') ? new URL(serverUrl, source.origin).toString() : new URL(serverUrl, source).toString()
  } catch {
    return { url: '', error: { key: 'baseUrl.error.unresolvable', params: { url: serverUrl } } }
  }
  const normalized = normalizeBase(absolute)
  if (normalized === null) {
    return { url: '', error: { key: 'baseUrl.error.notHttpBase', params: { url: serverUrl } } }
  }
  return { url: normalized }
}

/** 自动解析（不含手动设置）：Operation → Path Item → 全局 servers → origin + 部署前缀 → origin */
export function resolveAutomaticBaseUrl(ctx: BaseUrlContext): ResolvedBaseUrl {
  const aggregatedSource = ctx.pathItem?.['x-yao-api-source']
  const levels: [BaseUrlSource, ServerObject[] | undefined][] = [
    ['operation', ctx.operation?.servers],
    ['path-item', ctx.pathItem?.servers],
  ]
  for (const [source, servers] of levels) {
    if (!servers || !servers.length) continue
    const server = servers[0]
    const substituted = substituteServerVariables(server)
    if (substituted.error) return { url: '', source, raw: server.url, error: substituted.error }
    const resolved = resolveServerUrl(substituted.url, resolveSpecSourceUrl(ctx))
    if (resolved.error) return { url: '', source, raw: server.url, error: resolved.error }
    return { url: resolved.url, source, raw: server.url }
  }
  // 聚合的远程 Path Item：不得继承主文档的全局 servers（指向主应用的服务器）；远程文档未声明
  // servers 时无法可靠确定业务目标（拉取地址通常是内网地址），阻止发送并提示手动设置 Base URL
  if (aggregatedSource) {
    return {
      url: '',
      source: 'path-item',
      error: { key: 'baseUrl.error.aggregatedNoServers', params: { name: aggregatedSource.name || aggregatedSource.url } }
    }
  }
  // 主文档：全局 servers
  if (ctx.spec?.servers && ctx.spec.servers.length) {
    const server = ctx.spec.servers[0]
    const substituted = substituteServerVariables(server)
    if (substituted.error) return { url: '', source: 'spec', raw: server.url, error: substituted.error }
    const resolved = resolveServerUrl(substituted.url, resolveSpecSourceUrl(ctx))
    if (resolved.error) return { url: '', source: 'spec', raw: server.url, error: resolved.error }
    return { url: resolved.url, source: 'spec', raw: server.url }
  }
  // OpenAPI 规范：未声明 servers 时文档以 "/" 为服务器地址；本工具在此基础上追加宿主部署前缀，
  // 使反向代理后的业务请求（如 /backend/api/v1/users）默认可达。挂载路径不参与。
  const base = normalizeBase(`${ctx.pageOrigin}${ctx.rootPath}/`)
  if (base === null) {
    return { url: '', source: 'origin', error: { key: 'baseUrl.error.originBase', params: { origin: `${ctx.pageOrigin}${ctx.rootPath}` } } }
  }
  return { url: base, source: ctx.rootPath ? 'root-path' : 'origin' }
}

/**
 * 用户手动输入的 Base URL：
 * - 空白：返回 null（恢复自动解析）；
 * - 以 "/" 开头：按当前浏览器访问源解析；
 * - 其他：必须是完整的 http(s) URL（如 http://localhost:9000/custom）；
 * - 不接受 javascript:、file: 等协议，以及查询参数 / 片段。
 */
export function resolveManualBaseUrl(input: string, pageOrigin: string): ResolvedBaseUrl | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  let candidate = trimmed
  if (trimmed.startsWith('/')) candidate = new URL(trimmed, pageOrigin).toString()
  const normalized = normalizeBase(candidate)
  if (normalized === null) {
    const nonHttpScheme = /^(javascript|file|data|ftp|ws|wss|mailto|about|blob):/i.test(trimmed)
    return {
      url: '',
      source: 'manual',
      raw: trimmed,
      error: { key: nonHttpScheme ? 'baseUrl.error.manualNonHttp' : 'baseUrl.error.manualInvalid', params: { url: trimmed } }
    }
  }
  return { url: normalized, source: 'manual', raw: trimmed }
}

/** 最终生效的 Base URL：手动优先，清空后恢复自动 */
export function resolveEffectiveBaseUrl(ctx: BaseUrlContext, manualInput: string): ResolvedBaseUrl {
  const manual = resolveManualBaseUrl(manualInput, ctx.pageOrigin)
  if (manual) return manual
  return resolveAutomaticBaseUrl(ctx)
}

/**
 * 在基址后追加业务接口路径：保留服务器 URL 中的路径部分（如 https://api.example.com/v3 + /users），
 * 避免重复斜杠、重复部署前缀。
 */
export function appendPath(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '')
  const tail = path.replace(/^\/+/, '')
  return tail ? `${base}/${tail}` : base
}
