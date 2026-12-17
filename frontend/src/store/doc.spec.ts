// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { nextTick } from 'vue'
import { useDocStore, HOME_TAB_ID } from './doc'
import { fetchOpenApi, fetchConfig } from '@/api/openapi'
import { tagGroupId } from '@/utils/openapi-normalize'
import { useLocale } from '@/test/helpers'
import { formatMessage, setLocale } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'

// 数据层全部 mock：这里只验证展开态 / 标签页 / 搜索的状态流转，不关心取数细节。
// 保留真实的 describeFetchError / isAuthError 等纯函数，仅替换网络请求与凭证读写。
vi.mock('@/api/openapi', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/api/openapi')>()
  return {
    ...mod,
    fetchOpenApi: vi.fn(),
    fetchConfig: vi.fn().mockResolvedValue({}),
    fetchAuth: vi.fn().mockResolvedValue({ required: false, type: 'basic' }),
    setAuthToken: vi.fn(),
    getAuthToken: () => null,
    clearAuthToken: vi.fn(),
    basicCredentials: () => ''
  }
})

let pinia: Pinia

// 每个用例独立的 Pinia；用例结束后释放，避免旧 store 的 document.title 监听器在切换语言时继续写入
function freshPinia(): void {
  pinia = createPinia()
  setActivePinia(pinia)
}

const spec = {
  openapi: '3.1.0',
  info: { title: 'T' },
  paths: {
    '/a': { get: { tags: ['G1'], summary: 'A' } },
    '/b': { post: { tags: ['G2'], summary: 'B' } }
  }
} as unknown as OpenAPISpec

describe('doc store · 左侧分组默认折叠', () => {
  beforeEach(() => {
    vi.mocked(fetchOpenApi).mockResolvedValue(spec)
    freshPinia()
  })
  afterEach(() => disposePinia(pinia))

  it('加载后所有分组默认收起；手动展开 / 收起记录在 expandedTags', async () => {
    const doc = useDocStore()
    await doc.load()
    expect(doc.groups.map((g) => g.name)).toEqual(['G1', 'G2'])
    expect(doc.expandedTags.size).toBe(0)
    expect(doc.isExpanded(tagGroupId('G1'))).toBe(false)
    doc.toggleGroup(tagGroupId('G1'))
    expect(doc.isExpanded(tagGroupId('G1'))).toBe(true)
    expect(doc.isExpanded(tagGroupId('G2'))).toBe(false)
    doc.toggleGroup(tagGroupId('G1'))
    expect(doc.expandedTags.size).toBe(0)
  })

  it('搜索时强制展开全部匹配分组；清空搜索后恢复为用户手动展开的分组', async () => {
    const doc = useDocStore()
    await doc.load()
    doc.toggleGroup(tagGroupId('G2'))
    doc.setSearch('a')
    expect(doc.isSearching).toBe(true)
    expect(doc.filteredGroups.map((g) => g.name)).toEqual(['G1'])
    expect(doc.isExpanded(tagGroupId('G1'))).toBe(true) // 搜索命中 → 强制展开
    doc.setSearch('')
    expect(doc.isSearching).toBe(false)
    expect(doc.isExpanded(tagGroupId('G1'))).toBe(false) // 未手动展开 → 恢复收起
    expect(doc.isExpanded(tagGroupId('G2'))).toBe(true) // 手动展开的保留
  })

  it('打开接口时自动展开所属分组（定位）；切换标签页不改变展开态与工作区', async () => {
    const doc = useDocStore()
    await doc.load()
    doc.openEndpoint('POST /b')
    expect(doc.activeEndpoint?.id).toBe('POST /b')
    expect(doc.expandedTags.has(tagGroupId('G2'))).toBe(true)
    expect(doc.expandedTags.has(tagGroupId('G1'))).toBe(false)
    doc.openEndpoint('GET /a')
    doc.activateTab('POST /b')
    doc.activateTab(HOME_TAB_ID)
    expect(doc.openTabs.map((t) => t.id)).toEqual(['POST /b', 'GET /a'])
    expect(doc.expandedTags.has(tagGroupId('G1'))).toBe(true)
    expect(doc.expandedTags.has(tagGroupId('G2'))).toBe(true)
  })

  it('文档重载后恢复默认折叠并清空工作区', async () => {
    const doc = useDocStore()
    await doc.load()
    doc.toggleGroup(tagGroupId('G1'))
    doc.openEndpoint('GET /a')
    await doc.load()
    expect(doc.expandedTags.size).toBe(0)
    expect(doc.openTabs).toEqual([])
    expect(doc.activeTabId).toBe(HOME_TAB_ID)
  })
})

describe('doc store · 浏览器标签页标题', () => {
  beforeEach(() => {
    vi.mocked(fetchOpenApi).mockResolvedValue(spec)
    freshPinia()
    useLocale('zh-CN')
  })
  afterEach(() => disposePinia(pinia))

  it('优先使用业务系统文档标题（config.title → OpenAPI info.title），无有效标题时回退「YaoDoc 文档」', async () => {
    const doc = useDocStore()
    // 未加载（如登录页）：回退默认标题
    expect(doc.documentTitle).toBe('YaoDoc 文档')
    expect(document.title).toBe('YaoDoc 文档')

    // 加载后：config 未配置 title → 使用 OpenAPI info.title
    await doc.load()
    expect(doc.documentTitle).toBe('T')
    expect(document.title).toBe('T')

    // 显式配置的 title 优先于 info.title
    doc.config = { title: '订单服务 API' }
    await nextTick()
    expect(document.title).toBe('订单服务 API')
    // 页头品牌仍沿用原有回退逻辑，不受影响
    expect(doc.title).toBe('订单服务 API')

    // 空白标题视为无效 → 回退到 info.title
    doc.config = { title: '   ' }
    await nextTick()
    expect(document.title).toBe('T')

    // 无任何有效标题 → 回退默认标题
    doc.spec = null
    doc.config = {}
    await nextTick()
    expect(doc.documentTitle).toBe('YaoDoc 文档')
    expect(document.title).toBe('YaoDoc 文档')
  })

  it('默认标题随语言切换（YaoDoc 文档 / YaoDoc Docs）；业务标题不受语言影响', async () => {
    const doc = useDocStore()
    expect(doc.title).toBe('API 文档')
    expect(doc.documentTitle).toBe('YaoDoc 文档')
    setLocale('en-US', { persist: false })
    await nextTick()
    expect(doc.title).toBe('API Docs')
    expect(doc.documentTitle).toBe('YaoDoc Docs')
    expect(document.title).toBe('YaoDoc Docs')
    // 业务标题优先且不翻译
    doc.config = { title: '订单服务 API' }
    await nextTick()
    expect(document.title).toBe('订单服务 API')
    setLocale('zh-CN', { persist: false })
    await nextTick()
    expect(document.title).toBe('订单服务 API')
  })
})

describe('doc store · 加载失败原因保存为消息描述符', () => {
  beforeEach(() => {
    freshPinia()
    useLocale('zh-CN')
  })
  afterEach(() => disposePinia(pinia))

  it('非 HTTP 错误（如网络不可达的 axios 错误）→ errors.network，由视图按语言渲染', async () => {
    const doc = useDocStore()
    const axiosLike = Object.assign(new Error('Network Error'), { isAxiosError: true, response: undefined })
    vi.mocked(fetchOpenApi).mockRejectedValueOnce(axiosLike)
    await expect(doc.load()).rejects.toThrow('Network Error')
    expect(doc.error).toEqual({ key: 'errors.network' })
    expect(formatMessage(doc.error)).toBe('网络错误，无法连接文档服务')
    setLocale('en-US', { persist: false })
    expect(formatMessage(doc.error)).toBe('Network error: unable to reach the docs service')
  })

  it('HTTP 错误 → 带状态码；未知错误 → 原样透出消息', async () => {
    const doc = useDocStore()
    vi.mocked(fetchOpenApi).mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 503'), { isAxiosError: true, response: { status: 503 } })
    )
    await expect(doc.load()).rejects.toThrow()
    expect(formatMessage(doc.error)).toBe('请求失败（HTTP 503）')
    vi.mocked(fetchOpenApi).mockRejectedValueOnce(new Error('boom'))
    vi.mocked(fetchConfig).mockResolvedValueOnce({})
    await expect(doc.load()).rejects.toThrow('boom')
    expect(formatMessage(doc.error)).toBe('boom')
  })
})
