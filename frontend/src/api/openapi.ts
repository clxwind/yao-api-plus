import axios from 'axios'
import type { OpenAPISpec, DocConfig } from '@/types/openapi'

// 数据访问层：只负责从 yao-api-plus 服务层取数据，不关心视图。
// 生产期由后端在根路径提供 /yao-api/*；开发期由 public/yao-api/* 提供 mock。
//
// 文档登录走后端 HTTP Basic：前端在登录页收集用户名/密码，构造 Basic 凭证后
// 注入到后续同源请求的 Authorization 头。凭证保存在会话级 sessionStorage，
// 刷新页面不丢失，关闭标签页即清除。

const OPENAPI_URL = '/yao-api/openapi.json'
const CONFIG_URL = '/yao-api/config.json'
const AUTH_URL = '/yao-api/auth.json'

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
  const { data } = await axios.get<AuthInfo>(AUTH_URL, {
    headers: { Accept: 'application/json' }
  })
  return data
}

export async function fetchOpenApi(): Promise<OpenAPISpec> {
  const { data } = await axios.get<OpenAPISpec>(OPENAPI_URL, { headers: headers() })
  return data
}

export async function fetchConfig(): Promise<DocConfig> {
  try {
    const { data } = await axios.get<DocConfig>(CONFIG_URL, { headers: headers() })
    return data
  } catch (e) {
    // 鉴权失败（401）必须向上抛出，供登录流程判断；
    // 其余配置缺失不影响文档渲染，回退为空配置。
    if (isAuthError(e)) throw e
    return {}
  }
}
