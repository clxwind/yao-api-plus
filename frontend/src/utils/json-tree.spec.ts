/**
 * JSON 树逻辑行与分页窗口：
 * - 默认两层展开、逐层折叠；节点以唯一 id 标识重复键 / 特殊键；
 * - 未超预算时保持单页（视觉不变）；超限时按「最大行数 + 累计 token 预览字符」双预算动态分页，
 *   页间不遗漏、不重复；每页渲染行数（含边界提示行）严格不超过预算，字符成本不超过预算；
 * - 首尾页、越界页码、展开 / 折叠后的页码定位、末尾节点可达性。
 */
import { describe, expect, it } from 'vitest'
import { parseJsonSource, type JsonSource } from './json-source'
import {
  DEFAULT_EXPAND_DEPTH,
  TREE_PAGE_GAP_ROWS,
  VIEWER_LIMITS,
  allContainers,
  buildTreeRows,
  computeTreePages,
  defaultCollapsed,
  formatBytes,
  isContainer,
  pageIndexForRow,
  rowIndexById,
  totalVisibleSize,
  visibleSize
} from './json-tree'

function parseOk(text: string): JsonSource {
  const r = parseJsonSource(text)
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`)
  return r.source
}

function contentRows(source: JsonSource, collapsed: ReadonlySet<number>, maxRendered: number, page: number) {
  return buildTreeRows(source, collapsed, maxRendered, page).rows.filter((row) => row.kind !== 'more')
}

function rowSignature(rows: ReturnType<typeof contentRows>): string[] {
  return rows.map((r) => `${r.kind}:${r.id}:${r.depth}:${r.last}`)
}

/** 逐页收集内容行（去掉边界提示行），用于验证页间不丢失 / 不重复 */
function collectAllPages(source: JsonSource, collapsed: ReadonlySet<number>, maxRendered: number) {
  const layout = computeTreePages(source, collapsed, maxRendered)
  const pageCount = layout.paginated ? layout.pageStarts.length : 1
  const all = []
  for (let page = 0; page < pageCount; page++) {
    const result = buildTreeRows(source, collapsed, maxRendered, page)
    all.push(...contentRows(source, collapsed, maxRendered, page))
    expect(result.page).toBe(page)
    expect(result.rendered).toBeLessThanOrEqual(maxRendered)
    expect(result.rows.length).toBe(result.rendered)
    if (result.paginated) expect(result.tokenChars).toBeLessThanOrEqual(layout.maxChars)
  }
  return all
}

describe('json-tree · 默认展开与节点身份', () => {
  it('默认折叠 depth >= 2 的容器，即根与第一层子容器展开（两层）', () => {
    const source = parseOk('{"a":{"b":{"c":1}},"d":[[1]]}')
    const collapsed = defaultCollapsed(source, DEFAULT_EXPAND_DEPTH)
    const root = source.nodes[source.root]
    const a = source.nodes[root.children[0]]
    const b = source.nodes[a.children[0]]
    const d = source.nodes[root.children[1]]
    expect(collapsed.has(root.id)).toBe(false)
    expect(collapsed.has(a.id)).toBe(false)
    expect(collapsed.has(b.id)).toBe(true)
    // d 是 depth=1 的数组（展开）；d 内 depth=2 的数组才折叠
    expect(collapsed.has(d.id)).toBe(false)
    expect(collapsed.has(d.children[0])).toBe(true)
    expect([...collapsed].every((id) => isContainer(source.nodes[id]))).toBe(true)
  })

  it('每层容器折叠后只占 1 行，展开后按先序生成 open / 子行 / close', () => {
    const source = parseOk('{"a":{"b":[1,2]},"c":[]}')
    const collapsed = defaultCollapsed(source, DEFAULT_EXPAND_DEPTH)
    const result = buildTreeRows(source, collapsed, 1000)
    expect(result.paginated).toBe(false)
    expect(result.rows.map((r) => r.kind)).toEqual(['open', 'open', 'collapsed', 'close', 'open', 'close', 'close'])
    expect(result.rendered).toBe(7)
    expect(result.total).toBe(7)
    expect(result.rangeStart).toBe(0)
    expect(result.rangeEnd).toBe(7)

    // 展开数组 b → 新增 [open, leaf, leaf, close]
    const b = source.nodes[source.nodes[source.nodes[source.root].children[0]].children[0]]
    const expanded = new Set(collapsed)
    expanded.delete(b.id)
    const more = buildTreeRows(source, expanded, 1000)
    expect(more.rows.map((r) => r.kind)).toEqual(['open', 'open', 'open', 'leaf', 'leaf', 'close', 'close', 'open', 'close', 'close'])
    expect(visibleSize(source, expanded, source.root)).toBe(10)
    expect(totalVisibleSize(source, expanded)).toBe(10)
  })

  it('重复键、空键与转义键分别展示，行 id 与节点身份不碰撞', () => {
    const source = parseOk('{"a":1,"\\u0061":2,"":3,"":4,"a\\u0000b":5}')
    const collapsed = new Set<number>()
    const result = buildTreeRows(source, collapsed, 1000)
    const leafIds = result.rows.filter((r) => r.kind === 'leaf').map((r) => r.id)
    expect(leafIds).toHaveLength(5)
    expect(new Set(leafIds).size).toBe(5)
    const open = result.rows.find((r) => r.kind === 'open')!
    const close = result.rows.find((r) => r.kind === 'close')!
    expect(open.id).toBe(source.root)
    expect(close.id).toBe(source.root)
    // 每个节点都有可定位的逻辑行；前一个重复键与后一个重复键各自独立
    expect(rowIndexById(source, collapsed, leafIds[0])).not.toBe(rowIndexById(source, collapsed, leafIds[1]))
  })

  it('last 标记与成员顺序一致，决定逗号渲染', () => {
    const source = parseOk('{"a":1,"b":[2,3]}')
    const rows = buildTreeRows(source, new Set(), 1000).rows
    expect(rows.map((r) => [r.kind, r.last])).toEqual([
      ['open', true],
      ['leaf', false],
      ['open', true],
      ['leaf', false],
      ['leaf', true],
      ['close', true],
      ['close', true]
    ])
  })

  it('空容器默认展开为 open / close；allContainers 包含所有对象 / 数组', () => {
    const source = parseOk('{"a":{},"b":[]}')
    const collapsed = new Set<number>()
    const result = buildTreeRows(source, collapsed, 100)
    expect(result.rows.filter((r) => r.kind === 'open').length).toBe(3)
    expect(result.rows.filter((r) => r.kind === 'close').length).toBe(3)
    expect(allContainers(source)).toEqual([0, 1, 2])
    const allCollapsed = new Set(allContainers(source))
    const collapsedRows = buildTreeRows(source, allCollapsed, 100)
    expect(collapsedRows.rows.map((r) => r.kind)).toEqual(['collapsed'])
    expect(collapsedRows.total).toBe(1)
  })
})

describe('json-tree · 逻辑行窗口分页', () => {
  const array = parseOk('[1,2,3,4,5]')
  const expanded = new Set<number>()

  it('未超预算时保持单页：不显示边界行，范围覆盖全部逻辑行', () => {
    const total = totalVisibleSize(array, expanded)
    expect(total).toBe(7)
    const result = buildTreeRows(array, expanded, 7)
    expect(result).toMatchObject({
      rendered: 7,
      total: 7,
      hidden: 0,
      paginated: false,
      page: 0,
      pageCount: 1,
      rangeStart: 0,
      rangeEnd: 7
    })
    expect(result.rows.some((r) => r.kind === 'more')).toBe(false)
    // 视觉细节保持不变：原有 7 种顺序与 open / close 配对
    expect(result.rows.map((r) => r.kind)).toEqual(['open', 'leaf', 'leaf', 'leaf', 'leaf', 'leaf', 'close'])
  })

  it('分页布局预留下上边界行预算：总行数刚好超限即分页，每页最多 maxRendered 行', () => {
    const layout = computeTreePages(array, expanded, 5)
    expect(layout).toMatchObject({
      paginated: true,
      pageStarts: [0, 3, 6],
      contentRowLimit: 5 - TREE_PAGE_GAP_ROWS
    })
    const r0 = buildTreeRows(array, expanded, 5, 0)
    expect(r0.rangeStart).toBe(0)
    expect(r0.rangeEnd).toBe(3)
    expect(r0.rows.map((r) => r.kind)).toEqual(['open', 'leaf', 'leaf', 'more'])
    expect(r0.rows[3]).toMatchObject({ id: -2, gap: 'below', hidden: 4, limited: true })
    expect(r0.rendered).toBe(4)
    const r1 = buildTreeRows(array, expanded, 5, 1)
    expect(r1.rows.map((r) => r.kind)).toEqual(['more', 'leaf', 'leaf', 'leaf', 'more'])
    expect(r1.rows[0]).toMatchObject({ id: -1, gap: 'above', hidden: 3 })
    expect(r1.rows[4]).toMatchObject({ id: -2, gap: 'below', hidden: 1 })
    expect(r1.rendered).toBe(5)
    const r2 = buildTreeRows(array, expanded, 5, 2)
    expect(r2.rows.map((r) => r.kind)).toEqual(['more', 'close'])
    expect(r2.rows[0]).toMatchObject({ id: -1, gap: 'above', hidden: 6 })
    expect(r2.rendered).toBe(2)
    expect(r2.hidden).toBe(6)
  })

  it('各页内容行拼接后与完整逻辑行完全一致：不丢失、不重复、顺序不变', () => {
    const source = parseOk('{"a":[1,2,3],"b":{"c":[4,5],"d":{}},"e":null}')
    const collapsed = new Set<number>()
    const full = buildTreeRows(source, collapsed, 100_000).rows
    for (const budget of [3, 4, 5, 7, 10, 20, 100]) {
      const pages = collectAllPages(source, collapsed, budget)
      expect(rowSignature(pages)).toEqual(rowSignature(full))
    }
  })

  it('越界与负页码被钳制到首尾页；预算很小时不显示边界行但仍不超过预算', () => {
    expect(buildTreeRows(array, expanded, 5, -3).page).toBe(0)
    expect(buildTreeRows(array, expanded, 5, 99).page).toBe(2)
    expect(buildTreeRows(array, expanded, 5, 99).rangeEnd).toBe(7)
    // budget < 3 时不预留边界行，仅靠分页控件展示范围，行数仍严格受限
    const tiny = buildTreeRows(array, expanded, 2, 0)
    expect(tiny.paginated).toBe(true)
    expect(tiny.rendered).toBeLessThanOrEqual(2)
    expect(tiny.rows.some((r) => r.kind === 'more')).toBe(false)
    const all = collectAllPages(array, expanded, 2)
    expect(rowSignature(all)).toEqual(rowSignature(buildTreeRows(array, expanded, 100).rows))
    // 预算 1 时每页 1 行
    expect(buildTreeRows(array, expanded, 1, 6).rendered).toBe(1)
    expect(buildTreeRows(array, expanded, 1, 6).rangeStart).toBe(6)
  })

  it('pageIndexForRow 与 rowIndexById：展开 / 折叠后按操作节点所在页定位', () => {
    const source = parseOk('[0,1,2,3,4,5,6,7,8,9]')
    const collapsed = new Set<number>()
    const fullRows = buildTreeRows(source, collapsed, 1000).rows
    // 所有叶节点的 rowIndexById 与完整行列表中的下标一致
    const leaves = source.nodes.filter((n) => n.kind !== 'object' && n.kind !== 'array')
    for (const leaf of leaves) {
      const expectIndex = fullRows.findIndex((r) => r.id === leaf.id)
      expect(rowIndexById(source, collapsed, leaf.id)).toBe(expectIndex)
    }
    expect(rowIndexById(source, collapsed, source.root)).toBe(0)
    // 折叠根后，子节点不可见
    expect(rowIndexById(source, new Set([source.root]), leaves[0].id)).toBe(-1)
    expect(rowIndexById(source, collapsed, -1)).toBe(-1)
    // 总 13 行，预算 10 → 每页 8 行；行 8 属于第 1 页，末行属于第 1 页
    expect(computeTreePages(source, collapsed, 10).pageStarts).toEqual([0, 8])
    expect(pageIndexForRow(source, collapsed, 10, 0)).toBe(0)
    expect(pageIndexForRow(source, collapsed, 10, 7)).toBe(0)
    expect(pageIndexForRow(source, collapsed, 10, 8)).toBe(1)
    expect(pageIndexForRow(source, collapsed, 10, 12)).toBe(1)
    expect(pageIndexForRow(source, collapsed, 10, 999)).toBe(1)
  })

  it('展开 / 折叠节点后，节点的逻辑行仍在该节点所在页（必要时页码随总行数变化）', () => {
    const source = parseOk('{"a":[1,2,3,4,5,6,7,8,9,10],"b":1}')
    const collapsed = new Set<number>([source.nodes[source.root].children[0]])
    // 根 open(0), a collapsed(1), b leaf(2), close(3) = 4 行
    expect(totalVisibleSize(source, collapsed)).toBe(4)
    const a = source.nodes[source.root].children[0]
    expect(rowIndexById(source, collapsed, a)).toBe(1)
    // 展开 a 后总行数 4 - 1 + (2 + 10) = 15；预算 8 → 每页 6 行
    const expanded = new Set<number>()
    expect(totalVisibleSize(source, expanded)).toBe(15)
    const expandedPages = computeTreePages(source, expanded, 8)
    expect(expandedPages.pageStarts).toEqual([0, 6, 12])
    expect(rowIndexById(source, expanded, a)).toBe(1)
    expect(pageIndexForRow(source, expanded, 8, 1)).toBe(0)
    // 末页覆盖末尾叶节点与 close
    const last = buildTreeRows(source, expanded, 8, expandedPages.pageStarts.length - 1)
    expect(last.rangeEnd).toBe(15)
    expect(last.rows.some((r) => r.id === source.root && r.kind === 'close')).toBe(true)
  })

  it('5,000 个数字的扁平数组：末页可访问最后一个值', () => {
    const text = `[${Array.from({ length: 5000 }, (_, i) => i).join(',')}]`
    const source = parseOk(text)
    const collapsed = new Set<number>()
    const total = totalVisibleSize(source, collapsed)
    expect(total).toBe(5002)
    const layout = computeTreePages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    expect(layout.pageStarts.length).toBeGreaterThan(1)
    const last = buildTreeRows(source, collapsed, VIEWER_LIMITS.maxRenderedRows, layout.pageStarts.length - 1)
    expect(last.rendered).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    const lastValueId = source.nodes[source.root].children[4999]
    expect(source.nodes[lastValueId].raw).toBe('4999')
    expect(last.rows.some((r) => r.kind === 'leaf' && r.id === lastValueId)).toBe(true)
    // 全部页覆盖完整逻辑行（含最后的 close）
    const all = collectAllPages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    expect(all).toHaveLength(total)
    expect(all[all.length - 1]).toMatchObject({ kind: 'close', id: source.root })
    expect(all[all.length - 2]).toMatchObject({ kind: 'leaf', id: lastValueId })
  })

  it('5,000 个属性的扁平对象：末页可访问最后一个属性', () => {
    const text = `{${Array.from({ length: 5000 }, (_, i) => `"k${i}":${i}`).join(',')}}`
    const source = parseOk(text)
    const collapsed = new Set<number>()
    const total = totalVisibleSize(source, collapsed)
    expect(total).toBe(5002)
    const layout = computeTreePages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    const last = buildTreeRows(source, collapsed, VIEWER_LIMITS.maxRenderedRows, layout.pageStarts.length - 1)
    const lastChild = source.nodes[source.root].children[4999]
    expect(source.nodes[lastChild].key).toBe('k4999')
    expect(last.rows.some((r) => r.kind === 'leaf' && r.id === lastChild)).toBe(true)
    const all = collectAllPages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    expect(all).toHaveLength(total)
    expect(all[all.length - 2].id).toBe(lastChild)
  })

  it('5,000 个对象的数组：末页可访问末尾对象及其子字段', () => {
    const text = `[${Array.from({ length: 5000 }, (_, i) => `{"id":${i},"name":"item-${i}","tail":${i}}`).join(',')}]`
    const source = parseOk(text)
    const collapsed = new Set<number>()
    const total = totalVisibleSize(source, collapsed)
    const layout = computeTreePages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    expect(layout.pageStarts.length).toBeGreaterThan(1)
    const last = buildTreeRows(source, collapsed, VIEWER_LIMITS.maxRenderedRows, layout.pageStarts.length - 1)
    // 最后一个对象最后一个子字段（tail）在末页，且其所属对象也在末页可见（展开状态）
    const lastLeafId = source.nodes.length - 1
    const lastLeaf = source.nodes[lastLeafId]
    expect(lastLeaf.key).toBe('tail')
    expect(last.rows.some((r) => r.kind === 'leaf' && r.id === lastLeafId)).toBe(true)
    const lastObjectId = lastLeaf.parent
    expect(last.rows.some((r) => r.kind === 'open' && r.id === lastObjectId)).toBe(true)
    const all = collectAllPages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    expect(all).toHaveLength(total)
    // 末尾依次为：最后一个对象的 tail 子字段、对象 close、根 close
    expect(all[all.length - 3].id).toBe(lastLeafId)
    expect(all[all.length - 1]).toMatchObject({ kind: 'close', id: source.root })
  })

  it('大数组末页构建仍受预算保护且耗时可控', () => {
    const text = `[${Array.from({ length: 49_000 }, (_, i) => i % 10).join(',')}]`
    const source = parseOk(text)
    const collapsed = new Set<number>()
    const layout = computeTreePages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    const started = performance.now()
    const last = buildTreeRows(source, collapsed, VIEWER_LIMITS.maxRenderedRows, layout.pageStarts.length - 1)
    const elapsed = performance.now() - started
    expect(last.rendered).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    expect(last.rangeEnd).toBe(49_002)
    expect(last.rows[last.rows.length - 2]).toMatchObject({ kind: 'leaf', id: source.nodes[source.root].children[48_999] })
    expect(elapsed).toBeLessThan(1000) // 宽松上界，仅防数量级退化
  })

  it('双预算：行数远未超限时，累计 token 字符预算也会结束当前页并重新分配', () => {
    // 10 个字符串值，每个原始 token 22 字符（20 个 x + 引号）
    const source = parseOk(`[${Array.from({ length: 10 }, () => JSON.stringify('x'.repeat(20))).join(',')}]`)
    const collapsed = new Set<number>()
    const pages = computeTreePages(source, collapsed, 100, { maxChars: 50, perFieldChars: 160 })
    expect(pages.paginated).toBe(true)
    expect(pages.pageStarts).toEqual([0, 3, 5, 7, 9])
    expect(pages.pageCosts).toEqual([44, 44, 44, 44, 44])
    expect(pages.pageCosts.every((cost) => cost <= 50)).toBe(true)
    // 每页行数都被字符预算提前截断，而不是等到 100 行上限
    for (let page = 0; page < pages.pageStarts.length; page++) {
      const r = buildTreeRows(source, collapsed, 100, page, { maxChars: 50, perFieldChars: 160 })
      expect(r.rendered).toBeLessThanOrEqual(100)
      expect(r.tokenChars).toBeLessThanOrEqual(50)
      expect(r.rendered).toBeLessThan(100)
    }
    // 页间仍然完整覆盖所有逻辑行
    const all = []
    for (let page = 0; page < pages.pageStarts.length; page++) {
      all.push(...buildTreeRows(source, collapsed, 100, page, { maxChars: 50 }).rows.filter((r) => r.kind !== 'more'))
    }
    expect(rowSignature(all)).toEqual(rowSignature(buildTreeRows(source, collapsed, 1000).rows))
    // 页码定位依据动态页边界
    expect(pageIndexForRow(source, collapsed, 100, 0, { maxChars: 50 })).toBe(0)
    expect(pageIndexForRow(source, collapsed, 100, 2, { maxChars: 50 })).toBe(0)
    expect(pageIndexForRow(source, collapsed, 100, 3, { maxChars: 50 })).toBe(1)
    expect(pageIndexForRow(source, collapsed, 100, 8, { maxChars: 50 })).toBe(3)
    expect(pageIndexForRow(source, collapsed, 100, 9, { maxChars: 50 })).toBe(4)
  })

  it('双预算同时生效：每页内容行数 ≤ maxRendered - 边界行 且 token 成本 ≤ maxChars', () => {
    const source = parseOk(`[${Array.from({ length: 10 }, () => JSON.stringify('x'.repeat(20))).join(',')}]`)
    const collapsed = new Set<number>()
    const pages = computeTreePages(source, collapsed, 5, { maxChars: 70, perFieldChars: 160 })
    expect(pages.paginated).toBe(true)
    expect(pages.contentRowLimit).toBe(5 - TREE_PAGE_GAP_ROWS)
    for (let page = 0; page < pages.pageStarts.length; page++) {
      const r = buildTreeRows(source, collapsed, 5, page, { maxChars: 70 })
      const content = r.rows.filter((row) => row.kind !== 'more').length
      expect(content).toBeLessThanOrEqual(5 - TREE_PAGE_GAP_ROWS)
      expect(r.rendered).toBeLessThanOrEqual(5)
      expect(r.tokenChars).toBeLessThanOrEqual(70)
    }
  })

  it('5,000 × 150 字符字段按 token 预算分页：每页 token 成本不超过 24,000，页数按实际成本得出', () => {
    const value = 'v'.repeat(150)
    const raw = `[${Array.from({ length: 5000 }, () => JSON.stringify(value)).join(',')}]`
    const source = parseOk(raw)
    const collapsed = new Set<number>()
    const pages = computeTreePages(source, collapsed, VIEWER_LIMITS.maxRenderedRows)
    expect(pages.paginated).toBe(true)
    // 每页最多 floor(24000 / 152) = 157 个字段；首页含根 open（成本 0）
    expect(pages.pageStarts[1]).toBe(158)
    expect(pages.pageCosts.every((cost) => cost <= 24_000)).toBe(true)
    expect(pages.pageStarts.length).toBe(32)
    const first = buildTreeRows(source, collapsed, VIEWER_LIMITS.maxRenderedRows, 0)
    expect(first.rangeStart).toBe(0)
    expect(first.rangeEnd).toBe(158)
    expect(first.rendered).toBeLessThanOrEqual(VIEWER_LIMITS.maxRenderedRows)
    expect(first.tokenChars).toBe(157 * 152)
    const last = buildTreeRows(source, collapsed, VIEWER_LIMITS.maxRenderedRows, pages.pageStarts.length - 1)
    expect(last.rangeEnd).toBe(5002)
    expect(last.tokenChars).toBeLessThanOrEqual(24_000)
  })
})

describe('json-tree · 默认阈值与 formatBytes', () => {
  it('默认查看器阈值保守：1000 行 / 10 万高亮字符 / 8000 高亮 token / 10 万预览字符', () => {
    expect(VIEWER_LIMITS).toEqual({
      maxRenderedRows: 1000,
      rawHighlightChars: 100_000,
      rawHighlightTokens: 8_000,
      rawPreviewChars: 100_000
    })
  })

  it('B / KB / MB 紧凑展示', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1023)).toBe('1023 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB')
  })
})
