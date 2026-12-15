import axios from 'axios'
import type { AxiosError } from 'axios'
import type { HttpMethod } from '@/types/openapi'

// Try-It-Out 的请求执行层：
// - sendRequest：真实请求（走 axios，validateStatus 不抛错以便展示 4xx/5xx）
// - mockResponse：当无后端时用响应 schema 合成示例，便于离线演示
// 两者返回统一的 TryResponse，UI 无需关心来源。

export interface TryResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  data: unknown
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
export function buildTryUrl(input: TryRequestInput): string {
  let path = input.path
  for (const [k, v] of Object.entries(input.pathParams)) {
    if (v !== '') path = path.replace(`{${k}}`, encodeURIComponent(v))
  }
  const base = input.baseUrl.replace(/\/+$/, '')
  const url = `${base}${path}`
  const qs = Object.entries(input.queryParams)
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  return qs ? `${url}?${qs}` : url
}

function normalizeHeaders(h: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (h && typeof h === 'object') {
    for (const [k, v] of Object.entries(h as Record<string, unknown>)) {
      out[k] = Array.isArray(v) ? v.join(', ') : String(v)
    }
  }
  return out
}

function tryParse(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export async function sendRequest(
  input: TryRequestInput,
  signal?: AbortSignal
): Promise<TryResponse> {
  const url = buildTryUrl(input)
  const start = performance.now()
  let res
  try {
    res = await axios.request({
      url,
      method: input.method,
      headers: input.headers,
      data: input.body,
      signal,
      // 不抛错，4xx/5xx 也作为响应展示
      validateStatus: () => true,
      // 保留原始字符串，避免 axios 自动 JSON 解析后再 stringify 失真
      transformResponse: [(d: unknown) => d]
    })
  } catch (e) {
    if (axios.isCancel(e)) {
      throw e
    }
    const err = e as AxiosError
    const durationMs = Math.round(performance.now() - start)
    const ex = new Error(
      err.code === 'ERR_NETWORK'
        ? `网络错误：无法连接 ${url}（请确认后端已启动，或在调试区开启「模拟响应」）`
        : err.message
    )
    ;(ex as Error & { durationMs?: number }).durationMs = durationMs
    throw ex
  }
  const durationMs = Math.round(performance.now() - start)
  return {
    status: res.status,
    statusText: res.statusText,
    headers: normalizeHeaders(res.headers),
    data: tryParse(res.data),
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
      'x-yao-api-mock': 'true'
    },
    data: exampleData,
    durationMs,
    mock: true
  }
}
