// @vitest-environment happy-dom
/**
 * DocLayout：顶部标签页以 v-show 保留 EndpointDetail / TryItOut 实例，
 * 切换标签页不重置各接口独立的调试状态（模拟开关等）；左侧分组树默认折叠。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import DocLayout from './DocLayout.vue'
import EndpointDetail from './EndpointDetail.vue'
import TryItOut from './TryItOut.vue'
import { useDocStore, HOME_TAB_ID } from '@/store/doc'
import { normalizeSpec } from '@/utils/openapi-normalize'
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
  const wrapper = mount(DocLayout, { attachTo: document.body, global: { plugins: [ElementPlus, pinia] } })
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
    expect(doc.expandedTags.has(group!.name)).toBe(true)
    expect(doc.expandedTags.size).toBe(1)
    // 文档管理不受接口分组展开影响，仍保持收起
    expect((wrapper.find('.group-children').element as HTMLElement).style.display).toBe('none')
    wrapper.unmount()
  })
})
