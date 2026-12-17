import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import type { OpenAPISpec, DocConfig, TagGroup, Endpoint, CustomDoc } from '@/types/openapi'
import {
  fetchOpenApi,
  fetchConfig,
  fetchAuth,
  isAuthError,
  isRateLimited,
  setAuthToken,
  getAuthToken,
  clearAuthToken,
  basicCredentials
} from '@/api/openapi'
import { normalizeSpec } from '@/utils/openapi-normalize'
import { useGlobalParamsStore } from './globalParams'
import { describeFetchError } from '@/api/openapi'
import { translate, type MessageDescriptor } from '@/i18n'

// 状态层：封装文档加载、规格归一化、搜索与 Tab 工作区。
// 视图组件只消费 computed，不感知数据来源（mock / 后端）。
// 文档登录由后端 HTTP Basic 负责；前端管理 Basic 凭证（会话级），并提供
// 登录页编排：启动时先查当前实例的 auth.json，需要登录则展示登录页，否则直接进首页。
// 界面文案：store 中不保存翻译后的文本；默认标题按当前语言计算，
// 错误原因保存为消息描述符（MessageDescriptor），由视图在渲染时翻译。

export const HOME_TAB_ID = '__home__'
export const GLOBAL_PARAMS_TAB_ID = '__global_params__'
export const CUSTOM_DOC_TAB_PREFIX = '__custom__'

export interface SpecialTab {
  id: string
  type: 'global-params' | 'custom-doc'
  docIndex?: number
}

export const useDocStore = defineStore('doc', () => {
  const spec = ref<OpenAPISpec | null>(null)
  const config = ref<DocConfig>({})
  const groups = ref<TagGroup[]>([])
  const loading = ref(false)
  const error = ref<MessageDescriptor | null>(null)

  // 文档登录状态
  const authRequired = ref(false) // 后端是否要求登录
  const authed = ref(false) // 当前会话已通过鉴权
  const authError = ref<MessageDescriptor | null>(null) // 登录失败提示（延迟翻译）
  const authBusy = ref(false) // 登录请求进行中

  // 展开态：记录哪些分组当前处于展开（接口可见），以分组的稳定标识 TagGroup.id 记录
  //（业务分组 	ag:{name}、自动分组 uto:ungrouped），与显示文案无关。默认加载后全部折叠，
  // 由用户按需展开；搜索时强制全展开（见 isExpanded / GroupTree）。
  const expandedTags = ref<Set<string>>(new Set())
  const search = ref('')

  // Tab 工作区：已打开的接口标签 + 特殊标签 + 当前激活标签
  // 主页是虚拟标签（HOME_TAB_ID），不在 openTabs / specialTabs 中，始终存在。
  const openTabs = ref<Endpoint[]>([])
  const specialTabs = ref<SpecialTab[]>([])
  const activeTabId = ref<string>(HOME_TAB_ID)

  async function loadData(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const [s, c] = await Promise.all([fetchOpenApi(), fetchConfig()])
      spec.value = s
      config.value = c
      groups.value = normalizeSpec(s, c)
      useGlobalParamsStore().seedDefaults(
        (c.global_headers ?? []).map((h) => ({ name: h.name, value: h.example ?? '' }))
      )
      // 首次打开 / 文档重载：分组默认全部收起（包括「文档管理」，见 GroupTree）
      expandedTags.value = new Set()
      openTabs.value = []
      specialTabs.value = []
      activeTabId.value = HOME_TAB_ID
    } catch (e) {
      error.value = describeFetchError(e)
      throw e
    } finally {
      loading.value = false
    }
  }

  async function load(): Promise<void> {
    await loadData()
  }

  // 启动编排：先查是否需要登录，再决定展示登录页还是直接加载文档。
  async function initAuth(): Promise<void> {
    authError.value = null
    loading.value = true
    try {
      const info = await fetchAuth()
      authRequired.value = !!info.required
    } catch {
      // 拿不到 auth 信息则视为无需登录，尽量展示文档
      authRequired.value = false
    }

    if (!authRequired.value) {
      try {
        await loadData()
      } catch {
        /* error 已记录 */
      }
      return
    }

    // 需要登录：若会话里已有凭证则尝试直接加载，否则停留在登录页
    if (getAuthToken()) {
      try {
        await loadData()
        authed.value = true
        return
      } catch (e) {
        if (isAuthError(e)) {
          clearAuthToken()
          authed.value = false
        } else {
          error.value = describeFetchError(e)
        }
        return
      }
    }
    authed.value = false
    loading.value = false
  }

  // 登录：提交用户名/密码，成功则加载文档，失败保留在登录页。
  async function login(username: string, password: string): Promise<boolean> {
    authError.value = null
    authBusy.value = true
    try {
      setAuthToken(basicCredentials(password, username))
      await loadData()
      authed.value = true
      return true
    } catch (e) {
      clearAuthToken()
      authed.value = false
      // 失败原因只保存描述符，由登录页按当前语言渲染（切换语言后提示随之更新）
      if (isRateLimited(e)) {
        authError.value = { key: 'errors.rateLimited' }
      } else if (isAuthError(e)) {
        authError.value = { key: 'errors.invalidCredentials' }
      } else {
        authError.value = describeFetchError(e)
      }
      return false
    } finally {
      authBusy.value = false
    }
  }

  function logout(): void {
    clearAuthToken()
    authed.value = false
    authError.value = null
    openTabs.value = []
    specialTabs.value = []
    activeTabId.value = HOME_TAB_ID
  }

  // 是否展示登录页：需要登录且尚未通过鉴权
  const docLocked = computed(() => authRequired.value && !authed.value)

  const isHomeActive = computed(() => activeTabId.value === HOME_TAB_ID)
  const isGlobalParamsActive = computed(() => activeTabId.value === GLOBAL_PARAMS_TAB_ID)

  // 自定义文档页（来自 config.custom_docs）。
  const customDocs = computed<CustomDoc[]>(() => config.value.custom_docs ?? [])
  const isCustomDocActive = computed(() => activeTabId.value.startsWith(CUSTOM_DOC_TAB_PREFIX))
  const activeCustomDoc = computed<CustomDoc | null>(() => {
    if (!activeTabId.value.startsWith(CUSTOM_DOC_TAB_PREFIX)) return null
    const idx = Number(activeTabId.value.slice(CUSTOM_DOC_TAB_PREFIX.length))
    return config.value.custom_docs?.[idx] ?? null
  })

  const title = computed(() => config.value.title ?? spec.value?.info.title ?? translate('app.apiDocs'))

  // 浏览器标签页标题：优先使用当前业务系统的文档标题（config.title → OpenAPI info.title），
  // 便于同时打开多个项目的文档时区分；尚无有效标题（未加载、登录页、未配置或为空白）时
  // 回退为工具自身的默认标题（按当前语言：YaoDoc 文档 / YaoDoc Docs，静态 index.html 仅作首屏占位）。
  // 沿用现有标题配置，不新增参数。
  const documentTitle = computed(() => {
    const isValid = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
    // 空白的 title 视为未配置，继续尝试 OpenAPI info.title
    const raw = isValid(config.value.title) ? config.value.title : spec.value?.info?.title
    return isValid(raw) ? raw.trim() : translate('app.docTitle')
  })
  if (typeof document !== 'undefined') {
    watch(documentTitle, (t) => void (document.title = t), { immediate: true })
  }

  const allEndpoints = computed<Endpoint[]>(() =>
    groups.value.flatMap((g) => g.endpoints)
  )

  const activeEndpoint = computed(() => {
    if (activeTabId.value === HOME_TAB_ID || activeTabId.value === GLOBAL_PARAMS_TAB_ID) {
      return null
    }
    return openTabs.value.find((e) => e.id === activeTabId.value) ?? null
  })

  // 搜索：按路径 / 名称 / 方法过滤，保留分组结构；搜索时强制展开所有匹配分组。
  const isSearching = computed(() => search.value.trim().length > 0)

  const filteredGroups = computed<TagGroup[]>(() => {
    const q = search.value.trim().toLowerCase()
    if (!q) return groups.value
    return groups.value
      .map((g) => ({
        ...g,
        endpoints: g.endpoints.filter(
          (e) =>
            e.path.toLowerCase().includes(q) ||
            e.summary.toLowerCase().includes(q) ||
            e.method.includes(q)
        )
      }))
      .filter((g) => g.endpoints.length > 0)
  })

  /** 按分组稳定标识（TagGroup.id）切换展开态 */
  function toggleGroup(id: string): void {
    const next = new Set(expandedTags.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedTags.value = next
  }

  // 分组是否展开（按 TagGroup.id）：搜索时一律展开，便于浏览命中结果
  function isExpanded(id: string): boolean {
    return isSearching.value || expandedTags.value.has(id)
  }

  // 打开接口标签：已打开则切到该标签，未打开则追加；同时确保所属分组展开
  function openEndpoint(id: string, options?: { silent?: boolean }): void {
    const ep = allEndpoints.value.find((e) => e.id === id)
    if (!ep) return

    if (!openTabs.value.some((t) => t.id === id)) {
      openTabs.value.push(ep)
    }
    if (!options?.silent) {
      activeTabId.value = id
    }

    const group = groups.value.find((g) => g.endpoints.some((e) => e.id === id))
    if (group) {
      const next = new Set(expandedTags.value)
      next.add(group.id)
      expandedTags.value = next
    }
  }

  function activateTab(id: string): void {
    if (
      id === HOME_TAB_ID ||
      id === GLOBAL_PARAMS_TAB_ID ||
      specialTabs.value.some((t) => t.id === id) ||
      openTabs.value.some((t) => t.id === id)
    ) {
      activeTabId.value = id
    }
  }

  // 特殊标签只保存稳定标识，不保存显示文案（全局参数页标题由视图按当前语言渲染）
  function openGlobalParams(): void {
    if (!specialTabs.value.some((t) => t.id === GLOBAL_PARAMS_TAB_ID)) {
      specialTabs.value.push({ id: GLOBAL_PARAMS_TAB_ID, type: 'global-params' })
    }
    activeTabId.value = GLOBAL_PARAMS_TAB_ID
  }

  function openCustomDoc(index: number): void {
    const docs = config.value.custom_docs ?? []
    const doc = docs[index]
    if (!doc) return
    const id = `${CUSTOM_DOC_TAB_PREFIX}${index}`
    if (!specialTabs.value.some((t) => t.id === id)) {
      specialTabs.value.push({ id, type: 'custom-doc', docIndex: index })
    }
    activeTabId.value = id
  }

  function closeTab(id: string): void {
    // 特殊标签
    const sIdx = specialTabs.value.findIndex((t) => t.id === id)
    if (sIdx !== -1) {
      const closingId = specialTabs.value[sIdx].id
      specialTabs.value.splice(sIdx, 1)
      if (activeTabId.value === closingId) {
        const next =
          specialTabs.value[sIdx] ?? specialTabs.value[sIdx - 1] ?? openTabs.value[0] ?? null
        activeTabId.value = next?.id ?? HOME_TAB_ID
      }
      return
    }

    // 接口标签
    const idx = openTabs.value.findIndex((t) => t.id === id)
    if (idx === -1) return

    const closingId = openTabs.value[idx].id
    openTabs.value.splice(idx, 1)

    if (activeTabId.value === closingId) {
      const next =
        openTabs.value[idx] ?? openTabs.value[idx - 1] ?? specialTabs.value[0] ?? null
      activeTabId.value = next?.id ?? HOME_TAB_ID
    }

    if (openTabs.value.length === 0 && specialTabs.value.length === 0) {
      activeTabId.value = HOME_TAB_ID
    }
  }

  function closeOtherTabs(keepId: string): void {
    openTabs.value = openTabs.value.filter((t) => t.id === keepId)
    specialTabs.value = specialTabs.value.filter((t) => t.id === keepId)
    activeTabId.value = keepId
  }

  function closeAllTabs(): void {
    openTabs.value = []
    specialTabs.value = []
    activeTabId.value = HOME_TAB_ID
  }

  function setSearch(q: string): void {
    search.value = q
  }

  return {
    spec,
    config,
    groups,
    loading,
    error,
    authRequired,
    authed,
    authError,
    authBusy,
    docLocked,
    expandedTags,
    openTabs,
    specialTabs,
    activeTabId,
    search,
    title,
    documentTitle,
    isHomeActive,
    isGlobalParamsActive,
    isSearching,
    allEndpoints,
    activeEndpoint,
    filteredGroups,
    customDocs,
    isCustomDocActive,
    activeCustomDoc,
    initAuth,
    load,
    login,
    logout,
    toggleGroup,
    isExpanded,
    openEndpoint,
    openGlobalParams,
    openCustomDoc,
    activateTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    setSearch
  }
})
