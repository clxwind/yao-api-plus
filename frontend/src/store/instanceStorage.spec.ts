// @vitest-environment happy-dom
/**
 * 文档实例标识与浏览器存储命名空间：
 * 同源下不同挂载路径 / 部署路径的文档实例，登录凭证、全局参数与界面偏好互不串扰。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import {
  instanceId,
  instanceStorageKey,
  instanceStoragePrefix,
  readLocal,
  readSession,
  writeLocal,
  writeSession
} from './instanceStorage'
import { useGlobalParamsStore } from './globalParams'
import { useUiStore } from './ui'
import { clearAuthToken, getAuthToken, setAuthToken } from '@/api/openapi'

const A = 'http://h:8000/api-reference/' // 同源、不同挂载路径的两个实例
const B = 'http://h:8000/internal/tools/docs/'

/** 切换当前页面地址（模拟在同一标签页内访问另一个文档实例） */
function use(url: string): void {
  ;(window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(url)
}

/** 模拟一次全新页面加载：新的 pinia + 从存储恢复 */
function freshStores() {
  setActivePinia(createPinia())
  const gp = useGlobalParamsStore()
  gp.load()
  return { gp, ui: useUiStore() }
}

describe('instanceId · 实例标识解析', () => {
  it('按完整部署路径区分实例：同源不同 mount_path 视为不同实例', () => {
    expect(instanceId(A)).toBe('http://h:8000/api-reference/')
    expect(instanceId(B)).toBe('http://h:8000/internal/tools/docs/')
    expect(instanceId(A)).not.toBe(instanceId(B))
  })

  it('包含反向代理部署路径', () => {
    expect(instanceId('https://example.com/svc/yaodoc/')).toBe(
      'https://example.com/svc/yaodoc/'
    )
    expect(instanceId('https://example.com/svc/yaodoc/')).not.toBe(
      instanceId('https://example.com/other/yaodoc/')
    )
  })

  it('忽略 query / hash，统一末尾斜杠：同一实例的标识一致', () => {
    expect(instanceId('http://h:8000/api-reference?token=1&tab=2#debug')).toBe(instanceId(A))
    expect(instanceId('http://h:8000/api-reference')).toBe(instanceId(A))
  })

  it('不同协议 / 主机 / 端口视为不同实例', () => {
    expect(instanceId('http://h:8000/api-reference/')).not.toBe(instanceId('http://h:9000/api-reference/'))
    expect(instanceId('http://h:8000/api-reference/')).not.toBe(instanceId('https://h:8000/api-reference/'))
  })

  it('键格式：yaodoc 前缀 + 实例标识 + 数据键，与原版 yao-api 的固定键不同', () => {
    expect(instanceStoragePrefix(A)).toBe('yaodoc:http://h:8000/api-reference/:')
    expect(instanceStorageKey('auth', A)).toBe('yaodoc:http://h:8000/api-reference/:auth')
    // 原版 yao-api 使用无命名空间的固定键（如 yao-api-auth），两者互不重叠
    expect(instanceStorageKey('auth', A)).not.toBe('yao-api-auth')
    expect(instanceStorageKey('global-params', A)).not.toBe('yao-api-global-params')
    expect(instanceStorageKey('auth', A).startsWith('yaodoc:')).toBe(true)
  })
})

describe('实例级存储隔离', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    use(A)
  })

  it('两个实例分别保存不同的全局 Header / Query，互不覆盖；删除只影响当前实例', () => {
    use(A)
    const { gp: gpA } = freshStores()
    gpA.add({ name: 'X-Tenant', value: 'tenant-a', type: 'header' })
    gpA.add({ name: 'lang', value: 'zh', type: 'query' })

    use(B)
    const { gp: gpB } = freshStores()
    expect(gpB.params).toEqual([]) // 不读取实例 A 的参数
    gpB.add({ name: 'X-Tenant', value: 'tenant-b', type: 'header' })

    use(A)
    const back = freshStores().gp
    expect(back.headers.map((h) => h.value)).toEqual(['tenant-a'])
    expect(back.queries.map((q) => q.value)).toEqual(['zh'])
    // 删除 A 的 Query 不影响 B
    back.remove(back.queries[0].id)
    use(B)
    const again = freshStores().gp
    expect(again.headers.map((h) => h.value)).toEqual(['tenant-b'])
    expect(again.queries).toEqual([])
  })

  it('同一实例刷新后保持原有持久化行为', () => {
    use(A)
    freshStores().gp.add({ name: 'X-Trace', value: 't-1', type: 'header' })
    writeLocal('custom', 'kept')
    writeSession('auth', 'Basic c2Vzc2lvbg==')
    // 模拟刷新：同一地址重新读取
    use('http://h:8000/api-reference?reload=1')
    const { gp } = freshStores()
    expect(gp.headers[0]?.value).toBe('t-1')
    expect(readLocal('custom')).toBe('kept')
    expect(readSession('auth')).toBe('Basic c2Vzc2lvbg==')
  })

  it('认证凭证按实例隔离：两个实例使用不同的登录凭证互不串用；登出仅清除当前实例', () => {
    use(A)
    expect(getAuthToken()).toBeNull()
    setAuthToken('Basic YWRtaW46cGFzc3dvcmQtYQ==') // admin:password-a
    expect(getAuthToken()).toBe('Basic YWRtaW46cGFzc3dvcmQtYQ==')

    use(B)
    expect(getAuthToken()).toBeNull() // 不读取实例 A 的凭证
    setAuthToken('Basic YWRtaW46cGFzc3dvcmQtYg==') // admin:password-b
    expect(getAuthToken()).toBe('Basic YWRtaW46cGFzc3dvcmQtYg==')

    use(A)
    expect(getAuthToken()).toBe('Basic YWRtaW46cGFzc3dvcmQtYQ==')
    clearAuthToken() // 实例 A 登出
    expect(getAuthToken()).toBeNull()
    use(B)
    expect(readSession('auth')).toBe('Basic YWRtaW46cGFzc3dvcmQtYg==') // B 不受影响
  })

  it('界面偏好（主题 / 侧栏折叠）按实例持久化，互不干扰', async () => {
    use(A)
    const { ui: uiA } = freshStores()
    expect(uiA.theme).toBe('blue')
    uiA.setTheme('dark')
    uiA.toggleSidebar()
    await nextTick() // watch 异步写入存储

    use(B)
    const { ui: uiB } = freshStores()
    expect(uiB.theme).toBe('blue') // 不读取 A 的主题
    expect(uiB.sidebarCollapsed).toBe(false)
    uiB.setTheme('green')
    await nextTick()

    use(A)
    const { ui: back } = freshStores()
    expect(back.theme).toBe('dark')
    expect(back.sidebarCollapsed).toBe(true)
    use(B)
    expect(freshStores().ui.theme).toBe('green')
  })

  it('旧版固定存储键及旧名称实例命名空间数据不被读取、迁移或删除', () => {
    // 预置原版 / 旧版使用的固定键
    localStorage.setItem('yao-api-global-params', JSON.stringify([{ id: 'l', name: 'X-Old', value: 'legacy', type: 'header' }]))
    localStorage.setItem('yao-api-ui-theme', 'dark')
    sessionStorage.setItem('yao-api-auth', 'Basic bGVnYWN5')
    const oldPrefix = 'yao-api-plus:http://h:8000/api-reference/:'
    localStorage.setItem(`${oldPrefix}global-params`, JSON.stringify([{ id: 'o', name: 'X-YaoApiPlus', value: 'old', type: 'header' }]))
    localStorage.setItem(`${oldPrefix}ui-theme`, 'green')
    sessionStorage.setItem(`${oldPrefix}auth`, 'Basic b2xk')

    use(A)
    const { gp, ui } = freshStores()
    expect(gp.params).toEqual([]) // 不读取旧键
    expect(ui.theme).toBe('blue')
    expect(getAuthToken()).toBeNull()
    // 新写入落到实例命名空间，不触碰旧键
    gp.add({ name: 'X-New', value: 'n', type: 'header' })
    setAuthToken('Basic bmV3')
    clearAuthToken() // 登出不删除旧版键
    expect(localStorage.getItem('yao-api-global-params')).toContain('X-Old')
    expect(localStorage.getItem('yao-api-ui-theme')).toBe('dark')
    expect(sessionStorage.getItem('yao-api-auth')).toBe('Basic bGVnYWN5')
    expect(localStorage.getItem(`${oldPrefix}global-params`)).toContain('X-YaoApiPlus')
    expect(localStorage.getItem(`${oldPrefix}ui-theme`)).toBe('green')
    expect(sessionStorage.getItem(`${oldPrefix}auth`)).toBe('Basic b2xk')
    // 存储中仅有当前实例命名空间键（yaodoc: 前缀）与预置的旧键
    const keys = { ...localStorage }
    expect(Object.keys(keys).filter((k) => k.startsWith('yaodoc:'))).toEqual([instanceStorageKey('global-params')])
  })
})
