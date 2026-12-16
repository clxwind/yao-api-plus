import axios from 'axios'
import type { OpenAPISpec, DocConfig } from '@/types/openapi'

// 数据访问层：只负责从 yao-api-plus 服务层取数据，不关心视图。
// 内部数据接口（openapi.json / config.json / auth.json）与文档页面位于同一挂载路径下
// （默认 /docs/yao-api-plus，也可自定义），因此按**当前文档页面的 URL** 解析接口地址，
// 不再硬编码任何路径：同一份构建产物可挂载到任意 mount_path。
//
// 注意区分两类请求：
// - 文档内部请求（本文件）：始终相对于文档页面目录；
// - 在线调试的业务请求（api/request.ts）：使用 OpenAPI servers / Base URL，与文档挂载路径无关。
//
// 文档登录走后端 HTTP Basic：前端在登录页收集用户名/密码，构造 Basic 凭证后
// 注入到后续同源请求的 Authorization 头。凭证保存在会话级 sessionStorage，
// 刷新页面不丢失，关闭标签页即清除。

/**
 * 解析文档页面所在目录（以 / 结尾），作为内部数据接口的基址。
 *
 * 后端对无末尾斜杠的页面访问会重定向到带斜杠地址，因此页面 URL 始终是目录形式；
 * 这里再做一次兜底：若 pathname 不以 / 结尾，则把最后一段视为目录并补齐斜杠。
 * 查询参数与片段不参与解析（页面带 ?query 或 #hash 时接口地址不受影响）。
 */
export function resolveDocsBase(pageUrl: string): string {
  const u = new URL(pageUrl)
  const pathname = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`
  return `${u.origin}${pathname}`
}

/** 内部数据接口地址：按当前文档页面 URL 解析（非浏览器环境回退为相对路径） */
function dataUrl(file: 'openapi.json' | 'config.json' | 'auth.json'): string {
  if (typeof location === 'undefined') return `./${file}`
  return new URL(file, resolveDocsBase(location.href)).toString()
}

let authToken: string | null = null

export interface AuthInfo {
  required: boolean
  type: string
}

export function setAuthToken(token: string | null): void {
  authToken = token
  if (token) sessionStorage.setItem('yao-api-auth', token)
  else sessionStorage.removeItem('yao-api-auth')
}

export function getAuthToken(): string | null {
  if (authToken) return authToken
  authToken = sessionStorage.getItem('yao-api-auth')
  return authToken
}

export function clearAuthToken(): void {
  authToken = null
  sessionStorage.removeItem('yao-api-auth')
}

/** 由用户名 + 密码构造 Basic 凭证头值（Unicode 安全 base64）。 */
export function basicCredentials(password: string, username: string): string {
  const raw = `${username}:${password}`
  const b64 = btoa(unescape(encodeURIComponent(raw)))
  return 'Basic ' + b64
}

export function isAuthError(e: unknown): boolean {
  return axios.isAxiosError(e) && e.response?.status === 401
}

/** 登录失败次数过多被限速（服务端 429） */
export function isRateLimited(e: unknown): boolean {
  return axios.isAxiosError(e) && e.response?.status === 429
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json' }
  const t = getAuthToken()
  if (t) h['Authorization'] = t
  return h
}

/** 公开端点：返回是否需要登录（不携带凭证）。 */
export async function fetchAuth(): Promise<AuthInfo> {
  const { data } = await axios.get<AuthInfo>(dataUrl('auth.json'), {
    headers: { Accept: 'application/json' }
  })
  return data
}

export async function fetchOpenApi(): Promise<OpenAPISpec> {
  const { data } = await axios.get<OpenAPISpec>(dataUrl('openapi.json'), { headers: headers() })
  return data
}

export async function fetchConfig(): Promise<DocConfig> {
  try {
    const { data } = await axios.get<DocConfig>(dataUrl('config.json'), { headers: headers() })
    return data
  } catch (e) {
    // 鉴权失败（401）必须向上抛出，供登录流程判断；
    // 其余配置缺失不影响文档渲染，回退为空配置。
    if (isAuthError(e)) throw e
    return {}
  }
}
