// @vitest-environment happy-dom
/**
 * DocLayout：顶部标签页以 v-show 保留 EndpointDetail / TryItOut 实例，
 * 切换标签页不重置各接口独立的调试状态（模拟开关等）；左侧分组树默认折叠。
 * 语言切换（i18n）同样不得刷新页面或丢失任何组件状态。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import DocLayout from './DocLayout.vue'
import EndpointDetail from './EndpointDetail.vue'
import TryItOut from './TryItOut.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import { useDocStore, HOME_TAB_ID } from '@/store/doc'
import { normalizeSpec } from '@/utils/openapi-normalize'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'
import demoJson from '@/utils/__fixtures__/demo-openapi.json'

vi.mock('@/api/request', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/api/request')>()
  return {
    ...mod,
    sendRequest: vi
      .fn()
      .mockResolvedValue({ status: 200, statusText: 'OK', headers: {}, data: { ok: true }, durationMs: 1, mock: false })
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
})
