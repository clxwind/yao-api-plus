// JSON 节点树的逻辑行与双预算动态分页（纯函数）：
//
// - 以节点 id 作为身份（自增、唯一），不依赖键名或显示路径；
// - 按当前折叠状态计算完整逻辑行（open / close / collapsed / leaf）；
// - 分页同时受两个主要预算约束：
//   1) 单页最大逻辑行数（含上下边界提示行）；
//   2) 单页累计 token 预览字符量（键 / 值按单字段预览上限计算的显示成本）。
//   任一预算将超限时结束当前页；每页使用新的字符预算，不会在页内耗尽预算而连续产生空预览；
// - 分页只在展示层切片，不改变解析树、折叠状态或节点身份；页之间不重排、不遗漏逻辑行；
// - 页边界、页字符成本在计算阶段统一得出，避免为每页创建重复数据。
import type { JsonNode, JsonSource } from './json-source'
import { FIELD_DISPLAY_LIMITS, previewLength } from './json-display'

export type TreeRowKind = 'leaf' | 'open' | 'close' | 'collapsed' | 'more'
export type TreeRowGap = 'above' | 'below'

export interface TreeRow {
  /** 行所属节点 id（open / collapsed / leaf 为容器或值本身；close 为对应容器；more 为 -1 上边界 / -2 下边界） */
  id: number
  depth: number
  kind: TreeRowKind
  /** 是否父节点的最后一个成员（决定是否渲染逗号） */
  last: boolean
  /** more 行：页面边界提示 */
  limited: boolean
  /** more 行：窗口外隐藏的逻辑行数 */
  hidden?: number
  /** more 行：位于当前窗口上方还是下方 */
  gap?: TreeRowGap
}

export interface TreePageOptions {
  /** 单页累计原始 token 预览字符预算；默认 FIELD_DISPLAY_LIMITS.windowChars */
  maxChars?: number
  /** 单字段原始 token 预览上限；默认 FIELD_DISPLAY_LIMITS.perFieldChars */
  perFieldChars?: number
}

export interface TreePageComputation {
  total: number
  paginated: boolean
  /** 每页起始逻辑行下标（0 起）；未分页时为 [0] */
  pageStarts: number[]
  /** 每页累计 token 预览字符成本（与 pageStarts 对应） */
  pageCosts: number[]
  maxChars: number
  perFieldChars: number
  /** 分页时每页最多内容行数（已扣除边界提示行预算） */
  contentRowLimit: number
}

export interface TreeRowsResult {
  /** 当前窗口实际渲染的行（最多 maxRendered 行，包含边界提示行） */
  rows: TreeRow[]
  rendered: number
  /** 当前折叠状态下的完整可见逻辑行总数 */
  total: number
  /** 当前页码（0 起，已按范围钳制） */
  page: number
  pageCount: number
  /** 当前窗口对应的逻辑行范围 [rangeStart, rangeEnd)（0 起） */
  rangeStart: number
  rangeEnd: number
  hiddenAbove: number
  hiddenBelow: number
  /** 当前窗口外未显示的逻辑行总数 */
  hidden: number
  paginated: boolean
  /** 当前页累计 token 预览显示字符成本（不超过 maxChars，除非单行本身超限） */
  tokenChars: number
}

/** 分页窗口预留的上下边界提示行数（预算过小时退化为不显示提示行） */
export const TREE_PAGE_GAP_ROWS = 2

/** 判断节点是否为容器 */
export function isContainer(node: JsonNode): boolean {
  return node.kind === 'object' || node.kind === 'array'
}

/**
 * 计算节点当前可见行数（按给定折叠状态，且不考虑分页上限）：
 * 叶子 / 折叠容器 = 1；展开容器 = 2 + Σ 子节点可见行数。
 * 结果缓存在 memo 中，供重复查询。
 */
export function visibleSize(
  source: JsonSource,
  collapsed: ReadonlySet<number>,
  id: number,
  memo?: Map<number, number>
): number {
  const cache = memo ?? new Map<number, number>()
  const hit = cache.get(id)
  if (hit !== undefined) return hit
  const node = source.nodes[id]
  let size = 1
  if (isContainer(node) && !collapsed.has(id)) {
    size = 2
    for (const child of node.children) size += visibleSize(source, collapsed, child, cache)
  }
  cache.set(id, size)
  return size
}

/** 当前折叠状态下整棵树的可见逻辑行数（不含分页窗口） */
export function totalVisibleSize(source: JsonSource, collapsed: ReadonlySet<number>): number {
  return visibleSize(source, collapsed, source.root)
}

type LogicalKind = 'open' | 'close' | 'leaf' | 'collapsed'

/** 按先序遍历当前折叠状态下的全部逻辑行；不创建行对象 */
function forEachLogicalRow(
  source: JsonSource,
  collapsed: ReadonlySet<number>,
  visit: (node: JsonNode, kind: LogicalKind) => void
): void {
  const walk = (id: number): void => {
    const node = source.nodes[id]
    if (!isContainer(node) || collapsed.has(id)) {
      visit(node, !isContainer(node) ? 'leaf' : 'collapsed')
      return
    }
    visit(node, 'open')
    for (let i = 0; i < node.children.length; i++) walk(node.children[i])
    visit(node, 'close')
  }
  walk(source.root)
}

/** 单个逻辑行展示键 / 值预览所需的 token 字符成本（与 JsonTree 的显示预算一致，均为无复制长度计算） */
function rowDisplayCost(node: JsonNode, kind: LogicalKind, perFieldChars: number): number {
  let cost = 0
  if (kind !== 'close' && node.keyRaw !== undefined) cost += previewLength(node.keyRaw, perFieldChars)
  if (kind === 'leaf') cost += previewLength(node.raw ?? '', perFieldChars)
  return cost
}

/**
 * 计算双预算分页布局：
 * - 逻辑行数 <= maxRendered 且累计 token 成本 <= maxChars 时保持单页（普通响应无分页控件）；
 * - 否则为分页模式：每页内容行数最多 maxRendered - 2（预算过小则不减），
 *   且累计 token 成本不超过 maxChars；任一预算将超限时把剩余逻辑行留到下一页。
 */
export function computeTreePages(
  source: JsonSource,
  collapsed: ReadonlySet<number>,
  maxRendered: number,
  options: TreePageOptions = {}
): TreePageComputation {
  const maxRows = Math.max(1, Math.floor(maxRendered))
  const maxChars = Math.max(1, Math.floor(options.maxChars ?? FIELD_DISPLAY_LIMITS.windowChars))
  const perFieldChars = Math.max(0, Math.floor(options.perFieldChars ?? FIELD_DISPLAY_LIMITS.perFieldChars))
  let total = 0
  let totalCost = 0
  forEachLogicalRow(source, collapsed, (node, kind) => {
    total++
    totalCost += rowDisplayCost(node, kind, perFieldChars)
  })
  const needsPagination = total > maxRows || totalCost > maxChars
  if (!needsPagination) {
    return {
      total,
      paginated: false,
      pageStarts: [0],
      pageCosts: [totalCost],
      maxChars,
      perFieldChars,
      contentRowLimit: maxRows
    }
  }
  const contentRowLimit = maxRows >= TREE_PAGE_GAP_ROWS + 1 ? Math.max(1, maxRows - TREE_PAGE_GAP_ROWS) : maxRows
  const pageStarts = [0]
  const pageCosts = [0]
  let rowsInPage = 0
  let charsInPage = 0
  let rowIndex = 0
  forEachLogicalRow(source, collapsed, (node, kind) => {
    const cost = rowDisplayCost(node, kind, perFieldChars)
    if (rowsInPage > 0 && (rowsInPage >= contentRowLimit || charsInPage + cost > maxChars)) {
      pageStarts.push(rowIndex)
      pageCosts.push(0)
      rowsInPage = 0
      charsInPage = 0
    }
    rowsInPage++
    charsInPage += cost
    pageCosts[pageCosts.length - 1] = charsInPage
    rowIndex++
  })
  // 极端情况下单行成本已超过 maxChars，无法再拆分该逻辑行：保持为单页，避免产生空白页或无限分页
  if (pageStarts.length <= 1) {
    return {
      total,
      paginated: false,
      pageStarts: [0],
      pageCosts: [totalCost],
      maxChars,
      perFieldChars,
      contentRowLimit: maxRows
    }
  }
  return {
    total,
    paginated: true,
    pageStarts,
    pageCosts,
    maxChars,
    perFieldChars,
    contentRowLimit
  }
}

/** 目标逻辑行所在页码（0 起）；用于展开 / 折叠后尽量保持操作节点位于可视页 */
export function pageIndexForRow(
  source: JsonSource,
  collapsed: ReadonlySet<number>,
  maxRendered: number,
  rowIndex: number,
  options: TreePageOptions = {}
): number {
  const pages = computeTreePages(source, collapsed, maxRendered, options)
  if (!pages.paginated || !Number.isFinite(rowIndex) || rowIndex <= 0) return 0
  const starts = pages.pageStarts
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (starts[mid] <= rowIndex) low = mid
    else high = mid - 1
  }
  return Math.max(0, Math.min(starts.length - 1, low))
}

/**
 * 计算节点在当前折叠状态下的逻辑行下标（0 起）；节点位于已折叠祖先内时返回 -1。
 * 用于分页定位与展开 / 折叠后的窗口保持，不创建任何行对象。
 */
export function rowIndexById(
  source: JsonSource,
  collapsed: ReadonlySet<number>,
  id: number,
  memo?: Map<number, number>
): number {
  if (!Number.isInteger(id) || id < 0 || id >= source.nodes.length) return -1
  if (id === source.root) return 0
  const chain: JsonNode[] = []
  let current: JsonNode | undefined = source.nodes[id]
  while (current && current.parent >= 0) {
    chain.push(current)
    current = source.nodes[current.parent]
  }
  if (!current) return -1
  const cache = memo ?? new Map<number, number>()
  let index = 0
  for (let i = chain.length - 1; i >= 0; i--) {
    const child = chain[i]
    const parent = source.nodes[child.parent]
    if (collapsed.has(parent.id)) return -1
    index += 1
    for (let j = 0; j < child.index; j++) {
      index += visibleSize(source, collapsed, parent.children[j], cache)
    }
  }
  return index
}

/**
 * 生成当前分页窗口内的可见行（最多 maxRendered 行）。
 * 页面切片只覆盖 [rangeStart, rangeEnd) 的逻辑行：超出窗口时在其上方 / 下方插入 more 边界提示行，
 * 其 id 分别为 -1 / -2。未超预算时不分页、不插入提示行。
 */
export function buildTreeRows(
  source: JsonSource,
  collapsed: ReadonlySet<number>,
  maxRendered: number,
  page = 0,
  options: TreePageOptions = {}
): TreeRowsResult {
  const budget = Math.max(1, Math.floor(maxRendered))
  const pages = computeTreePages(source, collapsed, budget, options)
  const total = pages.total
  const pageCount = pages.paginated ? pages.pageStarts.length : 1
  const requested = Number.isFinite(page) ? Math.floor(page) : 0
  const current = Math.max(0, Math.min(pageCount - 1, requested))
  const rangeStart = pages.paginated ? pages.pageStarts[current] : 0
  const rangeEnd = pages.paginated
    ? current + 1 < pageCount
      ? pages.pageStarts[current + 1]
      : total
    : total
  const showGaps = pages.paginated && budget >= TREE_PAGE_GAP_ROWS + 1
  const rows: TreeRow[] = []
  if (showGaps && rangeStart > 0) {
    rows.push({ id: -1, depth: 0, kind: 'more', last: true, limited: true, hidden: rangeStart, gap: 'above' })
  }

  // 只遍历覆盖窗口的行；完全位于窗口之前的子树用 visibleSize 直接跳过（不创建行对象）
  const memo = new Map<number, number>()
  let index = 0
  let done = false
  const visit = (id: number, last: boolean): void => {
    if (done) return
    if (index >= rangeEnd) {
      done = true
      return
    }
    const node = source.nodes[id]
    const container = isContainer(node)
    const leaves = !container || collapsed.has(id)
    if (leaves) {
      if (index >= rangeStart) {
        rows.push({
          id,
          depth: node.depth,
          kind: !container ? 'leaf' : 'collapsed',
          last,
          limited: false
        })
      }
      index++
      return
    }
    const size = visibleSize(source, collapsed, id, memo)
    if (index + size <= rangeStart) {
      index += size
      return
    }
    if (index >= rangeStart) rows.push({ id, depth: node.depth, kind: 'open', last, limited: false })
    index++
    for (let i = 0; i < node.children.length && !done; i++) {
      visit(node.children[i], i === node.count - 1)
    }
    if (!done && index < rangeEnd) {
      if (index >= rangeStart) rows.push({ id, depth: node.depth, kind: 'close', last, limited: false })
      index++
    }
  }
  visit(source.root, true)

  if (showGaps && rangeEnd < total) {
    rows.push({
      id: -2,
      depth: 0,
      kind: 'more',
      last: true,
      limited: true,
      hidden: total - rangeEnd,
      gap: 'below'
    })
  }
  const hiddenAbove = rangeStart
  const hiddenBelow = total - rangeEnd
  return {
    rows,
    rendered: rows.length,
    total,
    page: current,
    pageCount,
    rangeStart,
    rangeEnd,
    hiddenAbove,
    hiddenBelow,
    hidden: hiddenAbove + hiddenBelow,
    paginated: pages.paginated,
    tokenChars: pages.pageCosts[current] ?? 0
  }
}

/** 默认折叠 depth >= defaultDepth 的容器；默认仅展开根及第一层子容器（两层） */
export function defaultCollapsed(source: JsonSource, defaultDepth: number): Set<number> {
  const set = new Set<number>()
  for (const node of source.nodes) {
    if (isContainer(node) && node.depth >= defaultDepth) set.add(node.id)
  }
  return set
}

/** 全部容器 id（全部折叠用） */
export function allContainers(source: JsonSource): number[] {
  const ids: number[] = []
  for (const node of source.nodes) if (isContainer(node)) ids.push(node.id)
  return ids
}

/**
 * 查看器的渲染限制（与解析限制 / 字段显示预算配合，依据本机 Chrome 基准）：
 * - maxRenderedRows：同时渲染的树行数硬上限（含分页上下边界提示行）。本机 Chrome 实测 2 000 行约需
 *   150–190 ms、约 1.25 万个 DOM 元素，1 000 行约需 80–100 ms、约 6 千个 DOM 元素；选 1 000 行留出
 *   低端设备余量。超限或累计 token 预览字符超预算时按双预算动态分页：每页最多 998 行内容 + 2 条边界提示；
 *   未超预算时保持原样单页展示；
 * - rawHighlightChars：Raw 模式做词法高亮的文本长度上限；
 * - rawHighlightTokens：Raw 词法高亮最多生成的 token / span 数（含空白 token），防止高 token 密度的
 *   十万字符响应生成数万个 DOM 节点（基准中 19.9 万字符 / 约 7.6 万 token）；
 * - rawPreviewChars：Raw 模式直接高亮的文本长度上限；超过后改为按 TEXT_SEGMENT_CHARS 分段纯文本阅读，
 *   复制仍为完整原文。
 */
export const VIEWER_LIMITS = {
  maxRenderedRows: 1000,
  rawHighlightChars: 100_000,
  rawHighlightTokens: 8_000,
  rawPreviewChars: 100_000
} as const

/** 默认展开层级：根及其直接子级展开（depth < 2） */
export const DEFAULT_EXPAND_DEPTH = 2

/** 字节数的紧凑展示（B / KB / MB） */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
