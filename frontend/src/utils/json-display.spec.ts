/**
 * 字段显示预算（纯函数）：
 * - 单字段超限 / 窗口累计预算耗尽时只返回前缀或空串并标记截断；
 * - 原始文本与节点数据不被修改（预算只影响展示字符串）；
 * - 截断不拆分 UTF-16 代理对；完整长度始终可用于提示与复制。
 */
import { describe, expect, it } from 'vitest'
import {
  FIELD_DISPLAY_LIMITS,
  TEXT_SEGMENT_CHARS,
  buildTextSegmentBoundaries,
  createTextBudget,
  previewLength,
  previewText,
  safeSliceText,
  takeDisplayText
} from './json-display'

describe('json-display · safeSliceText / previewText', () => {
  it('普通截断与不拆分代理对', () => {
    expect(safeSliceText('abcdef', 3)).toBe('abc')
    expect(safeSliceText('abcdef', 0)).toBe('')
    expect(safeSliceText('abcdef', 100)).toBe('abcdef')
    expect(safeSliceText('😀😀', 1)).toBe('')
    expect(safeSliceText('😀😀', 2)).toBe('😀')
    expect(safeSliceText('x😀', 2)).toBe('x')
    expect(safeSliceText('x😀', 3)).toBe('x😀')
  })

  it('previewText 超限时追加省略号；未超限时原样', () => {
    expect(previewText('abcdef', 3)).toBe('abc…')
    expect(previewText('abc', 3)).toBe('abc')
    expect(previewText('😀😀', 1)).toBe('…')
  })

  it('previewLength 与实际安全切片长度一致，且不做字符串复制也能计算分页成本', () => {
    expect(previewLength('abcdef', 3)).toBe(3)
    expect(previewLength('abcdef', 100)).toBe(6)
    expect(previewLength('x😀', 2)).toBe(1)
    expect(previewLength('x😀', 3)).toBe(3)
    expect(previewLength('abc', 0)).toBe(0)
  })
})

describe('json-display · 文本分段边界（长字段 / Raw 大文本共用）', () => {
  it('每段不超过硬上限，所有分段按顺序拼接逐字等于原文，无遗漏、无重复', () => {
    const text = Array.from({ length: 1000 }, (_, i) => `${i}:${'a'.repeat(i % 37)}\n`).join('')
    const boundaries = buildTextSegmentBoundaries(text, 128)
    expect(boundaries[0]).toBe(0)
    expect(boundaries[boundaries.length - 1]).toBe(text.length)
    let joined = ''
    for (let i = 0; i < boundaries.length - 1; i++) {
      const start = boundaries[i]
      const end = boundaries[i + 1]
      expect(end).toBeGreaterThan(start)
      expect(end - start).toBeLessThanOrEqual(128)
      joined += text.slice(start, end)
    }
    expect(joined).toBe(text)
  })

  it('分段边界落在代理对中间时向前回退，不拆分任何 emoji / 代理对', () => {
    const text = 'abc😀def😀ghi'
    for (const max of [2, 3, 4, 5, 6, 7]) {
      const boundaries = buildTextSegmentBoundaries(text, max)
      for (let i = 1; i < boundaries.length - 1; i++) {
        const boundary = boundaries[i]
        const prev = text.charCodeAt(boundary - 1)
        const next = text.charCodeAt(boundary)
        // 边界前不是高位代理项，边界后不是低位代理项
        expect(prev >= 0xd800 && prev <= 0xdbff).toBe(false)
        expect(next >= 0xdc00 && next <= 0xdfff).toBe(false)
      }
      const joined = boundaries.slice(0, -1).map((start, i) => text.slice(start, boundaries[i + 1])).join('')
      expect(joined).toBe(text)
    }
  })

  it('空文本 / 短文本 / 恰好按边界切分的文本', () => {
    expect(buildTextSegmentBoundaries('', 10)).toEqual([0, 0])
    expect(buildTextSegmentBoundaries('abc', 10)).toEqual([0, 3])
    expect(buildTextSegmentBoundaries('abcdef', 3)).toEqual([0, 3, 6])
    expect(buildTextSegmentBoundaries('abcdef', 2)).toEqual([0, 2, 4, 6])
  })

  it('百万字符文本的分段边界完整覆盖且段数稳定（不创建分段副本）', () => {
    const text = '😀a'.repeat(500_000) // 1,500,000 UTF-16 码元
    const boundaries = buildTextSegmentBoundaries(text, TEXT_SEGMENT_CHARS)
    expect(boundaries[0]).toBe(0)
    expect(boundaries[boundaries.length - 1]).toBe(text.length)
    for (let i = 0; i < boundaries.length - 1; i++) {
      expect(boundaries[i + 1] - boundaries[i]).toBeLessThanOrEqual(TEXT_SEGMENT_CHARS)
      expect(boundaries[i + 1]).toBeGreaterThan(boundaries[i])
    }
    expect(boundaries.length - 1).toBeGreaterThanOrEqual(Math.ceil(text.length / TEXT_SEGMENT_CHARS))
    // 抽样重拼全部内容
    let joined = ''
    for (let i = 0; i < boundaries.length - 1; i++) joined += text.slice(boundaries[i], boundaries[i + 1])
    expect(joined).toBe(text)
  })

  it('默认分段硬上限为 10,000 字符', () => {
    expect(TEXT_SEGMENT_CHARS).toBe(10_000)
  })
})

describe('json-display · takeDisplayText', () => {
  it('正常字段完整显示并扣除窗口预算，外观与原文不变', () => {
    const budget = createTextBudget(100)
    const r = takeDisplayText('"hello"', budget, 20)
    expect(r).toEqual({ text: '"hello"', truncated: false, fullLength: 7 })
    expect(budget.remaining).toBe(93)
  })

  it('单字段超过上限：显示受控前缀、标记截断并保留完整长度', () => {
    const full = 'x'.repeat(500)
    const budget = createTextBudget(1000)
    const r = takeDisplayText(full, budget, 160)
    expect(r.truncated).toBe(true)
    expect(r.text).toBe('x'.repeat(160))
    expect(r.fullLength).toBe(500)
    expect(budget.remaining).toBe(840)
    // 原始字符串没有被修改
    expect(full).toHaveLength(500)
  })

  it('窗口累计预算：多字段共享预算，耗尽后显示空预览但仍可取得完整长度', () => {
    const budget = createTextBudget(100)
    const a = takeDisplayText('a'.repeat(80), budget, 160)
    expect(a).toMatchObject({ truncated: false, fullLength: 80 })
    expect(budget.remaining).toBe(20)
    const b = takeDisplayText('b'.repeat(80), budget, 160)
    expect(b.truncated).toBe(true)
    expect(b.text).toBe('b'.repeat(20))
    expect(b.fullLength).toBe(80)
    expect(budget.remaining).toBe(0)
    const c = takeDisplayText('short', budget, 160)
    expect(c).toEqual({ text: '', truncated: true, fullLength: 5 })
    expect(budget.remaining).toBe(0)
  })

  it('单字段上限与剩余预算取较小值；无数值转换，仅按 UTF-16 码元计数', () => {
    const budget = createTextBudget(5)
    const r = takeDisplayText('1234567890', budget, 160)
    expect(r).toEqual({ text: '12345', truncated: true, fullLength: 10 })
    expect(budget.remaining).toBe(0)
    const longNum = '9'.repeat(1_000_000)
    const b2 = createTextBudget(1_000_000)
    const n = takeDisplayText(longNum, b2, 160)
    expect(n.text).toBe('9'.repeat(160))
    expect(n.truncated).toBe(true)
    expect(n.fullLength).toBe(1_000_000)
  })

  it('预算边界正好为代理对高位时回退一位，不产生半个字符', () => {
    const budget = createTextBudget(4)
    const r = takeDisplayText('abc😀def', budget, 160)
    // 允许 4 个码元时第 4 个是 emoji 高位代理项 → 回退到 3，展示 abc；预算剩余 1
    expect(r.truncated).toBe(true)
    expect(r.text).toBe('abc')
    expect(r.fullLength).toBe(8)
    expect(budget.remaining).toBe(1)
    expect([...r.text].every((ch) => ch.isWellFormed())).toBe(true)
  })

  it('默认阈值保守且与文档一致', () => {
    expect(FIELD_DISPLAY_LIMITS).toEqual({
      perFieldChars: 160,
      windowChars: 24_000,
      perFieldTitleChars: 160,
      windowTitleChars: 16_000
    })
  })
})
