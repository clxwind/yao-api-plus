// @vitest-environment happy-dom
/**
 * GroupTree：分组与「文档管理」默认收起；点击标题 / 箭头可展开；
 * store 展开态变化驱动 el-tree 展开对应分组。
 */
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import GroupTree from './GroupTree.vue'
import { useDocStore } from '@/store/doc'
import { normalizeSpec } from '@/utils/openapi-normalize'
import type { OpenAPISpec } from '@/types/openapi'

const spec = {
  openapi: '3.1.0',
  info: { title: 'T' },
  paths: {
    '/a': { get: { tags: ['G1'], summary: 'A' } },
    '/b': { post: { tags: ['G2'], summary: 'B' } }
  }
} as unknown as OpenAPISpec

function mountTree() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = spec
  doc.groups = normalizeSpec(spec, {})
  doc.config = { custom_docs: [{ name: '更新日志', markdown: '' }] }
  const wrapper = mount(GroupTree, { attachTo: document.body, global: { plugins: [ElementPlus, pinia] } })
  return { wrapper, doc }
}

const displayOf = (wrapper: ReturnType<typeof mountTree>['wrapper']) =>
  (wrapper.find('.group-children').element as HTMLElement).style.display

describe('GroupTree · 默认折叠', () => {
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
})
