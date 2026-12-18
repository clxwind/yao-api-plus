/**
 * 无损 JSON 查看器本地基准（不依赖浏览器，不引入新依赖）：
 *   cd frontend && npx vite-node scripts/bench-json-viewer.ts
 *
 * 用于确定 JSON_LIMITS / VIEWER_LIMITS 的保守阈值；数值随机器不同会有差异，
 * 关注数量级与「达到阈值时仍远低于一次可感知卡顿（约 100–200 ms）」的余量。
 */
import { formatJsonSource, JSON_LIMITS, parseJsonSource } from '../src/utils/json-source'
import {
  buildTreeRows,
  computeTreePages,
  defaultCollapsed,
  DEFAULT_EXPAND_DEPTH,
  pageIndexForRow,
  rowIndexById,
  VIEWER_LIMITS,
  visibleSize
} from '../src/utils/json-tree'
import { tokenizeJson } from '../src/utils/json-tokens'
import {
  TEXT_SEGMENT_CHARS,
  buildTextSegmentBoundaries,
  createTextBudget,
  FIELD_DISPLAY_LIMITS,
  takeDisplayText
} from '../src/utils/json-display'

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function measure(label: string, fn: () => unknown, runs = 5): number {
  fn() // 预热
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    fn()
    times.push(performance.now() - start)
  }
  const value = median(times)
  console.log(`${label.padEnd(52)} ${value.toFixed(2).padStart(9)} ms (median of ${runs})`)
  return value
}

const itemParts = Array.from(
  { length: 4000 },
  (_, i) =>
    `{"id":9007199254740993,"name":"item-${i}-${'x'.repeat(40)}","tags":["a","b"],"nested":{"x":${i},"y":[${i},${i + 1}]}}`
)
const largeItems = `{"items":[${itemParts.join(',')}],"total":4000}`
const flatNumbers = `[${Array.from({ length: 49_000 }, (_, i) => i).join(',')}]`
// 200 层节点：199 层数组 + 1 个数字叶子（根 depth=0，最大 depth=199）
const deep = '['.repeat(199) + '1' + ']'.repeat(199)
const LIMIT_TEXT = JSON_LIMITS.maxTextLength
const wideString = `{"a":"${'x'.repeat(LIMIT_TEXT - 8)}"}`
// 确保词法基准输入是合法 JSON：直接生成控制在 20 万字符内的数组
const rawParts: string[] = []
let rawChars = 2
for (let i = 0; rawChars < 199_000; i++) {
  const part = `{"id":${i},"name":"item ${i}","ok":true,"tags":["a","b"],"nil":null}`
  rawParts.push(part)
  rawChars += (i === 0 ? 0 : 1) + part.length
}
const rawValid = `[${rawParts.join(',')}]`
const sparseValid = JSON.stringify(
  { paragraphs: Array.from({ length: 100 }, (_, i) => `paragraph ${i}: ${'x'.repeat(900)}`) },
  null,
  2
)
const longStrings5000 = `[${Array.from({ length: 5000 }, () => JSON.stringify('v'.repeat(300))).join(',')}]`
const borderlineStrings5000 = `[${Array.from({ length: 5000 }, () => JSON.stringify('v'.repeat(150))).join(',')}]`

console.log('--- 输入规模 ---')
console.log(`largeItems: ${largeItems.length.toLocaleString()} chars`)
console.log(`flatNumbers: ${flatNumbers.length.toLocaleString()} chars`)
console.log(`wideString: ${wideString.length.toLocaleString()} chars`)
console.log(`deep: nested 200 levels, ${deep.length} chars`)
console.log(`rawValid: ${rawValid.length.toLocaleString()} chars`)
console.log(`longStrings5000: ${longStrings5000.length.toLocaleString()} chars`)
console.log(`borderlineStrings5000: ${borderlineStrings5000.length.toLocaleString()} chars`)

console.log('\n--- 解析（默认上限内）---')
measure('parse largeItems (≈4.4 万节点, 550 KB)', () => {
  const r = parseJsonSource(largeItems)
  if (!r.ok) throw new Error(r.reason)
})
const parsedFlat = parseJsonSource(flatNumbers)
if (!parsedFlat.ok) throw new Error(parsedFlat.reason)
measure('parse flatNumbers (4.9 万节点)', () => {
  const r = parseJsonSource(flatNumbers)
  if (!r.ok) throw new Error(r.reason)
})
measure('parse wideString (2 MiB 单字符串)', () => {
  const r = parseJsonSource(wideString)
  if (!r.ok) throw new Error(r.reason)
})
measure('parse deep (200 层)', () => {
  const r = parseJsonSource(deep)
  if (!r.ok) throw new Error(r.reason)
})
measure('reject 2 MiB + 1 char (too-large)', () => parseJsonSource(wideString + ' '))

console.log('\n--- 树视图行计算 ---')
const flatSource = parsedFlat.source
const parsedLarge = parseJsonSource(largeItems)
if (!parsedLarge.ok) throw new Error(parsedLarge.reason)
measure('defaultCollapsed largeItems', () => defaultCollapsed(parsedLarge.source, DEFAULT_EXPAND_DEPTH))
const largeCollapsed = defaultCollapsed(parsedLarge.source, DEFAULT_EXPAND_DEPTH)
measure('visibleSize largeItems (默认展开)', () => visibleSize(parsedLarge.source, largeCollapsed, parsedLarge.source.root))
measure(`buildTreeRows largeItems (默认, budget ${VIEWER_LIMITS.maxRenderedRows})`, () =>
  buildTreeRows(parsedLarge.source, largeCollapsed, VIEWER_LIMITS.maxRenderedRows)
)
const flatCollapsed = defaultCollapsed(flatSource, DEFAULT_EXPAND_DEPTH)
measure(`buildTreeRows flatNumbers (4.9 万行→${VIEWER_LIMITS.maxRenderedRows})`, () =>
  buildTreeRows(flatSource, flatCollapsed, VIEWER_LIMITS.maxRenderedRows)
)
measure(`buildTreeRows flatNumbers 全部展开→${VIEWER_LIMITS.maxRenderedRows}`, () =>
  buildTreeRows(flatSource, new Set(), VIEWER_LIMITS.maxRenderedRows)
)
const flatLayout = computeTreePages(flatSource, new Set(), VIEWER_LIMITS.maxRenderedRows)
measure(`buildTreeRows flatNumbers 末页 (page ${flatLayout.pageStarts.length})`, () =>
  buildTreeRows(flatSource, new Set(), VIEWER_LIMITS.maxRenderedRows, flatLayout.pageStarts.length - 1)
)
measure('rowIndexById flatNumbers 最后一个值', () =>
  rowIndexById(flatSource, new Set(), flatSource.nodes[flatSource.root].children[48_999])
)
measure('pageIndexForRow flatNumbers 末行', () =>
  pageIndexForRow(flatSource, new Set(), VIEWER_LIMITS.maxRenderedRows, 49_000)
)

console.log('\n--- 字段显示预算 ---')
const parsedLong = parseJsonSource(longStrings5000)
if (!parsedLong.ok) throw new Error(parsedLong.reason)
const longSource = parsedLong.source
const longRows = buildTreeRows(longSource, new Set(), VIEWER_LIMITS.maxRenderedRows, 0).rows
const allocateFieldBudget = () => {
  const budget = createTextBudget(FIELD_DISPLAY_LIMITS.windowChars)
  let shown = 0
  let truncated = 0
  for (const row of longRows) {
    if (row.kind === 'more') continue
    const node = longSource.nodes[row.id]
    if (row.kind !== 'close' && node.keyRaw !== undefined) {
      const d = takeDisplayText(node.keyRaw, budget, FIELD_DISPLAY_LIMITS.perFieldChars)
      shown += d.text.length
      if (d.truncated) truncated++
    }
    if (row.kind === 'leaf') {
      const d = takeDisplayText(node.raw ?? '', budget, FIELD_DISPLAY_LIMITS.perFieldChars)
      shown += d.text.length
      if (d.truncated) truncated++
    }
  }
  return { shown, truncated }
}
measure('字段窗口预算分配 (≈1000 行、5000×300 字符串)', allocateFieldBudget)
console.log('field budget result:', allocateFieldBudget())
const longLayout = computeTreePages(longSource, new Set(), VIEWER_LIMITS.maxRenderedRows)
measure(`buildTreeRows longStrings5000 末页 (page ${longLayout.pageStarts.length})`, () =>
  buildTreeRows(longSource, new Set(), VIEWER_LIMITS.maxRenderedRows, longLayout.pageStarts.length - 1)
)
const parsedBorderline = parseJsonSource(borderlineStrings5000)
if (!parsedBorderline.ok) throw new Error(parsedBorderline.reason)
const borderlineSource = parsedBorderline.source
measure('computeTreePages 5000×150 字符（双预算）', () =>
  computeTreePages(borderlineSource, new Set(), VIEWER_LIMITS.maxRenderedRows)
)
const borderlinePages = computeTreePages(borderlineSource, new Set(), VIEWER_LIMITS.maxRenderedRows)
console.log(
  `borderline pages: ${borderlinePages.pageStarts.length}, max page cost: ${Math.max(
    ...borderlinePages.pageCosts
  )}, first page rows: ${borderlinePages.pageStarts[1]}`
)
measure('buildTreeRows borderline 末页', () =>
  buildTreeRows(
    borderlineSource,
    new Set(),
    VIEWER_LIMITS.maxRenderedRows,
    borderlinePages.pageStarts.length - 1
  )
)

console.log('\n--- 长文本分段边界 ---')
const millionText = 'x'.repeat(2_000_000)
measure(`buildTextSegmentBoundaries 2,000,000 字符 (${TEXT_SEGMENT_CHARS}/段)`, () =>
  buildTextSegmentBoundaries(millionText, TEXT_SEGMENT_CHARS)
)

console.log('\n--- 请求体格式化 ---')
measure('format largeItems (550 KB)', () => {
  const r = formatJsonSource(largeItems)
  if (!r.ok) throw new Error(r.reason)
})

console.log('\n--- Raw 语法高亮 ---')
measure('JSON.parse rawValid (校验基线)', () => JSON.parse(rawValid))
measure('tokenizeJson rawValid (≈20 万字符)', () => {
  const t = tokenizeJson(rawValid, { preserveWhitespace: true })
  if (!t) throw new Error('tokenize failed')
})
const tokens = tokenizeJson(rawValid, { preserveWhitespace: true })
console.log(`rawValid token count: ${tokens?.length ?? 0}`)
measure(
  `tokenizeJson rawValid maxTokens=${VIEWER_LIMITS.rawHighlightTokens}（early abort）`,
  () => tokenizeJson(rawValid, { preserveWhitespace: true, maxTokens: VIEWER_LIMITS.rawHighlightTokens })
)
measure('tokenizeJson sparseValid (≈9.5 万字符、少量 token)', () => {
  const t = tokenizeJson(sparseValid, { preserveWhitespace: true, maxTokens: VIEWER_LIMITS.rawHighlightTokens })
  if (!t) throw new Error('expected highlight to be allowed')
})
measure('tokenizeJson largeItems 截断到 20 万字符', () => tokenizeJson(largeItems.slice(0, 200_000)))
