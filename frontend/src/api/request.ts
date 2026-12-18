import type { HttpMethod } from '@/types/openapi'
import type { MessageDescriptor } from '@/i18n'
import { appendPath, isHttpUrl } from '@/utils/baseUrl'

// Try-It-Out 的请求执行层：
// - sendRequest：真实请求（fetch；4xx/5xx 也作为响应展示；redirect: 'manual' 禁止自动跟随重定向）
// - mockResponse：当无后端时用响应 schema 合成示例，便于离线演示
// 两者返回统一的 TryResponse，UI 无需关心来源。
//
// 重定向安全：业务请求不自动跟随重定向（不发送下一跳、不重试、不依赖浏览器移除 Authorization），
// 请求体、Query 与自定义凭证都不会在未经确认的情况下发往其他目标；浏览器对 redirect: 'manual'
// 只暴露 opaqueredirect（无 Location / 状态码 / 响应体），界面明确提示。
//
// 本模块不依赖界面语言：工具自身的错误以 RequestError 携带消息描述符（request.error.*）抛出，
// 由界面按当前语言渲染；非本模块抛出的异常（浏览器 / 网络）原样透出给调用方分类。

/**
 * 调试响应。`rawText` 是浏览器 `Response.text()` 解码后的完整响应文本（不是网络层原始字节），
 * 作为响应展示与复制的唯一事实来源。原 `data` 字段在界面中没有消费者，保留它只会对同一响应
 * 再做一次 JSON.parse 并多持有一份数据；现已移除，由展示层的无损解析器按需解析 `rawText`。
 * Mock 响应的 `rawText` 由示例数据生成。
 */
export interface TryResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  /** 完整响应文本（浏览器解码后），展示 / 复制的唯一事实来源 */
  rawText: string
  durationMs: number
  mock: boolean
}

export interface TryRequestInput {
  method: HttpMethod
  baseUrl: string
  path: string
  pathParams: Record<string, string>
  queryParams: Record<string, string>
  headers: Record<string, string>
  /** 全局 Header（来自全局参数设置），与 headers 按名称大小写不敏感合并；局部非空值优先 */
  globalHeaders?: Record<string, string>
  // 支持 JSON 字符串 / 表单 / 文件 / 空
  body?: string | FormData | File | null
}

/**
 * 合并接口局部 Header 与全局 Header（集中实现，供调试发送与预览共用）。
 *
 * 规则：
 * 1. 名称匹配不区分大小写（Authorization 与 authorization 视为同一个 Header）；
 * 2. 全局有值且局部未设置（'' 或缺失）→ 使用全局值（继承）；
 * 3. 局部设置了非空值 → 使用局部值（覆盖）；
 * 4. 两者均为空 → 不发送该 Header；
 * 5. 接口未声明但全局配置的自定义 Header 同样生效；
 * 6. 不产生重复的认证 Header：同名（忽略大小写）只保留一个，输出键名优先采用局部书写形式。
 *
 * 本轮不区分「继承」与「主动覆盖为空 / 本次禁用全局」：局部留空一律视为继承。
 */
export function mergeHeaders(
  localHeaders: Record<string, string> | undefined,
  globalHeaders: Record<string, string> | undefined
): Record<string, string> {
  const out: Record<string, string> = {}
  const lowerKeys = new Map<string, string>()
  const put = (name: string, value: string | undefined) => {
    if (value === undefined || value === '') return
    const lower = name.toLowerCase()
    const existing = lowerKeys.get(lower)
    if (existing !== undefined) {
      out[existing] = value
      return
    }
    out[name] = value
    lowerKeys.set(lower, name)
  }
  // 先全局（继承基线），再局部（覆盖）
  for (const [k, v] of Object.entries(globalHeaders ?? {})) put(k, v)
  for (const [k, v] of Object.entries(localHeaders ?? {})) {
    const lower = k.toLowerCase()
    const existing = lowerKeys.get(lower)
    if (existing !== undefined && (v === '' || v === undefined)) continue // 局部留空 → 继承全局
    put(k, v)
  }
  return out
}

/** 协议相关请求头（由请求体模式 / HTTP 客户端生成），不受普通 Header 初始化留空规则影响 */
export const PROTOCOL_HEADER_LOWER = new Set(['content-type', 'content-length', 'accept-encoding', 'host', 'connection'])

// 将 path 参数替换、query 拼接为最终 URL（供发送与预览复用）
/** 敏感 Header 名称：跨源发送前需要明确确认 */
export const SENSITIVE_HEADER_RE = /^(authorization|proxy-authorization|x-api-key|api-key|api_key|token|x-auth-token|x-access-token|cookie|set-cookie)$/i

export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER_RE.test(name)
}

/** 基于最终解析后的实际请求 URL 判断是否跨源（协议、主机、端口任一不同即为跨源） */
export function isCrossOrigin(url: string, pageOrigin: string): boolean {
  try {
    return new URL(url).origin !== pageOrigin
  } catch {
    return true
  }
}

/** 工具自身的请求错误：携带消息描述符（语言无关），界面按当前语言渲染 */
export class RequestError extends Error {
  /** 已耗时（ms），供界面在失败时展示 */
  durationMs?: number

  constructor(
    public readonly descriptor: MessageDescriptor,
    options?: { cause?: unknown }
  ) {
    super(descriptor.key, options)
    this.name = 'RequestError'
  }
}

export function isRequestError(e: unknown): e is RequestError {
  return e instanceof RequestError
}

/** 发送前校验最终请求地址：仅接受 http(s)，无效地址阻止发送（返回消息描述符） */
export function validateRequestUrl(url: string): MessageDescriptor | null {
  if (!isHttpUrl(url)) return { key: 'request.error.invalidUrl', params: { url } }
  return null
}

export function buildTryUrl(input: TryRequestInput): string {
  let path = input.path
  for (const [k, v] of Object.entries(input.pathParams)) {
    if (v !== '') path = path.replace(`{${k}}`, encodeURIComponent(v))
  }
  // 保留 Base URL 中的路径部分（如 https://api.example.com/v3），避免重复斜杠
  const url = appendPath(input.baseUrl, path)
  const qs = Object.entries(input.queryParams)
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  return qs ? `${url}?${qs}` : url
}

/** 请求是否因用户取消（AbortController）而中止 */
export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException ? e.name === 'AbortError' : (e as { name?: string } | null)?.name === 'AbortError'
}

/** 重定向被阻止时的错误（浏览器不提供 Location / 状态码 / 响应内容） */
export class RedirectBlockedError extends RequestError {
  constructor(url: string) {
    super({ key: 'request.error.redirectBlocked', params: { url } })
    this.name = 'RedirectBlockedError'
  }
}

/** 与原 axios 默认值一致的 Accept（用户未显式配置时补充，不覆盖用户设置） */
export const DEFAULT_ACCEPT = 'application/json, text/plain, */*'

/** 是否实际携带请求体（空字符串视为无请求体） */
export function hasRequestBody(body: TryRequestInput['body']): boolean {
  if (body == null) return false
  if (typeof body === 'string') return body.length > 0
  return true // FormData / File
}

/** 构造请求头：用户配置优先（名称大小写不敏感），未设置 Accept 时补充原 axios 默认值 */
export function buildRequestHeaders(headers: Record<string, string>): Headers {
  const h = new Headers(headers)
  if (!h.has('accept')) h.set('Accept', DEFAULT_ACCEPT)
  return h
}

function normalizeHeaders(h: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  h.forEach((v, k) => {
    out[k] = v
  })
  return out
}

export async function sendRequest(
  input: TryRequestInput,
  signal?: AbortSignal
): Promise<TryResponse> {
  const url = buildTryUrl(input)
  // fetch 规范禁止 GET / HEAD 携带请求体（会抛 TypeError）；XHR 也会忽略该请求体，并非原样发送。
  // 明确提示而不是显示为普通网络错误；无请求体或空请求体的 GET / HEAD 不受影响。
  if ((input.method === 'get' || input.method === 'head') && hasRequestBody(input.body)) {
    throw new RequestError({ key: 'request.error.bodyOnGetHead' })
  }
  const start = performance.now()
  let res: Response
  try {
    res = await fetch(url, {
      method: input.method,
      headers: buildRequestHeaders(input.headers),
      body: hasRequestBody(input.body) ? input.body : null,
      signal,
      // 禁止自动跟随重定向：不发送下一跳请求，不自动重试
      redirect: 'manual',
      // 与 v0.2.1（axios/XHR 默认 withCredentials=false）一致：同源请求携带浏览器 Cookie 并接受 Set-Cookie，
      // 跨源请求（含白名单目标）不携带 Cookie、不保存 Set-Cookie；用户显式配置的 Authorization 等头不受影响
      credentials: 'same-origin'
    })
  } catch (e) {
    if (isAbortError(e)) {
      throw e
    }
    const durationMs = Math.round(performance.now() - start)
    const ex = new RequestError({ key: 'request.error.network', params: { url } })
    ex.durationMs = durationMs
    throw ex
  }
  const durationMs = Math.round(performance.now() - start)
  // redirect: 'manual' 下浏览器只给出 opaqueredirect（status 0），不披露 Location / 状态码 / 响应体
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    const ex = new RedirectBlockedError(url)
    ex.durationMs = durationMs
    throw ex
  }
  // 读取完整响应文本（浏览器解码后，非网络层原始字节）：作为展示 / 复制的唯一事实来源，避免再序列化失真；
  // 响应体完整读入内存，超大数据受浏览器内存限制（本轮不做流式读取）
  const rawText = await res.text()
  return {
    status: res.status,
    statusText: res.statusText,
    headers: normalizeHeaders(res.headers),
    rawText,
    durationMs,
    mock: false
  }
}
const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No Content',
  301: 'Moved Permanently',
  302: 'Found',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable'
}

export async function mockResponse(
  status: number,
  exampleData: unknown
): Promise<TryResponse> {
  const start = performance.now()
  const delay = 120 + Math.floor(Math.random() * 280)
  await new Promise((r) => setTimeout(r, delay))
  const durationMs = Math.round(performance.now() - start)
  return {
    status,
    statusText: STATUS_TEXT[status] ?? '',
    headers: {
      'content-type': 'application/json',
      'x-yaodoc-mock': 'true'
    },
    rawText: JSON.stringify(exampleData, null, 2) ?? '',
    durationMs,
    mock: true
  }
}
