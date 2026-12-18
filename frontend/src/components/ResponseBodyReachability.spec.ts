// @vitest-environment happy-dom
/**
 * P1 实际页面可达性（使用生产 VIEWER_LIMITS = 1000 行，不 mock 预算）：
 * 5,000 个数字的扁平数组、5,000 个属性的扁平对象、5,000 个对象的数组，
 * 通过真实分页按钮到达末页并在渲染出的树 DOM 中找到末尾节点 / 子字段。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ResponseBody from './ResponseBody.vue'
import { appPlugins, useLocale } from '@/test/helpers'
import type { TryResponse } from '@/api/request'
import { VIEWER_LIMITS } from '@/utils/json-tree'

function responseOf(rawText: string): TryResponse {
  return {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
    rawText,
    durationMs: 1,
    mock: false
  }
}

function mountBody(rawText: string) {
  return mount(ResponseBody, { props: { response: responseOf(rawText), modePreference: null }, global: appPlugins() })
}

function pagerButton(wrapper: ReturnType<typeof mountBody>, text: string) {
  const btn = wrapper.findAll('.rb-pager-row .el-button').find((b) => b.text() === text)
  if (!btn) throw new Error(`pager button not found: ${text}`)
  return btn
}

describe('ResponseBody · 5,000 节点级别的真实页面可达性', () => {
  beforeEach(() => {
    localStorage.clear()
    useLocale('zh-CN')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useLocale('zh-CN')
  })

  it('5,000 个数字的扁平数组：在末页 DOM 中能访问最后一个值 4999', async () => {
    const raw = `[${Array.from({ length: 5000 }, (_, i) => i).join(',')}]`
    const w = mountBody(raw)
    expect(w.find('.rb-pager').exists()).toBe(true)
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    expect(w.find('.rb-pager').text()).toContain('共 5,002 行逻辑行')
    expect(w.find('.rb-pager').text()).toContain('第 1 / 6 页')
    await pagerButton(w, '末页').trigger('click')
    expect(w.find('.rb-pager').text()).toContain('第 6 / 6 页')
    expect(w.find('.rb-pager').text()).toContain('显示第 4,991–5,002 行')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    // 最后一个基本值在树内实际渲染，且之后是数组的闭合括号
    const values = w.findAll('.jv-value').map((v) => v.text())
    expect(values).toContain('4999')
    expect(values).toContain('4990')
    const rows = w.findAll('.jv-row')
    expect(rows[rows.length - 1].text()).toBe(']')
    // 之前页中的行不再同时存在，window 仍受控
    expect(values).not.toContain('0')
    expect(w.find('.jv-gap-above').text()).toContain('上方还有 4,990 行未显示')
    w.unmount()
  })

  it('5,000 个属性的扁平对象：在末页 DOM 中能访问最后一个属性 k4999', async () => {
    const raw = `{${Array.from({ length: 5000 }, (_, i) => `"k${i}":${i}`).join(',')}}`
    const w = mountBody(raw)
    expect(w.find('.rb-pager').text()).toContain('共 5,002 行逻辑行')
    await pagerButton(w, '末页').trigger('click')
    expect(w.find('.rb-pager').text()).toContain('第 6 / 6 页')
    const keys = w.findAll('.jv-key').map((k) => k.text())
    expect(keys).toContain('"k4999":')
    expect(keys).toContain('"k4990":')
    expect(keys).not.toContain('"k0":')
    const rows = w.findAll('.jv-row')
    expect(rows[rows.length - 1].text()).toBe('}')
    const values = w.findAll('.jv-value').map((v) => v.text())
    expect(values[values.length - 1]).toBe('4999')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    w.unmount()
  })

  it('5,000 个对象的数组：在末页 DOM 中能访问末尾对象及其子字段', async () => {
    const raw = `[${Array.from({ length: 5000 }, (_, i) => `{"id":${i},"name":"item-${i}","tail":${i}}`).join(',')}]`
    const w = mountBody(raw)
    expect(w.find('.rb-pager').text()).toContain('共 25,002 行逻辑行')
    expect(w.find('.rb-pager').text()).toContain('第 1 / 26 页')
    await pagerButton(w, '末页').trigger('click')
    expect(w.find('.rb-pager').text()).toContain('第 26 / 26 页')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    // 末尾对象完整展开（open、三个子字段、close 都在当前窗口），最后一个 tail 值为 4999
    const rowsText = w.find('.jv').text()
    expect(rowsText).toContain('"item-4999"')
    const leafValues = w.findAll('.jv-value').map((v) => v.text())
    expect(leafValues).toContain('"item-4999"')
    expect(leafValues[leafValues.length - 1]).toBe('4999')
    // 末尾对象（open 行）及其 key 均在 DOM 中
    expect(w.findAll('.tok-key').map((k) => k.text())).toContain('"tail"')
    const lastRows = w.findAll('.jv-row')
    expect(lastRows[lastRows.length - 2].text()).toContain('}')
    expect(lastRows[lastRows.length - 1].text()).toBe(']')
    // 没有把前面的对象留在 DOM 中
    expect(leafValues).not.toContain('item-0')
    w.unmount()
  })
})
