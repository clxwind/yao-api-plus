// 树视图字段的显示预算（纯函数，不改变解析树 / 节点身份 / 源文本）：
// - 单字段：JSON 原始 token 与解码后的 title 预览各自限制长度；
// - 当前窗口：按渲染顺序分配累计字符预算，避免大量临界长度字段叠加绕过保护；
// - 任何裁剪都只在展示层进行：完整原始 token / 解码文本仍保存在 JsonNode 中，由字段复制操作取得。

export type FieldTarget = 'key' | 'value'

export interface FieldSelection {
  id: number
  target: FieldTarget
}

export interface FieldDisplayLimits {
  /** 单个原始 token（键或值）最多显示的字符数（UTF-16 码元） */
  perFieldChars: number
  /** 当前树窗口内原始 token 合计最多显示的字符数 */
  windowChars: number
  /** 单个解码文本 title 预览最多显示的字符数 */
  perFieldTitleChars: number
  /** 当前树窗口内解码文本 title 合计最多使用的字符数 */
  windowTitleChars: number
}

/**
 * 保守默认值（单位：UTF-16 码元）：
 * - 160 字符足以完整显示常见业务字段，普通字段外观与既有 title 行为不变；
 * - 24,000 / 16,000 的窗口预算在 1,000 行窗口内限制总文本量（见 docs/json-response-viewer.md 的基准）；
 * - 超长字段仅显示前缀 + 明确的「预览」标记，点击后按字段复制完整内容。
 */
export const FIELD_DISPLAY_LIMITS: FieldDisplayLimits = {
  perFieldChars: 160,
  windowChars: 24_000,
  perFieldTitleChars: 160,
  windowTitleChars: 16_000
}

export interface TextBudget {
  remaining: number
}

export interface TextDisplay {
  /** 实际展示的文本前缀（可能为空串） */
  text: string
  /** 是否未展示完整文本（单字段超限或窗口预算耗尽） */
  truncated: boolean
  /** 完整文本的字符数（UTF-16 码元） */
  fullLength: number
}

export function createTextBudget(limit: number): TextBudget {
  return { remaining: Math.max(0, Math.floor(limit)) }
}

/**
 * 在 end 处安全截断的字符数（不实际切片 / 复制，用于分页成本预计算）：
 * 不把代理对拆成孤立的高位代理项。
 */
export function previewLength(text: string, end: number): number {
  let limit = Math.max(0, Math.min(text.length, Math.floor(end)))
  if (limit > 0 && limit < text.length) {
    const last = text.charCodeAt(limit - 1)
    if (last >= 0xd800 && last <= 0xdbff) limit--
  }
  return limit
}

/** 在 end 处安全截断：不把代理对拆成孤立的高位代理项 */
export function safeSliceText(text: string, end: number): string {
  return text.slice(0, previewLength(text, end))
}

/** 从预算中取出一个字段的展示文本；超出单字段或剩余窗口预算时返回前缀并标记 truncated */
export function takeDisplayText(
  full: string,
  budget: TextBudget,
  perFieldChars: number
): TextDisplay {
  const fullLength = full.length
  const cap = Math.max(0, Math.floor(perFieldChars))
  const allowed = Math.max(0, Math.min(cap, budget.remaining))
  if (fullLength <= allowed) {
    budget.remaining -= fullLength
    return { text: full, truncated: false, fullLength }
  }
  const text = safeSliceText(full, allowed)
  budget.remaining -= text.length
  return { text, truncated: true, fullLength }
}

/** 用于分页上下文路径等辅助文本的独立安全预览（不占用窗口字段预算） */
export function previewText(text: string, maxChars: number): string {
  const sliced = safeSliceText(text, Math.max(0, Math.floor(maxChars)))
  return sliced.length < text.length ? `${sliced}…` : sliced
}

/** 长字段 / 大体积 Raw 分段阅读的每段硬上限（UTF-16 码元；经实际浏览器验证） */
export const TEXT_SEGMENT_CHARS = 10_000

/**
 * 计算文本分段边界（从 0 开始，最后一项等于 text.length）：
 * - 每段长度不超过 maxChars（小于 2 时按 2 处理以保证代理对安全）；
 * - 边界落在代理对中间时向前回退一位，不拆分代理对；
 * - 全部片段按顺序拼接严格等于原文，无遗漏、无重复；
 * - 空文本返回 [0, 0]（1 个空段）。
 */
export function buildTextSegmentBoundaries(text: string, maxChars: number): number[] {
  const limit = Math.max(2, Math.floor(maxChars))
  const boundaries = [0]
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + limit)
    if (end < text.length) {
      const last = text.charCodeAt(end - 1)
      if (last >= 0xd800 && last <= 0xdbff) end--
      if (end <= start) end = Math.min(text.length, start + 2)
    }
    boundaries.push(end)
    start = end
  }
  if (boundaries.length === 1) boundaries.push(0)
  return boundaries
}
