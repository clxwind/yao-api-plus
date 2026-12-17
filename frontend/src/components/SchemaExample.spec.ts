// @vitest-environment happy-dom
/**
 * SchemaExample 组件测试：
 * - 高亮渲染后的文本内容必须与原始 JSON **逐字一致**（捕获过「只渲染出一个 {」的真实回归）；
 * - 多行 / 缩进 / 嵌套 / 特殊值 / 单值 / 非 JSON；
 * - 来源标记中性化，仅无法生成时警告；
 * - 复制的是完整原始文本。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SchemaExample from './SchemaExample.vue'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale, type MessageDescriptor } from '@/i18n'

interface ExampleProps {
  title?: string
  text: string
  source: 'declared' | 'generated' | 'none'
  reason?: MessageDescriptor | null
}

function mountExample(props: ExampleProps) {
  return mount(SchemaExample, { props, global: appPlugins() })
}

/** 递归构造深层嵌套 JSON，用于验证多行渲染 */
function nested(depth: number): unknown {
  if (depth === 0) return { leaf: true, count: 0, name: '', tags: [], meta: {} }
  return { level: depth, children: [nested(depth - 1), null, 1.5, 'text', false], parent: null }
}

describe('SchemaExample', () => {
  let writeText: ReturnType<typeof vi.fn>
  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    useLocale('zh-CN')
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('多行缩进 JSON：渲染文本与原始 JSON 逐字一致（回归：曾只渲染出 {）', () => {
    const text = JSON.stringify({ a: 1, b: [1, 2, { c: null }], d: 'x', e: false, f: { g: '', h: [] } }, null, 2)
    const w = mountExample({ text, source: 'generated' })
    expect(w.find('.sx-body').text()).toBe(text)
    // 且确实做了 token 着色（不是整段纯文本）
    expect(w.findAll('.tok-key').map((e) => e.text())).toEqual(['"a"', '"b"', '"c"', '"d"', '"e"', '"f"', '"g"', '"h"'])
    expect(w.findAll('.tok-num').map((e) => e.text())).toEqual(['1', '1', '2', '0'].slice(0, 3))
    expect(w.findAll('.tok-null').map((e) => e.text())).toEqual(['null'])
    expect(w.findAll('.tok-bool').map((e) => e.text())).toEqual(['false'])
  })

  it('嵌套 4 层 DTO + 数组 + null/false/0/""/[]/{} 混合，文本逐字一致', () => {
    const text = JSON.stringify(nested(4), null, 2)
    const w = mountExample({ text, source: 'declared' })
    expect(w.find('.sx-body').text()).toBe(text)
    // 空对象 / 空数组 / 空字符串 / 0 / false 均应出现在渲染文本中
    const rendered = w.find('.sx-body').text()
    for (const frag of ['"name": ""', '"tags": []', '"meta": {}', '"count": 0', 'false', 'null', '1.5']) {
      expect(rendered, frag).toContain(frag)
    }
  })

  it('单值 JSON：null / false / 0 / "" / [] / {} 照常展示，不视为无示例', () => {
    for (const v of ['null', 'false', '0', '""', '[]', '{}']) {
      const w = mountExample({ text: v, source: 'generated' })
      expect(w.find('.sx-body').exists(), v).toBe(true)
      expect(w.find('.sx-body').text()).toBe(v)
      expect(w.find('.sx-empty').exists(), v).toBe(false)
    }
  })

  it('带缩进的 tab 分隔 JSON 与带冒号空格的 JSON 同样逐字一致', () => {
    const tabbed = '{\n\t"a":\t1,\n\t"b" :\t[true, null]\n}'
    const w = mountExample({ text: tabbed, source: 'declared' })
    expect(w.find('.sx-body').text()).toBe(tabbed)
  })

  it('复制按钮复制完整原始文本（而非带格式 HTML）', async () => {
    const text = JSON.stringify({ x: [1, { y: 'z' }] }, null, 2)
    const w = mountExample({ text, source: 'declared' })
    await w.find('.sx-copy').trigger('click')
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(text)
  })

  it('长 JSON 完整渲染并处于可滚动容器内（max-height + overflow 由 CSS 控制）', () => {
    const big = JSON.stringify({ rows: Array.from({ length: 300 }, (_, i) => ({ id: i, name: `n${i}` })) }, null, 2)
    const w = mountExample({ text: big, source: 'generated' })
    expect(w.find('.sx-body').text()).toBe(big)
    expect(w.find('.sx-body').classes()).toContain('sx-body')
  })

  it('OpenAPI 声明示例：中性标记（无警告色）', () => {
    const w = mountExample({ title: '请求示例', text: '{"a":1}', source: 'declared' })
    expect(w.find('.sx-source').text()).toBe('OpenAPI 声明')
    expect(w.find('.sx-source').classes()).not.toContain('warn')
  })

  it('自动生成示例：中性标记「自动生成 · 未校验」', () => {
    const w = mountExample({ text: '{"a":"string"}', source: 'generated' })
    expect(w.find('.sx-source').text()).toBe('自动生成 · 未校验')
    expect(w.find('.sx-source').classes()).toContain('generated')
  })

  it('无法生成示例（警告色）并显示原因；不显示复制按钮与来源标记', () => {
    const w = mountExample({ text: '', source: 'none', reason: { key: 'example.unavailable.untyped' } })
    expect(w.find('.sx-empty').text()).toBe('无法生成示例：Schema 无类型约束（any），无可靠示例')
    expect(w.find('.sx-empty').classes()).toContain('warn')
    expect(w.find('.sx-copy').exists()).toBe(false)
    expect(w.find('.sx-source').exists()).toBe(false)
  })

  it('非 JSON 内容按纯文本展示，不做高亮，也不解析 HTML', () => {
    const w = mountExample({ text: 'hello <b>world</b>\nline2', source: 'declared' })
    expect(w.find('.sx-body').text()).toBe('hello <b>world</b>\nline2')
    expect(w.find('.tok').exists()).toBe(false)
    expect(w.find('b').exists()).toBe(false)
  })

  it('来源标记、按钮与空态原因随语言切换', async () => {
    const w = mountExample({ text: '{"a":1}', source: 'generated' })
    expect(w.find('.sx-source').text()).toBe('自动生成 · 未校验')
    expect(w.find('.sx-copy').text()).toBe('复制')
    setLocale('en-US')
    await w.vm.$nextTick()
    expect(w.find('.sx-source').text()).toBe('Auto-generated · unvalidated')
    expect(w.find('.sx-copy').text()).toBe('Copy')
    expect(w.find('.sx-title').text()).toBe('Example')
    w.unmount()
    const e = mountExample({ text: '', source: 'none', reason: { key: 'example.unavailable.no-schema' } })
    expect(e.find('.sx-empty').text()).toBe('Unable to generate an example: No Schema declared')
    e.unmount()
    useLocale('zh-CN')
  })
})
