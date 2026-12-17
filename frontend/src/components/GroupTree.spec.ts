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
import { AUTO_GROUP_ID, UNGROUPED, normalizeSpec, tagGroupId } from '@/utils/openapi-normalize'
import { setLocale } from '@/i18n'
import { appPlugins, useLocale } from '@/test/helpers'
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
    doc.toggleGroup(tagGroupId('G1'))
    // el-tree 节点在 watcher 内再 nextTick 同步 expanded，需等待微任务全部刷完
    await flushPromises()
    const expanded = wrapper.findAll('.ep-tree .el-tree-node.is-expanded')
    expect(expanded).toHaveLength(1)
    expect(expanded[0].text()).toContain('G1')

    // 点击分组节点的展开箭头 → el-tree 收起并抛出 node-collapse → store 同步移除
    const g1Node = wrapper.findAll('.ep-tree > .el-tree-node')[0]
    await g1Node.find('.el-tree-node__expand-icon').trigger('click')
    await flushPromises()
    expect(doc.expandedTags.has(tagGroupId('G1'))).toBe(false)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(0)
    wrapper.unmount()
  })

  it('点击接口节点打开对应标签页', async () => {
    const { wrapper, doc } = mountTree()
    doc.toggleGroup(tagGroupId('G2'))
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

  it('自动生成的未分组：显示名随语言翻译，分组标识不变；切换语言后展开态保持', async () => {
    const ungroupedSpec = {
      openapi: '3.1.0',
      info: { title: 'T' },
      paths: { '/c': { get: { summary: 'C' } } } // 未声明 tags → 自动分组
    } as unknown as OpenAPISpec
    const { wrapper, doc } = mountTree(ungroupedSpec)
    expect(doc.groups.map((g) => [g.id, g.name])).toEqual([[AUTO_GROUP_ID, UNGROUPED]])
    expect(wrapper.find('.group-label').text()).toBe('(未分组)')
    expect(wrapper.find('.tree-title').text()).toBe('接口分组')

    doc.toggleGroup(AUTO_GROUP_ID)
    await flushPromises()
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(1)

    setLocale('en-US')
    await flushPromises()
    // 显示文案切换为英文；分组标识与展开态保持
    expect(wrapper.find('.group-label').text()).toBe('(Ungrouped)')
    expect(wrapper.find('.tree-title').text()).toBe('Endpoint Groups')
    expect(wrapper.find('.group-name').text()).toBe('Doc Management')
    expect(wrapper.find('.mgmt-label').text()).toBe('Global Parameters')
    expect(doc.expandedTags.has(AUTO_GROUP_ID)).toBe(true)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(1)

    // 英文界面下点击箭头收起：仍按稳定分组标识同步回 store
    await wrapper.find('.el-tree-node__expand-icon').trigger('click')
    await flushPromises()
    expect(doc.expandedTags.has(AUTO_GROUP_ID)).toBe(false)
    wrapper.unmount()
  })

  it('显式声明的同名业务分组 (未分组) 不被翻译、不与自动分组合并；两者展开态独立且切换语言后保持', async () => {
    const spec = {
      openapi: '3.1.0',
      info: { title: 'T' },
      tags: [{ name: UNGROUPED, description: '业务方声明' }],
      paths: {
        '/explicit': { get: { tags: [UNGROUPED], summary: '显式' } },
        '/auto': { get: { summary: '自动' } }
      }
    } as unknown as OpenAPISpec
    const { wrapper, doc } = mountTree(spec)
    expect(doc.groups.map((g) => g.id)).toEqual([tagGroupId(UNGROUPED), AUTO_GROUP_ID])
    const labels = () => wrapper.findAll('.group-label').map((l) => l.text())
    const nodeKeys = () => wrapper.findAll('.ep-tree .el-tree-node').map((n) => n.attributes('data-key'))
    expect(labels()).toEqual(['(未分组)', '(未分组)'])
    expect(new Set(nodeKeys()).size).toBe(nodeKeys().length) // 节点 key 互不碰撞
    // 两个分组各自独立展开
    doc.toggleGroup(tagGroupId(UNGROUPED))
    doc.toggleGroup(AUTO_GROUP_ID)
    await flushPromises()
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(2)

    setLocale('en-US')
    await flushPromises()
    // 仅自动分组翻译；业务分组名原样
    expect(labels()).toEqual(['(未分组)', '(Ungrouped)'])
    expect(doc.expandedTags.has(tagGroupId(UNGROUPED))).toBe(true)
    expect(doc.expandedTags.has(AUTO_GROUP_ID)).toBe(true)
    expect(wrapper.findAll('.ep-tree .el-tree-node.is-expanded')).toHaveLength(2)
    // 点击自动分组的箭头收起：只影响自动分组
    const autoNode = wrapper.findAll('.ep-tree .el-tree-node').find((n) => n.attributes('data-key') === AUTO_GROUP_ID)!
    await autoNode.find('.el-tree-node__expand-icon').trigger('click')
    await flushPromises()
    expect(doc.expandedTags.has(AUTO_GROUP_ID)).toBe(false)
    expect(doc.expandedTags.has(tagGroupId(UNGROUPED))).toBe(true)
    useLocale('zh-CN')
    wrapper.unmount()
  })
})
