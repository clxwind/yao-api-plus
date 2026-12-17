// @vitest-environment happy-dom
/**
 * GroupTree：分组与「文档管理」默认收起；点击标题 / 箭头可展开；
 * store 展开态变化驱动 el-tree 展开对应分组。
 * 工具生成的「(未分组)」分组名在显示时按语言翻译，但状态标识保持不变。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import GroupTree from './GroupTree.vue'
import { useDocStore } from '@/store/doc'
import { normalizeSpec, UNGROUPED } from '@/utils/openapi-normalize'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'

const spec = {
  openapi: '3.1.0',
  info: { title: 'T' },
  paths: {
    '/a': { get: { tags: ['G1'], summary: 'A' } },
    '/b': { post: { tags: ['G2'], summary: 'B' } }
  }
} as unknown as OpenAPISpec

function mountTree(source: OpenAPISpec = spec) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = source
  doc.groups = normalizeSpec(source, {})
  doc.config = { custom_docs: [{ name: '更新日志', markdown: '' }] }
  const wrapper = mount(GroupTree, { attachTo: document.body, global: appPlugins(pinia) })
  return { wrapper, doc }
}

const displayOf = (wrapper: ReturnType<typeof mountTree>['wrapper']) =>
  (wrapper.find('.group-children').element as HTMLElement).style.display

describe('GroupTree · 默认折叠', () => {
  beforeEach(() => {
    useLocale('zh-CN')
  })

  it('接口分组默认收起；「文档管理」默认收起，点击标题展开 / 再点收起（箭头同步）', async () => {
    const { wrapper } = mountTree()
    expect(wrapper.findAll('.ep-tree > .el-tree-node')).toHaveLength(2)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(0)
    expect(displayOf(wrapper)).toBe('none')
    expect(wrapper.find('.group-head .caret').classes()).not.toContain('open')
    // 文档管理内的入口仍存在（仅隐藏），数量来自 config.custom_docs + 全局参数
    expect(wrapper.findAll('.mgmt-node')).toHaveLength(2)

    await wrapper.find('.group-head').trigger('click')
    expect(displayOf(wrapper)).not.toBe('none')
    expect(wrapper.find('.group-head .caret').classes()).toContain('open')
    await wrapper.find('.group-head').trigger('click')
    expect(displayOf(wrapper)).toBe('none')
    wrapper.unmount()
  })

  it('store 展开某分组后仅该分组在树中展开；收起由用户点击箭头触发并同步回 store', async () => {
    const { wrapper, doc } = mountTree()
    doc.toggleGroup('G1')
    // el-tree 节点在 watcher 内再 nextTick 同步 expanded，需等待微任务全部刷完
    await flushPromises()
    const expanded = wrapper.findAll('.ep-tree .el-tree-node.is-expanded')
    expect(expanded).toHaveLength(1)
    expect(expanded[0].text()).toContain('G1')

    // 点击分组节点的展开箭头 → el-tree 收起并抛出 node-collapse → store 同步移除
    const g1Node = wrapper.findAll('.ep-tree > .el-tree-node')[0]
    await g1Node.find('.el-tree-node__expand-icon').trigger('click')
    await flushPromises()
    expect(doc.expandedTags.has('G1')).toBe(false)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(0)
    wrapper.unmount()
  })

  it('点击接口节点打开对应标签页', async () => {
    const { wrapper, doc } = mountTree()
    doc.toggleGroup('G2')
    await flushPromises()
    const node = wrapper.findAll('.tree-node.is-endpoint').find((n) => n.text().includes('B'))
    expect(node, '接口节点').toBeTruthy()
    // 事件冒泡到 .el-tree-node__content 上的 el-tree 点击处理器 → 抛出 node-click
    await node!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(doc.openTabs.map((t) => t.id)).toEqual(['POST /b'])
    expect(doc.activeTabId).toBe('POST /b')
    wrapper.unmount()
  })

  it('「(未分组)」显示名随语言翻译，但分组名（状态标识）不变；切换语言后展开态保持', async () => {
    const ungroupedSpec = {
      openapi: '3.1.0',
      info: { title: 'T' },
      paths: { '/c': { get: { summary: 'C' } } } // 未声明 tags → 归入 (未分组)
    } as unknown as OpenAPISpec
    const { wrapper, doc } = mountTree(ungroupedSpec)
    expect(doc.groups.map((g) => g.name)).toEqual([UNGROUPED])
    expect(wrapper.find('.group-label').text()).toBe('(未分组)')
    expect(wrapper.find('.tree-title').text()).toBe('接口分组')

    doc.toggleGroup(UNGROUPED)
    await flushPromises()
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(1)

    setLocale('en-US')
    await flushPromises()
    // 显示文案切换为英文；分组名与展开态保持
    expect(wrapper.find('.group-label').text()).toBe('(Ungrouped)')
    expect(wrapper.find('.tree-title').text()).toBe('Endpoint Groups')
    expect(wrapper.find('.group-name').text()).toBe('Documentation')
    expect(wrapper.find('.mgmt-label').text()).toBe('Global Parameters')
    expect(doc.expandedTags.has(UNGROUPED)).toBe(true)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(1)

    // 英文界面下点击箭头收起：仍按稳定分组名同步回 store
    await wrapper.find('.el-tree-node__expand-icon').trigger('click')
    await flushPromises()
    expect(doc.expandedTags.has(UNGROUPED)).toBe(false)
    wrapper.unmount()
  })
})
