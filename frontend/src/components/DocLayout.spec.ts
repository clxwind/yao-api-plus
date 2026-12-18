// @vitest-environment happy-dom
/**
 * DocLayout：顶部标签页以 v-show 保留 EndpointDetail / TryItOut 实例，
 * 切换标签页不重置各接口独立的调试状态（模拟开关等）；左侧分组树默认折叠。
 * 语言切换（i18n）同样不得刷新页面或丢失任何组件状态。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import DocLayout from './DocLayout.vue'
import EndpointDetail from './EndpointDetail.vue'
import TryItOut from './TryItOut.vue'
import ResponseBody from './ResponseBody.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import JsonBodyEditor from './JsonBodyEditor.vue'
import { sendRequest } from '@/api/request'
import { useDocStore, HOME_TAB_ID } from '@/store/doc'
import { normalizeSpec } from '@/utils/openapi-normalize'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'
import demoJson from '@/utils/__fixtures__/demo-openapi.json'

// 使用较小的分页预算验证多 Tab 的窗口状态隔离（不改变真实生产阈值）
vi.mock('@/utils/json-tree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/json-tree')>()
  return { ...actual, VIEWER_LIMITS: { ...actual.VIEWER_LIMITS, maxRenderedRows: 20 } }
})

vi.mock('@/api/request', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/api/request')>()
  return {
    ...mod,
    sendRequest: vi
      .fn()
      .mockResolvedValue({
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        rawText: '{"a":{"b":{"c":1}}}',
        durationMs: 1,
        mock: false
      })
  }
})

const demo = demoJson as unknown as OpenAPISpec
const ID_A = 'GET /schema-tests/params/echo'
const ID_B = 'POST /schema-tests/defaults/showcase'

async function mountLayout() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = demo
  doc.groups = normalizeSpec(demo, {})
  const wrapper = mount(DocLayout, { attachTo: document.body, global: appPlugins(pinia) })
  await wrapper.vm.$nextTick()
  return { wrapper, doc }
}

function mockSwitch(wrapper: VueWrapper, id: string) {
  const tryIt = wrapper.findAllComponents(TryItOut).find((w) => w.props('endpoint').id === id)
  if (!tryIt) throw new Error(`TryItOut for ${id} not mounted`)
  return tryIt.findComponent({ name: 'ElSwitch' })
}

describe('DocLayout · 标签页切换保留调试状态', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    useLocale('zh-CN')
  })

  it('各接口标签页的 Script 请求地址状态互不影响', async () => {
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    await wrapper.vm.$nextTick()
    const tryA = wrapper.findAllComponents(TryItOut).find((w) => w.props('endpoint').id === ID_A)
    const tryB = wrapper.findAllComponents(TryItOut).find((w) => w.props('endpoint').id === ID_B)
    if (!tryA || !tryB) throw new Error('TryItOut not mounted')
    await tryA.find('.try-base input').setValue('https://only-a.example.com')
    await tryA.find('.try-path input').setValue('/only-a-path')
    await wrapper.vm.$nextTick()

    const curlOf = (id: string) => {
      const detail = wrapper.findAllComponents(EndpointDetail).find((w) => w.props('endpoint').id === id)
      if (!detail) throw new Error(`EndpointDetail for ${id} not mounted`)
      return detail.findAll('pre.code-body').map((w) => w.text()).find((t) => t.startsWith('curl -X')) ?? ''
    }
    expect(curlOf(ID_A)).toContain('https://only-a.example.com/only-a-path')
    expect(curlOf(ID_B)).not.toContain('only-a.example.com')
    expect(curlOf(ID_B)).not.toContain('/only-a-path')
    wrapper.unmount()
  })

  it('新打开的接口默认真实请求；手动开启模拟后切换标签页再切回仍保持；另一接口互不影响', async () => {
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    await wrapper.vm.$nextTick()
    // 两个接口的 TryItOut 均已挂载（v-show 保留实例，不随切换销毁）
    expect(wrapper.findAllComponents(TryItOut).map((w) => w.props('endpoint').id)).toEqual([ID_A, ID_B])
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(false)
    expect(mockSwitch(wrapper, ID_B).props('modelValue')).toBe(false)

    // 在 A 上手动开启模拟
    mockSwitch(wrapper, ID_A).vm.$emit('update:modelValue', true)
    await wrapper.vm.$nextTick()
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(true)

    // 切到 B：B 仍为真实请求；切回 A：A 仍为模拟
    doc.activateTab(ID_B)
    await wrapper.vm.$nextTick()
    expect(doc.activeEndpoint?.id).toBe(ID_B)
    expect(mockSwitch(wrapper, ID_B).props('modelValue')).toBe(false)
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(true)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(true)

    // 经主页再回来同样保持
    doc.activateTab(HOME_TAB_ID)
    await wrapper.vm.$nextTick()
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(true)
    wrapper.unmount()
  })

  it('左侧分组默认全部折叠、「文档管理」默认收起；打开接口后所属分组展开', async () => {
    const { wrapper, doc } = await mountLayout()
    expect(doc.expandedTags.size).toBe(0)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(0)
    const children = wrapper.find('.group-children')
    expect((children.element as HTMLElement).style.display).toBe('none')

    doc.openEndpoint(ID_A)
    await wrapper.vm.$nextTick()
    const group = doc.groups.find((g) => g.endpoints.some((e) => e.id === ID_A))
    expect(group, 'ID_A 所属分组').toBeTruthy()
    expect(doc.expandedTags.has(group!.id)).toBe(true)
    expect(doc.expandedTags.size).toBe(1)
    // 文档管理不受接口分组展开影响，仍保持收起
    expect((wrapper.find('.group-children').element as HTMLElement).style.display).toBe('none')
    wrapper.unmount()
  })

  it('切换语言不刷新页面、不丢失标签页与调试状态，界面文案随之更新', async () => {
    const { wrapper, doc } = await mountLayout()
    const reloadSpy = vi.spyOn(location, 'reload').mockImplementation(() => undefined as never)
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    // 在 A 上填入调试状态：Base URL、请求路径、模拟开关
    const tryA = wrapper.findAllComponents(TryItOut).find((w) => w.props('endpoint').id === ID_A)
    if (!tryA) throw new Error('TryItOut not mounted')
    const detailA = wrapper.findAllComponents(EndpointDetail).find((w) => w.props('endpoint').id === ID_A)!
    const tryUidBefore = tryA.vm.$.uid
    const detailUidBefore = detailA.vm.$.uid
    await tryA.find('.try-base input').setValue('https://only-a.example.com')
    await tryA.find('.try-path input').setValue('/only-a-path')
    mockSwitch(wrapper, ID_A).vm.$emit('update:modelValue', true)
    await wrapper.vm.$nextTick()
    // 主页文案与 html lang（中文）
    expect(wrapper.find('.home-tab .tab-title').text()).toBe('主页')
    expect(document.documentElement.lang).toBe('zh-CN')

    // 通过顶部的语言切换入口选择 English
    const switcher = wrapper.findComponent(LanguageSwitcher)
    expect(switcher.exists()).toBe(true)
    expect(switcher.find('.locale-name').text()).toBe('简体中文')
    setLocale('en-US')
    await wrapper.vm.$nextTick()

    // 无页面刷新
    expect(reloadSpy).not.toHaveBeenCalled()
    // 已打开标签、当前标签与分组展开态保持
    expect(doc.openTabs.map((t) => t.id)).toEqual([ID_A, ID_B])
    expect(doc.activeTabId).toBe(ID_A)
    expect(doc.expandedTags.size).toBeGreaterThan(0)
    // 组件实例未被重建：调试状态完整保留
    expect(wrapper.findAllComponents(TryItOut).map((w) => w.props('endpoint').id)).toEqual([ID_A, ID_B])
    const tryAgain = wrapper.findAllComponents(TryItOut).find((w) => w.props('endpoint').id === ID_A)!
    expect(tryAgain.vm.$.uid).toBe(tryUidBefore) // 同一组件实例（未重新挂载）
    expect(wrapper.findAllComponents(EndpointDetail).find((w) => w.props('endpoint').id === ID_A)!.vm.$.uid).toBe(detailUidBefore)
    expect((tryAgain.find('.try-base input').element as HTMLInputElement).value).toBe('https://only-a.example.com')
    expect((tryAgain.find('.try-path input').element as HTMLInputElement).value).toBe('/only-a-path')
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(true)
    // 已迁移的布局文案切换为英文，html lang 同步
    expect(wrapper.find('.home-tab .tab-title').text()).toBe('Home')
    expect(wrapper.find('.tree-title').text()).toBe('Endpoint Groups')
    expect((wrapper.find('.doc-search input').element as HTMLInputElement).placeholder).toBe(
      'Search endpoints (path / name / method)'
    )
    expect(document.documentElement.lang).toBe('en-US')
    // 语言切换入口显示语言自身名称
    expect(switcher.find('.locale-name').text()).toBe('English')

    // 切回中文：状态依旧保留
    setLocale('zh-CN')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.home-tab .tab-title').text()).toBe('主页')
    expect(mockSwitch(wrapper, ID_A).props('modelValue')).toBe(true)
    reloadSpy.mockRestore()
    wrapper.unmount()
  })

  it('多接口的响应、查看模式与折叠状态互相独立；关闭标签后重新打开不残留', async () => {
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    const tryOf = (id: string) => {
      const w = wrapper.findAllComponents(TryItOut).find((x) => x.props('endpoint').id === id)
      if (!w) throw new Error(`TryItOut for ${id} not mounted`)
      return w
    }
    const send = async (id: string) => {
      await tryOf(id).find('.try-bar .el-button--primary').trigger('click')
      await flushPromises()
    }

    // A：发送 → 默认 Pretty 两层展开（5 行），手动展开 depth=2 的容器（7 行），再切换 Raw
    await send(ID_A)
    expect(tryOf(ID_A).findAll('.jv-row')).toHaveLength(5)
    await tryOf(ID_A).find('.jv-collapsed .jv-toggle').trigger('click')
    expect(tryOf(ID_A).findAll('.jv-row')).toHaveLength(7)
    tryOf(ID_A).findComponent(ResponseBody).vm.$emit('update:modePreference', 'raw')
    await wrapper.vm.$nextTick()
    expect(tryOf(ID_A).find('.rb-raw').exists()).toBe(true)

    // B 尚未发送：没有响应；发送后是独立的默认 Pretty 两层展开
    expect(tryOf(ID_B).find('.rb').exists()).toBe(false)
    doc.activateTab(ID_B)
    await wrapper.vm.$nextTick()
    await send(ID_B)
    expect(tryOf(ID_B).find('.jv').exists()).toBe(true)
    expect(tryOf(ID_B).find('.rb-raw').exists()).toBe(false)
    expect(tryOf(ID_B).findAll('.jv-row')).toHaveLength(5)

    // 切回 A：浏览器原有响应、Raw 模式与展开状态都保留
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(tryOf(ID_A).find('.rb-raw').exists()).toBe(true)
    tryOf(ID_A).findComponent(ResponseBody).vm.$emit('update:modePreference', 'pretty')
    await wrapper.vm.$nextTick()
    expect(tryOf(ID_A).findAll('.jv-row')).toHaveLength(7)

    // 关闭 A 标签：查看状态随组件销毁；重新打开 A 后新实例没有旧响应与旧模式偏好
    doc.closeTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(wrapper.findAllComponents(TryItOut).some((w) => w.props('endpoint').id === ID_A)).toBe(false)
    doc.openEndpoint(ID_A)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(tryOf(ID_A).find('.rb').exists()).toBe(false)
    await send(ID_A)
    expect(tryOf(ID_A).find('.jv').exists()).toBe(true)
    expect(tryOf(ID_A).find('.rb-raw').exists()).toBe(false)
    expect(tryOf(ID_A).findAll('.jv-row')).toHaveLength(5)
    wrapper.unmount()
  })

  it('多接口的分页窗口互相独立；切换语言 / 主题保留；重新发送重置首页；关闭标签后释放', async () => {
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    const tryOf = (id: string) => {
      const w = wrapper.findAllComponents(TryItOut).find((x) => x.props('endpoint').id === id)
      if (!w) throw new Error(`TryItOut for ${id} not mounted`)
      return w
    }
    const sendWith = async (id: string, count: number) => {
      const raw = `[${Array.from({ length: count }, (_, i) => i).join(',')}]`
      vi.mocked(sendRequest).mockResolvedValueOnce({
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        rawText: raw,
        durationMs: 1,
        mock: false
      })
      await tryOf(id).find('.try-bar .el-button--primary').trigger('click')
      await flushPromises()
    }
    const pagerText = (id: string) => tryOf(id).find('.rb-pager').text()
    const pagerButton = (id: string, text: string) => {
      const b = tryOf(id).findAll('.rb-pager-row .el-button').find((x) => x.text() === text)
      if (!b) throw new Error(`pager button not found: ${text}`)
      return b
    }

    // A：40 个数字 → 42 逻辑行 / 每页 18 行 / 3 页；翻到第 2 页
    await sendWith(ID_A, 40)
    expect(pagerText(ID_A)).toContain('第 1 / 3 页')
    await pagerButton(ID_A, '下一页').trigger('click')
    expect(pagerText(ID_A)).toContain('第 2 / 3 页')
    expect(pagerText(ID_A)).toContain('显示第 19–36 行')
    // B：独立响应与页码（60 个数字 → 62 行 / 4 页），保持首页
    doc.activateTab(ID_B)
    await wrapper.vm.$nextTick()
    await sendWith(ID_B, 60)
    expect(pagerText(ID_B)).toContain('第 1 / 4 页')
    expect(pagerText(ID_B)).toContain('共 62 行逻辑行')
    // 切回 A：页码保留；B 的页码不受影响
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(pagerText(ID_A)).toContain('第 2 / 3 页')
    expect(pagerText(ID_B)).toContain('第 1 / 4 页')

    // 语言 / 主题切换不重置分页位置
    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(pagerText(ID_A)).toContain('Page 2 of 3')
    expect(pagerText(ID_A)).toContain('Rows 19–36 of 42 logical rows')
    document.documentElement.setAttribute('data-theme', 'dark')
    await wrapper.vm.$nextTick()
    expect(pagerText(ID_A)).toContain('Page 2 of 3')
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.classList.remove('dark')
    useLocale('zh-CN')
    await wrapper.vm.$nextTick()
    expect(pagerText(ID_A)).toContain('第 2 / 3 页')

    // 同接口重新发送：新响应重置到首页（用户模式偏好仍由父组件保留）
    await sendWith(ID_A, 40)
    expect(pagerText(ID_A)).toContain('第 1 / 3 页')
    expect(pagerText(ID_A)).toContain('显示第 1–18 行')

    // 关闭 A 标签并重新打开：旧响应与分页状态不残留；新实例重新发送从首页开始
    doc.closeTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(wrapper.findAllComponents(TryItOut).some((w) => w.props('endpoint').id === ID_A)).toBe(false)
    doc.openEndpoint(ID_A)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    expect(tryOf(ID_A).find('.rb').exists()).toBe(false)
    await sendWith(ID_A, 40)
    expect(pagerText(ID_A)).toContain('第 1 / 3 页')
    wrapper.unmount()
  })

  it('主内容独立滚动：返回顶部按钮随当前容器位置更新，切换接口 Tab 恢复各自滚动位置', async () => {
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    const content = wrapper.find('.doc-content').element as HTMLElement
    const scrollTo = vi.fn((options: { top?: number }) => {
      content.scrollTop = options.top ?? 0
      content.dispatchEvent(new Event('scroll'))
    })
    content.scrollTo = scrollTo as unknown as typeof content.scrollTo
    // 初始在顶部：短 / 未滚动到阈值不显示
    expect(wrapper.find('.backtop-btn').exists()).toBe(false)
    content.scrollTop = 399
    content.dispatchEvent(new Event('scroll'))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.backtop-btn').exists()).toBe(false)
    content.scrollTop = 500
    content.dispatchEvent(new Event('scroll'))
    await wrapper.vm.$nextTick()
    const btn = wrapper.find('.backtop-btn')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('aria-label')).toBe('返回顶部')
    // 点击只滚动当前 .doc-content 到顶部，随后自动隐藏
    await btn.trigger('click')
    await wrapper.vm.$nextTick()
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    expect(content.scrollTop).toBe(0)
    expect(wrapper.find('.backtop-btn').exists()).toBe(false)
    // A 滚动到 650 后切到 B（顶部）：恢复 B 的 0 并根据当前位置隐藏按钮
    content.scrollTop = 650
    content.dispatchEvent(new Event('scroll'))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.backtop-btn').exists()).toBe(true)
    doc.activateTab(ID_B)
    await flushPromises()
    await wrapper.vm.$nextTick()
    expect(content.scrollTop).toBe(0)
    expect(wrapper.find('.backtop-btn').exists()).toBe(false)
    // B 滚动到 460；切回 A 恢复 650，按钮按恢复后的位置显示
    content.scrollTop = 460
    content.dispatchEvent(new Event('scroll'))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.backtop-btn').exists()).toBe(true)
    doc.activateTab(ID_A)
    await flushPromises()
    await wrapper.vm.$nextTick()
    expect(content.scrollTop).toBe(650)
    expect(wrapper.find('.backtop-btn').exists()).toBe(true)
    // 语言切换不触发滚动，文案随语言更新
    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(content.scrollTop).toBe(650)
    expect(wrapper.find('.backtop-btn').attributes('aria-label')).toBe('Back to top')
    useLocale('zh-CN')
    await wrapper.vm.$nextTick()
    wrapper.unmount()
  })

  it('JSON 编辑器随接口标签独立保真：切换标签 / 语言 / 主题不丢内容，关闭标签销毁实例', async () => {
    const ID_C = 'POST /schema-tests/nesting/employee'
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_B)
    doc.openEndpoint(ID_C)
    doc.activateTab(ID_B)
    await wrapper.vm.$nextTick()
    const tryOf = (id: string) => {
      const t = wrapper.findAllComponents(TryItOut).find((w) => w.props('endpoint').id === id)
      if (!t) throw new Error(`TryItOut not mounted: ${id}`)
      return t
    }
    const viewOf = (id: string) => {
      const editor = tryOf(id).findComponent(JsonBodyEditor)
      const view = (editor.vm as unknown as { getView: () => import('@codemirror/view').EditorView | null }).getView()
      if (!view) throw new Error(`editor view missing: ${id}`)
      return view
    }
    const rawB = '{"z":9007199254740993,"z":1E+2,"neg":-0}'
    const rawC = '{"nested": '
    viewOf(ID_B).dispatch({ changes: { from: 0, to: viewOf(ID_B).state.doc.length, insert: rawB } })
    viewOf(ID_C).dispatch({ changes: { from: 0, to: viewOf(ID_C).state.doc.length, insert: rawC } })
    await wrapper.vm.$nextTick()
    const bView = viewOf(ID_B)
    const cView = viewOf(ID_C)
    expect(bView.state.doc.toString()).toBe(rawB)
    expect(cView.state.doc.toString()).toBe(rawC)

    // Expand C's Schema panel while C is active, then switch to hidden B.
    doc.activateTab(ID_C)
    await wrapper.vm.$nextTick()
    await tryOf(ID_C).find('.try-schema-toggle').trigger('click')
    expect(tryOf(ID_C).find('.rsp').exists()).toBe(true)
    doc.activateTab(ID_B)
    await wrapper.vm.$nextTick()
    expect(viewOf(ID_B)).toBe(bView)
    expect(bView.state.doc.toString()).toBe(rawB)
    expect(cView.state.doc.toString()).toBe(rawC)

    // Language and theme changes preserve both raw documents, undo history and the panel state.
    const bUndo = bView.state.doc.toString()
    setLocale('en-US')
    await wrapper.vm.$nextTick()
    expect(bView.state.doc.toString()).toBe(bUndo)
    expect(cView.state.doc.toString()).toBe(rawC)
    expect(tryOf(ID_C).find('.rsp').text()).toContain('Request body Schema')
    document.documentElement.classList.add('dark')
    await wrapper.vm.$nextTick()
    expect(bView.state.doc.toString()).toBe(rawB)
    expect(cView.state.doc.toString()).toBe(rawC)
    expect(tryOf(ID_C).find('.try-schema-toggle').attributes('aria-expanded')).toBe('true')
    document.documentElement.classList.remove('dark')

    // Returning to C restores its editor + panel instance without resetting content.
    doc.activateTab(ID_C)
    await wrapper.vm.$nextTick()
    expect(viewOf(ID_C)).toBe(cView)
    expect(cView.state.doc.toString()).toBe(rawC)
    expect(tryOf(ID_C).find('.rsp').text()).toContain('联系方式（第二层）')

    // Closing the tab destroys that editor instance and disconnects its observers.
    const destroySpy = vi.spyOn(cView, 'destroy')
    doc.closeTab(ID_C)
    await wrapper.vm.$nextTick()
    expect(destroySpy).toHaveBeenCalledTimes(1)
    expect(wrapper.findAllComponents(TryItOut).some((w) => w.props('endpoint').id === ID_C)).toBe(false)
    // Reopening creates a fresh instance rather than reviving stale hidden state.
    doc.openEndpoint(ID_C)
    doc.activateTab(ID_C)
    await wrapper.vm.$nextTick()
    expect(viewOf(ID_C)).not.toBe(cView)
    expect(viewOf(ID_C).state.doc.toString()).not.toBe(rawC)

    document.documentElement.classList.remove('dark')
    useLocale('zh-CN')
    await wrapper.vm.$nextTick()
    wrapper.unmount()
  })

  it('links every rendered tab to its tabpanel with matching ids and accessible roles', async () => {
    const { wrapper, doc } = await mountLayout()
    doc.openEndpoint(ID_A)
    doc.openEndpoint(ID_B)
    doc.activateTab(ID_A)
    await wrapper.vm.$nextTick()
    const tabs = wrapper.findAll('.doc-tabs [role="tab"]')
    expect(tabs).toHaveLength(3)
    for (const tab of tabs) {
      const id = tab.attributes('id')
      const controls = tab.attributes('aria-controls')
      expect(id).toBeTruthy()
      expect(controls).toBeTruthy()
      const panel = wrapper.find(`[id="${controls}"]`)
      expect(panel.exists()).toBe(true)
      expect(panel.attributes('role')).toBe('tabpanel')
      expect(panel.attributes('aria-labelledby')).toBe(id)
      expect(panel.attributes('tabindex')).toBe('0')
    }
    const activeTab = wrapper.find('.doc-tabs [role="tab"][aria-selected="true"]')
    expect(activeTab.attributes('data-tab-id')).toBe(ID_A)
    const appPanels = wrapper
      .findAll('[role="tabpanel"][aria-labelledby]')
      .filter((p) => p.attributes('aria-labelledby')?.startsWith('yaodoc-tab-'))
    expect(appPanels).toHaveLength(3) // Home + two endpoint panels (hidden ones use v-show)
    const visiblePanels = appPanels.filter((p) => (p.element as HTMLElement).style.display !== 'none')
    expect(visiblePanels).toHaveLength(1)
    expect(visiblePanels[0].attributes('aria-labelledby')).toBe(activeTab.attributes('id'))
    // Home is not closable and is the only tab in the sequence after all endpoints close.
    doc.closeTab(ID_A)
    doc.closeTab(ID_B)
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.doc-tabs [role="tab"]')).toHaveLength(1)
    expect(wrapper.find('.doc-tabs [role="tab"]').attributes('tabindex')).toBe('0')
    expect(wrapper.findAll('.doc-tabs .tab-close')).toHaveLength(0)
    wrapper.unmount()
  })
})
