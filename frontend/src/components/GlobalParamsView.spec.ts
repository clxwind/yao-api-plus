// @vitest-environment happy-dom
/**
 * GlobalParamsView：工具自身文案（标题、说明、表头、对话框）随语言切换；参数名 / 参数值原样显示。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import GlobalParamsView from './GlobalParamsView.vue'
import { useGlobalParamsStore } from '@/store/globalParams'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'

async function mountView() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const gp = useGlobalParamsStore()
  gp.add({ name: 'X-Tenant-Id', value: '1001', type: 'header' })
  const wrapper = mount(GlobalParamsView, { attachTo: document.body, global: appPlugins(pinia) })
  await flushPromises()
  return { wrapper, gp }
}

const headerCells = (w: Awaited<ReturnType<typeof mountView>>['wrapper']) =>
  w.findAll('.el-table__header th .cell').map((c) => c.text().trim())
const dialogTitle = () => document.body.querySelector('.el-dialog__title')?.textContent?.trim() ?? ''
const dialogLabels = () => Array.from(document.body.querySelectorAll('.el-dialog .el-form-item__label')).map((l) => l.textContent?.trim())
const dialogButtons = () => Array.from(document.body.querySelectorAll('.el-dialog__footer .el-button')).map((b) => b.textContent?.trim())

describe('GlobalParamsView · 界面语言', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    useLocale('zh-CN')
  })

  it('标题、说明、表头、操作按钮与对话框随语言切换；参数名 / 参数值原样', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.page-title').text()).toBe('全局参数设置')
    expect(wrapper.find('.el-alert__title').text()).toBe('全局参数说明')
    expect(wrapper.find('.el-alert__description').text()).toContain('localStorage')
    expect(headerCells(wrapper)).toEqual(['参数名称', '参数值', '参数类型', '操作'])
    expect(wrapper.find('.gp-card-head .el-button').text()).toBe('添加参数')
    expect(wrapper.findAll('.gp-actions .el-button').map((b) => b.text())).toEqual(['编辑', '删除'])
    expect(wrapper.find('.el-table__body td:first-child .cell').text()).toBe('X-Tenant-Id')

    // 新增对话框（中文）
    await wrapper.find('.gp-card-head .el-button').trigger('click')
    await flushPromises()
    expect(dialogTitle()).toBe('新增参数')
    expect(dialogLabels()).toEqual(['参数名称', '参数值', '参数类型'])
    expect(dialogButtons()).toEqual(['取消', '确定'])

    // 切换到英文：对话框与页面文案随之更新，业务数据不变
    setLocale('en-US')
    await nextTick()
    await flushPromises()
    expect(wrapper.find('.page-title').text()).toBe('Global Parameters')
    expect(wrapper.find('.el-alert__title').text()).toBe('About global parameters')
    expect(headerCells(wrapper)).toEqual(['Name', 'Value', 'Type', 'Actions'])
    expect(wrapper.find('.gp-card-head .el-button').text()).toBe('Add parameter')
    expect(wrapper.findAll('.gp-actions .el-button').map((b) => b.text())).toEqual(['Edit', 'Delete'])
    expect(wrapper.find('.el-table__body td:first-child .cell').text()).toBe('X-Tenant-Id')
    expect(dialogTitle()).toBe('New parameter')
    expect(dialogLabels()).toEqual(['Name', 'Value', 'Type'])
    expect(dialogButtons()).toEqual(['Cancel', 'OK'])

    // 编辑对话框标题按语言渲染
    setLocale('zh-CN')
    await nextTick()
    expect(dialogTitle()).toBe('新增参数')
    wrapper.unmount()
  })

  it('空列表提示随语言切换', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(GlobalParamsView, { global: appPlugins(pinia) })
    await flushPromises()
    expect(wrapper.find('.el-empty__description').text()).toBe('暂无全局参数')
    setLocale('en-US')
    await nextTick()
    expect(wrapper.find('.el-empty__description').text()).toBe('No global parameters')
    useLocale('zh-CN')
    wrapper.unmount()
  })
})
