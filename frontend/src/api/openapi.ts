import axios from 'axios'
import type { OpenAPISpec, DocConfig } from '@/types/openapi'
import type { MessageDescriptor } from '@/i18n'
import { resolveDocsBase } from './docsBase'
import { instanceId, readSession, writeSession } from '@/store/instanceStorage'

// 数据访问层：只负责从 YaoDoc 服务层取数据，不关心视图。
// 内部数据接口（openapi.json / config.json / auth.json）与文档页面位于同一挂载路径下
// （默认 /yaodoc，也可自定义），因此按**当前文档页面的 URL** 解析接口地址
// （见 docsBase.ts），不再硬编码任何路径：同一份构建产物可挂载到任意 mount_path。
//
// 注意区分两类请求：
// - 文档内部请求（本文件）：始终相对于文档页面目录；
// - 在线调试的业务请求（api/request.ts）：使用 OpenAPI servers / Base URL，与文档挂载路径无关，
//   不携带这里的文档登录凭证。
//
// 文档登录走后端 HTTP Basic：前端在登录页收集用户名/密码，构造 Basic 凭证后
// 注入到**当前文档实例**的内部数据请求。凭证保存在会话级 sessionStorage，键按文档实例
// 命名空间隔离（store/instanceStorage.ts）：同源下不同挂载路径 / 部署路径的实例互不读取
// 对方的凭证；刷新页面不丢失，关闭标签页即清除。

export { resolveDocsBase } from './docsBase'

const AUTH_KEY = 'auth'
// 内存缓存按实例标识区分：页面在实例间切换（正常情况下伴随整页重新加载）时不会沿用其他实例的凭证
let authCache: { instance: string; token: string | null } | null = null

export interface AuthInfo {
  required: boolean
  type: string
}

export function setAuthToken(token: string | null): void {
  authCache = { instance: instanceId(), token }
  writeSession(AUTH_KEY, token)
}

export function getAuthToken(): string | null {
  if (authCache && authCache.instance === instanceId()) return authCache.token
  const token = readSession(AUTH_KEY)
  authCache = { instance: instanceId(), token }
  return token
}

export function clearAuthToken(): void {
  authCache = { instance: instanceId(), token: null }
  writeSession(AUTH_KEY, null)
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

/**
 * 把文档数据接口的加载错误转成消息描述符（延迟到渲染时按当前语言翻译）：
 * - 有响应：带 HTTP 状态码的提示（401 / 429 由登录流程单独处理，不会走到这里）；
 * - 无响应：网络不可达；
 * - 其他：原样透出错误消息。
 */
export function describeFetchError(e: unknown): MessageDescriptor {
  if (axios.isAxiosError(e)) {
    if (e.response) return { key: 'errors.http', params: { status: e.response.status } }
    return { key: 'errors.network' }
  }
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return message ? { key: 'errors.unexpected', params: { message } } : { key: 'errors.loadFailed' }
}

/** 内部数据接口地址：按当前文档页面 URL 解析（非浏览器环境回退为相对路径） */
function dataUrl(file: 'openapi.json' | 'config.json' | 'auth.json'): string {
  if (typeof location === 'undefined') return `./${file}`
  return new URL(file, resolveDocsBase(location.href)).toString()
}

/** 仅用于当前实例的内部数据请求（openapi.json / config.json），不会附加到在线调试的业务请求 */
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
