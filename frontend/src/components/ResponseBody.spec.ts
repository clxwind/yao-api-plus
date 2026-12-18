// @vitest-environment happy-dom
/**
 * ResponseBody 响应查看器组件测试：
 * - 默认 Pretty 两层展开、逐层折叠、全部展开 / 全部折叠、字段 / 元素数量；
 * - Raw 原文逐字一致（含首尾空白 / 转义 / 数字原样）、语法高亮、大文本降级与完整复制；
 * - 空响应、合法 null、非法 JSON、普通文本、Content-Type 不符、二进制提示；
 * - 重复键 / 特殊键分别展示、长字符串完整可读、HTML / 脚本仅以文本渲染；
 * - 同时渲染行数硬上限、more 标记、新响应重置折叠、语言与主题切换保留折叠。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import ResponseBody from './ResponseBody.vue'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'
import type { TryResponse } from '@/api/request'

// 用较小的查看器 / 解析阈值测试降级行为（组件与工具共享同一组常量语义）
vi.mock('@/utils/json-tree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/json-tree')>()
  return {
    ...actual,
    VIEWER_LIMITS: { maxRenderedRows: 20, rawHighlightChars: 140, rawHighlightTokens: 50, rawPreviewChars: 140 }
  }
})
vi.mock('@/utils/json-source', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/json-source')>()
  const limits = { maxTextLength: 400, maxNodes: 100, maxDepth: 5 }
  return {
    ...actual,
    JSON_LIMITS: limits,
    // 默认参数在真实模块内部绑定，这里显式传入同一组小限制以验证组件的超限降级
    parseJsonSource: (text: string, custom?: typeof limits) => actual.parseJsonSource(text, custom ?? limits)
  }
})

function responseOf(
  rawText: string,
  headers: Record<string, string> = { 'content-type': 'application/json' },
  overrides: Partial<TryResponse> = {}
): TryResponse {
  return { status: 200, statusText: 'OK', headers, rawText, durationMs: 1, mock: false, ...overrides }
}

function mountBody(response: TryResponse, modePreference: 'pretty' | 'raw' | null = null) {
  return mount(ResponseBody, {
    props: { response, modePreference },
    global: appPlugins()
  })
}

function buttonByText(wrapper: ReturnType<typeof mountBody>, text: string) {
  const btn = wrapper.findAll('.rb-actions .el-button').find((b) => b.text() === text)
  if (!btn) throw new Error(`button not found: ${text}`)
  return btn
}

describe('ResponseBody · Pretty 树视图', () => {
  let writeText: ReturnType<typeof vi.fn>
  beforeEach(() => {
    localStorage.clear()
    useLocale('zh-CN')
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.classList.remove('dark')
    useLocale('zh-CN')
  })

  it('默认 Pretty 两层展开：保留数字 / 字符串原始 token，折叠容器显示数量，null 与空数组正常展示', async () => {
    const raw =
      '{"name":"<b>Alice</b>","big":9007199254740993,"escaped":"\\u0041\\n","nested":{"list":[1,2],"empty":{}},"nil":null,"arr":[]}'
    const w = mountBody(responseOf(raw))
    expect(w.find('.jv').exists()).toBe(true)
    expect(w.find('.rb-raw').exists()).toBe(false)
    // 默认展开根与 depth=1 的嵌套对象；depth=2 的数组 / 空对象折叠
    expect(w.findAll('.jv-row')).toHaveLength(12)
    expect(w.findAll('.jv-collapsed')).toHaveLength(2)
    expect(w.find('.jv').text()).toContain('2 项')
    expect(w.find('.jv').text()).toContain('空对象')
    expect(w.find('.tok-num').text()).toBe('9007199254740993')
    expect(w.find('.tok-str').text()).toBe('"<b>Alice</b>"')
    // 字符串转义形式按原始 token 展示（而非解码后的换行）
    expect(w.text()).toContain('"\\u0041\\n"')
    expect(w.find('.tok-null').text()).toBe('null')
    // 空数组在 depth=1 默认展开，显示 open / close 两行
    expect(w.findAll('.jv-open').length).toBeGreaterThanOrEqual(2)
    // 仅文本节点渲染：不生成 HTML 元素
    expect(w.find('b').exists()).toBe(false)
    expect(w.find('.jv script').exists()).toBe(false)
    w.unmount()
  })

  it('逐层折叠、全部展开与全部折叠；长字符串完整可读、重复键分别展示并带标记', async () => {
    const long = 'x'.repeat(150)
    const raw = `{"dup":1,"dup":2,"a":{"b":{"c":[1,2,3]}},"long":"${long}"}`
    const w = mountBody(responseOf(raw))
    // 默认：根 + a 展开，b 折叠
    expect(w.findAll('.jv-row')).toHaveLength(8)
    expect(w.findAll('.jv-dup')).toHaveLength(1)
    expect(w.findAll('.tok-key').filter((k) => k.text() === '"dup"')).toHaveLength(2)
    expect(w.find('.jv-dup').text()).toBe('重复')
    // 长字符串完整渲染（没有省略 / 截断），完整值在 DOM 文本中可读
    expect(w.findAll('.jv-value').map((v) => v.text())).toContain(`"${long}"`)
    expect(w.text()).toContain(long)

    // 展开 b：多出 b 的 open / 子内容 / close
    await w.find('.jv-collapsed .jv-toggle').trigger('click')
    expect(w.findAll('.jv-row')).toHaveLength(10)
    expect(w.findAll('.jv-collapsed')).toHaveLength(1)
    // 再次点击折叠 b
    const bToggle = w.findAll('.jv-toggle').find((btn) => btn.element.getAttribute('aria-label') === '折叠节点')
    expect(bToggle).toBeTruthy()

    // 全部展开：所有容器展开
    await buttonByText(w, '全部展开').trigger('click')
    expect(w.findAll('.jv-collapsed')).toHaveLength(0)
    expect(w.findAll('.jv-row')).toHaveLength(14)
    // 全部折叠：只剩根的一行
    await buttonByText(w, '全部折叠').trigger('click')
    expect(w.findAll('.jv-row')).toHaveLength(1)
    expect(w.find('.jv-row').text()).toContain('4 个键')
    w.unmount()
  })

  it('逻辑行窗口分页：每页严格不超过预算，上一页 / 下一页与首尾页可达，边界有上下文提示', async () => {
    const items = Array.from({ length: 15 }, (_, i) => `{"id":${i},"v":[1,2]}`)
    const raw = `[${items.join(',')}]`
    const w = mountBody(responseOf(raw))
    // 62 个逻辑行，预算 20 → 每页 18 行内容，共 4 页；普通未超限响应不显示分页
    expect(w.find('.rb-pager').exists()).toBe(true)
    expect(w.findAll('.jv-row')).toHaveLength(19)
    expect(w.find('.jv-gap-above').exists()).toBe(false)
    expect(w.find('.jv-gap-below').text()).toContain('下方还有 44 行未显示')
    expect(w.find('.jv-gap-below').text()).toContain('不是完整 JSON 文档')
    const pagerText = () => w.find('.rb-pager').text()
    expect(pagerText()).toContain('显示第 1–18 行，共 62 行逻辑行')
    expect(pagerText()).toContain('第 1 / 4 页')
    expect(pagerText()).toContain('起始位置：$')
    const pagerButton = (text: string) => {
      const btn = w.findAll('.rb-pager-row .el-button').find((b) => b.text() === text)
      if (!btn) throw new Error(`pager button not found: ${text}`)
      return btn
    }
    expect(pagerButton('首页').attributes('disabled')).toBeDefined()
    expect(pagerButton('上一页').attributes('disabled')).toBeDefined()
    expect(pagerButton('下一页').attributes('disabled')).toBeUndefined()
    expect(pagerButton('末页').attributes('disabled')).toBeUndefined()

    // 下一页：页面显示逻辑行 19–36；首行位于嵌套容器内部，上下文路径给出祖先位置
    await pagerButton('下一页').trigger('click')
    expect(w.findAll('.jv-row')).toHaveLength(20)
    expect(pagerText()).toContain('显示第 19–36 行，共 62 行逻辑行')
    expect(pagerText()).toContain('第 2 / 4 页')
    expect(pagerText()).toContain('起始位置：$[4].id')
    expect(w.find('.jv-gap-above').text()).toContain('上方还有 18 行未显示')
    expect(w.find('.jv-gap-above').text()).toContain('不是完整 JSON 文档')
    expect(w.find('.jv-gap-below').text()).toContain('下方还有 26 行未显示')

    // 输入页码直接跳转：第 3 页显示逻辑行 37–54
    await w.find('.rb-page-input').setValue('3')
    await pagerButton('跳转').trigger('click')
    expect(pagerText()).toContain('第 3 / 4 页')
    expect(pagerText()).toContain('显示第 37–54 行，共 62 行逻辑行')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(20)
    expect((w.find('.rb-page-input').element as HTMLInputElement).value).toBe('3')

    // 末页：覆盖最后一行（根 close），不再有下方边界行；最后一页不可继续向后
    await pagerButton('末页').trigger('click')
    expect(w.findAll('.jv-row')).toHaveLength(9)
    expect(pagerText()).toContain('显示第 55–62 行，共 62 行逻辑行')
    expect(pagerText()).toContain('第 4 / 4 页')
    expect(w.find('.jv-gap-above').exists()).toBe(true)
    expect(w.find('.jv-gap-below').exists()).toBe(false)
    expect(pagerButton('下一页').attributes('disabled')).toBeDefined()
    expect(pagerButton('末页').attributes('disabled')).toBeDefined()
    expect(pagerButton('首页').attributes('disabled')).toBeUndefined()
    expect(pagerButton('上一页').attributes('disabled')).toBeUndefined()
    await pagerButton('首页').trigger('click')
    expect(pagerText()).toContain('第 1 / 4 页')
    // 逐页遍历所有页：行数都不超过 20 行预算，页码正确推进
    for (let page = 2; page <= 4; page++) {
      await pagerButton('下一页').trigger('click')
      expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(20)
      expect(pagerText()).toContain(`第 ${page} / 4 页`)
    }
    expect(pagerText()).toContain('第 4 / 4 页')
    await pagerButton('首页').trigger('click')
    expect(pagerText()).toContain('第 1 / 4 页')

    // 全部展开：逻辑上展开所有容器（107 行），但当前窗口仍严格不超过 20 行
    await buttonByText(w, '全部展开').trigger('click')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(20)
    expect(w.find('.rb-pager').exists()).toBe(true)
    expect(pagerText()).toContain('共 107 行逻辑行')
    // 折叠全部：回到单行、分页控件隐藏（普通响应视觉行为）
    await buttonByText(w, '全部折叠').trigger('click')
    expect(w.findAll('.jv-row')).toHaveLength(1)
    expect(w.find('.rb-pager').exists()).toBe(false)
    w.unmount()
  })

  it('分页状态：Pretty / Raw 切换、语言与主题切换保留页码；新响应重置页码与展开状态', async () => {
    const values = Array.from({ length: 40 }, (_, i) => i)
    const raw = `[${values.join(',')}]`
    const w = mountBody(responseOf(raw))
    expect(w.find('.rb-pager').exists()).toBe(true)
    const pagerText = () => w.find('.rb-pager').text()
    const pagerButton = (text: string) => {
      const btn = w.findAll('.rb-pager-row .el-button').find((b) => b.text() === text)
      if (!btn) throw new Error(`pager button not found: ${text}`)
      return btn
    }
    expect(pagerText()).toContain('第 1 / 3 页')
    await pagerButton('下一页').trigger('click')
    expect(pagerText()).toContain('第 2 / 3 页')
    expect(pagerText()).toContain('显示第 19–36 行')

    // 切到 Raw 再回 Pretty：保留同一响应的查看位置
    await w.setProps({ modePreference: 'raw' })
    expect(w.find('.jv').exists()).toBe(false)
    await w.setProps({ modePreference: 'pretty' })
    expect(pagerText()).toContain('第 2 / 3 页')
    expect(pagerText()).toContain('显示第 19–36 行')

    // 语言与主题切换不重置页码
    setLocale('en-US')
    await w.vm.$nextTick()
    expect(pagerText()).toContain('Page 2 of 3')
    expect(pagerText()).toContain('Rows 19–36 of 42 logical rows')
    document.documentElement.setAttribute('data-theme', 'dark')
    await w.vm.$nextTick()
    expect(pagerText()).toContain('Page 2 of 3')
    useLocale('zh-CN')
    await w.vm.$nextTick()
    expect(pagerText()).toContain('第 2 / 3 页')

    // 新响应到达：页码重置回首页，展开状态也重置为默认
    await w.setProps({ response: responseOf('[1,2,3,4,5]') })
    expect(w.find('.rb-pager').exists()).toBe(false)
    expect(w.findAll('.jv-row')).toHaveLength(7)
    await w.setProps({ response: responseOf(raw) })
    expect(pagerText()).toContain('第 1 / 3 页')
    w.unmount()
  })

  it('普通未超预算响应保持单页：不显示分页控件与边界提示行', async () => {
    const w = mountBody(responseOf('{"a":[1,2],"b":3}'))
    expect(w.find('.rb-pager').exists()).toBe(false)
    expect(w.find('.compact-pager').exists()).toBe(false)
    expect(w.findAll('.jv-row').some((row) => row.classes('jv-more'))).toBe(false)
    expect(w.findAll('.jv-row').length).toBeLessThan(20)
    w.unmount()
  })

  it('顶部与底部紧凑分页共享同一状态；用户翻页 / 跳转滚动当前 .doc-content，其他操作不滚动', async () => {
    const items = Array.from({ length: 40 }, (_, i) => i)
    const raw = `[${items.join(',')}]`
    const Parent = defineComponent({
      setup() {
        return () => h('div', { class: 'doc-content' }, [h(ResponseBody, { response: responseOf(raw), modePreference: null })])
      }
    })
    const w = mount(Parent, { global: appPlugins(), attachTo: document.body })
    const container = w.find('.doc-content').element as HTMLElement
    const root = w.find('.rb').element as HTMLElement
    const rect = (top: number) =>
      ({ top, left: 0, bottom: top + 100, right: 100, width: 100, height: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    container.getBoundingClientRect = () => rect(100)
    root.getBoundingClientRect = () => rect(400)
    container.scrollTop = 1000
    const topText = () => w.find('.rb-pager').text()
    const bottom = () => w.find('.compact-pager')
    const bottomButtons = () => bottom().findAll('.el-button')
    const topButtons = () => w.findAll('.rb-pager-row .el-button')
    expect(bottom().exists()).toBe(true)
    expect(bottom().text()).toContain('第 1 / 3 页')
    expect(bottomButtons().map((b) => b.text())).toEqual(['上一页', '下一页'])
    expect(bottomButtons()[0].attributes('disabled')).toBeDefined()
    expect(bottomButtons()[1].attributes('disabled')).toBeUndefined()
    // 点击底部下一页：顶部与底部共享状态，并滚动当前 .doc-content 到响应体开头（1000 + 400 - 100 - 8）
    await bottomButtons()[1].trigger('click')
    await flushPromises()
    await nextTick()
    expect(container.scrollTop).toBe(1292)
    expect(topText()).toContain('第 2 / 3 页')
    expect(bottom().text()).toContain('第 2 / 3 页')
    expect(bottomButtons()[0].attributes('disabled')).toBeUndefined()
    expect(bottomButtons()[1].attributes('disabled')).toBeUndefined()
    // 顶部「上一页」同样滚动并回到第 1 页
    container.scrollTop = 300
    await topButtons().find((b) => b.text() === '上一页')!.trigger('click')
    await flushPromises()
    await nextTick()
    expect(container.scrollTop).toBe(592)
    expect(topText()).toContain('第 1 / 3 页')
    expect(bottom().text()).toContain('第 1 / 3 页')
    // 页码输入跳转也触发定位
    container.scrollTop = 600
    await w.find('.rb-page-input').setValue('3')
    await topButtons().find((b) => b.text() === '跳转')!.trigger('click')
    await flushPromises()
    await nextTick()
    expect(topText()).toContain('第 3 / 3 页')
    expect(container.scrollTop).toBe(892)
    expect(bottomButtons()[1].attributes('disabled')).toBeDefined()
    // 展开 / 折叠：不强制滚动到顶部
    container.scrollTop = 432
    const toggle = w.find('.jv-collapsed .jv-toggle')
    if (toggle.exists()) {
      await toggle.trigger('click')
      await flushPromises()
      expect(container.scrollTop).toBe(432)
    }
    // 语言 / 主题切换不触发滚动
    container.scrollTop = 777
    setLocale('en-US')
    await nextTick()
    expect(container.scrollTop).toBe(777)
    document.documentElement.setAttribute('data-theme', 'green')
    await nextTick()
    expect(container.scrollTop).toBe(777)
    useLocale('zh-CN')
    w.unmount()
  })

  it('新响应重置展开状态；语言与主题切换不重置展开状态', async () => {
    const raw = '{"a":{"b":{"c":{"d":1}}}}'
    const w = mountBody(responseOf(raw))
    expect(w.findAll('.jv-row')).toHaveLength(5)
    await w.find('.jv-collapsed .jv-toggle').trigger('click')
    expect(w.findAll('.jv-row')).toHaveLength(7)

    setLocale('en-US')
    await w.vm.$nextTick()
    expect(w.findAll('.jv-row')).toHaveLength(7)
    expect(buttonByText(w, 'Expand all').exists()).toBe(true)
    document.documentElement.setAttribute('data-theme', 'rose')
    await w.vm.$nextTick()
    expect(w.findAll('.jv-row')).toHaveLength(7)
    useLocale('zh-CN')
    await w.vm.$nextTick()
    expect(w.findAll('.jv-row')).toHaveLength(7)

    // 新响应到达：展开状态重置回默认两层
    await w.setProps({ response: responseOf('{"x":{"y":{"z":2}}}') })
    expect(w.findAll('.jv-row')).toHaveLength(5)
    w.unmount()
  })
})

describe('ResponseBody · Raw、复制与降级', () => {
  let writeText: ReturnType<typeof vi.fn>
  beforeEach(() => {
    localStorage.clear()
    useLocale('zh-CN')
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useLocale('zh-CN')
  })

  it('Pretty / Raw 切换通过事件交由父组件持有偏好；Raw 保留首尾空白、转义与数字原始写法并高亮', async () => {
    const raw = ' \n{"a": 9007199254740993, "a": -0, "e":1E+2, "s":"\\u0041\\n", "b":true}\n '
    const w = mountBody(responseOf(raw))
    expect(w.find('.jv').exists()).toBe(true)
    // 用户选择 Raw：组件只发事件，不自行修改受控偏好
    const group = w.findComponent({ name: 'ElRadioGroup' })
    group.vm.$emit('update:modelValue', 'raw')
    await w.vm.$nextTick()
    expect(w.emitted('update:modePreference')?.at(-1)).toEqual(['raw'])
    expect(w.find('.jv').exists()).toBe(true)

    await w.setProps({ modePreference: 'raw' })
    const pre = w.find('.rb-raw')
    expect(pre.exists()).toBe(true)
    // Raw 逐字展示，包括首尾空白与换行（元素 textContent）
    expect(pre.element.textContent).toBe(raw)
    // 语法高亮 token 拼接后与原文完全一致，数字 token 不被改写
    const tokens = pre.findAll('.tok')
    expect(tokens.length).toBeGreaterThan(0)
    expect(tokens.map((t) => t.element.textContent).join('')).toBe(raw)
    expect(pre.findAll('.tok-num').map((t) => t.text())).toEqual(['9007199254740993', '-0', '1E+2'])
    expect(pre.findAll('.tok-str').at(0)?.text()).toBe('"\\u0041\\n"')
    w.unmount()
  })

  it('Raw 大文本预览：明确标记预览与未展示字符数，不执行脚本，复制仍获得完整响应', async () => {
    const raw = '<script>alert(1)</script>' + 'x'.repeat(160)
    const w = mountBody(responseOf(raw, { 'content-type': 'application/json' }), 'raw')
    const pre = w.find('.rb-raw')
    expect(pre.element.textContent).toBe(raw.slice(0, 140))
    expect(pre.element.textContent?.length).toBe(140)
    // 大体积 Raw 改为受控分段纯文本阅读：显示当前字符范围与完整长度
    expect(w.find('.rb-hint.info').text()).toContain('大体积文本按分段纯文本显示')
    expect(w.find('.txt-pager-range').text()).toContain('第 1–140 个字符')
    expect(w.find('.txt-pager-range').text()).toContain('共 185 个字符')
    expect(w.find('.txt-pager-count').text()).toContain('第 1 / 2 段')
    expect(pre.findAll('.tok')).toHaveLength(0)
    // 大体积 Raw 文本底部也有紧凑分段栏，与顶部共享分段状态
    expect(w.find('.compact-pager').text()).toContain('第 1 / 2 段')
    expect(w.find('.compact-pager').findAll('.el-button').map((b) => b.text())).toEqual(['上一段', '下一段'])
    // 响应内容始终作为文本，不生成 script 标签
    expect(w.element.querySelector('script')).toBeNull()
    // 可继续阅读后续分段：下一段 / 末段 / 首段
    const segmentButton = (text: string) => w.findAll('.txt-pager-row .el-button').find((b) => b.text() === text)!
    await segmentButton('下一段').trigger('click')
    expect(w.find('.rb-raw').element.textContent).toBe(raw.slice(140))
    expect(w.find('.txt-pager-range').text()).toContain('第 141–185 个字符')
    expect(w.find('.txt-pager-count').text()).toContain('第 2 / 2 段')
    await segmentButton('上一段').trigger('click')
    expect(w.find('.rb-raw').element.textContent).toBe(raw.slice(0, 140))
    await segmentButton('末段').trigger('click')
    expect(w.find('.rb-raw').element.textContent).toBe(raw.slice(140))
    await segmentButton('首段').trigger('click')
    expect(w.find('.rb-raw').element.textContent).toBe(raw.slice(0, 140))
    // 从底部紧凑栏翻到下一段：顶部范围 / 计数同步更新
    await w.find('.compact-pager').findAll('.el-button').find((b) => b.text() === '下一段')!.trigger('click')
    expect(w.find('.rb-raw').element.textContent).toBe(raw.slice(140))
    expect(w.find('.txt-pager-count').text()).toContain('第 2 / 2 段')
    expect(w.find('.compact-pager').text()).toContain('第 2 / 2 段')
    // 复制完整原文，而非 140 字符预览
    await w.find('.rb-actions .el-button').trigger('click')
    expect(writeText).toHaveBeenCalledWith(raw)
    w.unmount()
  })

  it('Raw 高 token 密度响应：token 数超过上限时停用高亮并明确提示，文本内容不变', async () => {
    // 121 字符、> 50 个 token：字符数未超限，但 span 数超过测试限制
    const raw = '[' + Array.from({ length: 60 }, () => '1').join(',') + ']'
    const w = mountBody(responseOf(raw), 'raw')
    const pre = w.find('.rb-raw')
    expect(pre.element.textContent).toBe(raw)
    expect(pre.findAll('.tok')).toHaveLength(0)
    expect(w.findAll('.rb-hint.info').some((h) => h.text().includes('停用语法高亮'))).toBe(true)
    w.unmount()
  })

  it('超过 JSON 解析上限的大体积 Raw 仍可按分段纯文本阅读，并支持页码跳转与完整末段', async () => {
    const raw = 'x'.repeat(500)
    const w = mountBody(responseOf(raw, { 'content-type': 'application/json' }), 'raw')
    expect(w.find('.rb-hint.warning').text()).toContain('400 个字符上限')
    expect(w.find('.rb-raw').element.textContent).toBe('x'.repeat(140))
    expect(w.find('.txt-pager-range').text()).toContain('共 500 个字符')
    expect(w.find('.txt-pager-count').text()).toContain('第 1 / 4 段')
    expect(w.find('.rb-raw .tok').exists()).toBe(false)
    // 输入分段号直接跳转到第 3 段（字符 281–420）
    await w.find('.txt-pager-input').setValue('3')
    await w.findAll('.txt-pager-row .el-button').find((b) => b.text() === '跳转')!.trigger('click')
    expect(w.find('.txt-pager-range').text()).toContain('第 281–420 个字符')
    expect(w.find('.rb-raw').element.textContent).toBe('x'.repeat(140))
    await w.findAll('.txt-pager-row .el-button').find((b) => b.text() === '末段')!.trigger('click')
    expect(w.find('.txt-pager-range').text()).toContain('第 421–500 个字符')
    expect(w.find('.rb-raw').element.textContent).toBe('x'.repeat(80))
    expect(w.find('.txt-pager-count').text()).toContain('第 4 / 4 段')
    // 完整复制仍不受分段限制
    await w.find('.rb-actions .el-button').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(raw)
    w.unmount()
  })

  it('Raw 预览在代理对边界截断时不产生半个字符，预览提示如实显示字符数', async () => {
    const raw = 'x'.repeat(139) + '😀' + 'y'.repeat(10) // 151 个 UTF-16 码元
    const w = mountBody(responseOf(raw, { 'content-type': 'text/plain' }), 'raw')
    const shown = w.find('.rb-raw').element.textContent ?? ''
    expect(shown).toBe('x'.repeat(139))
    expect(shown.length).toBe(139)
    expect(shown.charCodeAt(shown.length - 1)).not.toBeGreaterThanOrEqual(0xd800)
    expect(w.find('.txt-pager-range').text()).toContain('第 1–139 个字符')
    expect(w.find('.txt-pager-range').text()).toContain('共 151 个字符')
    await w.findAll('.txt-pager-row .el-button').find((b) => b.text() === '下一段')!.trigger('click')
    // 下一段从完整 emoji 开始，不出现孤立的半个代理对
    expect(w.find('.rb-raw').element.textContent).toBe('😀' + 'y'.repeat(10))
    w.unmount()
  })

  it('非法 JSON / JSON Content-Type 不符：自动 Raw 且禁用 Pretty，明确提示但可查看与复制', async () => {
    const raw = '{oops "html":"<b>bad</b>"'
    const w = mountBody(responseOf(raw, { 'content-type': 'application/json; charset=utf-8' }))
    expect(w.find('.jv').exists()).toBe(false)
    expect(w.find('.rb-raw').element.textContent).toBe(raw)
    expect(w.find('.rb-mode .is-disabled').exists()).toBe(true)
    expect(w.find('.rb-hint.warning').text()).toContain('application/json; charset=utf-8')
    expect(w.find('.rb-hint.warning').text()).toContain('不是合法 JSON')
    expect(w.element.querySelector('b')).toBeNull()
    await w.find('.rb-actions .el-button').trigger('click')
    expect(writeText).toHaveBeenCalledWith(raw)
    w.unmount()
  })

  it('非 JSON Content-Type 的合法 JSON 继续 Pretty 并提示；普通文本、空响应、合法 null 明确回退', async () => {
    const valid = mountBody(responseOf('{"ok":true}', { 'content-type': 'text/plain; charset=utf-8' }))
    expect(valid.find('.jv').exists()).toBe(true)
    expect(valid.find('.rb-hint.info').text()).toContain('text/plain; charset=utf-8')
    expect(valid.find('.rb-hint.info').text()).toContain('合法 JSON')
    expect(valid.find('.rb-ct').text()).toBe('text/plain; charset=utf-8')
    valid.unmount()

    const text = mountBody(responseOf('hello <b>world</b>', { 'content-type': 'text/plain' }))
    expect(text.find('.rb-raw').element.textContent).toBe('hello <b>world</b>')
    expect(text.find('b').exists()).toBe(false)
    expect(text.find('.rb-hint.info').text()).toContain('不是合法 JSON')
    text.unmount()

    const empty = mountBody(responseOf('', { 'content-type': 'application/json' }))
    expect(empty.find('.rb-empty').text()).toBe('空响应（无响应体）')
    expect(empty.find('.rb-raw').exists()).toBe(false)
    expect(empty.find('.jv').exists()).toBe(false)
    expect(empty.find('.rb-actions .el-button').attributes('disabled')).toBeDefined()
    empty.unmount()

    const nullBody = mountBody(responseOf('null', { 'content-type': 'application/json' }))
    expect(nullBody.find('.rb-empty').exists()).toBe(false)
    expect(nullBody.find('.jv').exists()).toBe(true)
    expect(nullBody.find('.jv-row').text()).toBe('null')
    nullBody.unmount()
  })

  it('深层嵌套超限与二进制媒体类型给出明确提示；未提供 Content-Type 时如实展示', async () => {
    const deep = mountBody(responseOf('['.repeat(6) + ']'.repeat(6), { 'content-type': 'application/json' }))
    expect(deep.find('.jv').exists()).toBe(false)
    expect(deep.find('.rb-raw').exists()).toBe(true)
    expect(deep.find('.rb-hint.warning').text()).toContain('超过 5 层')
    deep.unmount()

    const png = mountBody(responseOf('PNG-ish decoded text', { 'content-type': 'image/png' }))
    const pngHints = png.findAll('.rb-hint.info').map((h) => h.text())
    expect(pngHints.some((t) => t.includes('image/png') && t.includes('不提供文件预览或下载'))).toBe(true)
    expect(png.find('.rb-raw').text()).toBe('PNG-ish decoded text')
    png.unmount()

    const noType = mountBody(responseOf('{"ok":true}', {}))
    expect(noType.find('.rb-ct').text()).toBe('未提供 Content-Type')
    expect(noType.find('.jv').exists()).toBe(true)
    noType.unmount()
  })

  it('文本长度与节点数量超限：自动 Raw 降级并提示对应上限', async () => {
    const longRaw = '"' + 'a'.repeat(399) + '"' // 401 字符，超过 400 字符上限
    const longText = mountBody(responseOf(longRaw))
    expect(longText.find('.jv').exists()).toBe(false)
    expect(longText.find('.rb-raw').exists()).toBe(true)
    expect(longText.find('.rb-hint.warning').text()).toContain('400 个字符上限')
    expect(longText.find('.rb-hint.warning').text()).toContain('401 个字符')
    longText.unmount()

    const manyNodes = '[' + Array.from({ length: 101 }, () => '1').join(',') + ']' // 102 个节点
    const nodes = mountBody(responseOf(manyNodes))
    expect(nodes.find('.jv').exists()).toBe(false)
    expect(nodes.find('.rb-hint.warning').text()).toContain('节点超过 100 个')
    expect(nodes.find('.rb-raw').exists()).toBe(true)
    nodes.unmount()
  })

  it('英文界面文案与操作标签完整切换，响应中的 HTML / 恶意字符串仍仅以文本展示', async () => {
    const raw = '{"outer":{"list":[1,2]},"html":"<img src=x onerror=alert(1)>","script":"</script><script>alert(2)</script>"}'
    const w = mountBody(responseOf(raw))
    setLocale('en-US')
    await w.vm.$nextTick()
    expect(w.findAll('.rb-actions .el-button').map((b) => b.text())).toEqual(['Expand all', 'Collapse all', 'Copy'])
    expect(w.findAll('.jv-collapsed')[0].text()).toContain('items')
    expect(w.element.querySelector('img')).toBeNull()
    expect(w.element.querySelector('script')).toBeNull()

    await w.setProps({ modePreference: 'raw' })
    expect(w.find('.rb-raw').element.textContent).toBe(raw)
    expect(w.element.querySelector('img')).toBeNull()
    expect(w.element.querySelector('script')).toBeNull()
    w.unmount()
  })
})
