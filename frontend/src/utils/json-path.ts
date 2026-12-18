// JSON 节点位置展示（仅用于说明节点在响应中的路径，不是节点身份，也不提供 JSONPath 查询）：
// - 数组下标使用 `[n]`；
// - 可安全点号访问的属性使用 `.name`；
// - 其他属性使用带 JSON 字符串转义的括号形式，例如 `["user.name"]`。
// - 每段与总长度均受控，避免超长键 / 深层嵌套生成无界路径文本。
import type { JsonSource } from './json-source'
import { previewText } from './json-display'

const DOT_KEY_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const PATH_SEGMENT_CHARS = 80
const PATH_TOTAL_CHARS = 260

/**
 * 生成节点的紧凑展示路径；根为 `$`。
 * 返回文本只用于位置说明：节点仍以自增 id 作为唯一身份，重复键不会合并或改变路径语义。
 */
export function formatNodePath(source: JsonSource, id: number): string {
  if (!Number.isInteger(id) || id < 0 || id >= source.nodes.length) return '$'
  const chain = []
  let node = source.nodes[id]
  while (node && node.parent >= 0) {
    chain.push(node)
    node = source.nodes[node.parent]
  }
  if (!node) return '$'
  chain.reverse()
  let path = '$'
  for (const child of chain) {
    const parent = source.nodes[child.parent]
    let segment: string
    if (parent.kind === 'array') {
      segment = `[${child.index}]`
    } else {
      const key = child.key ?? ''
      segment = DOT_KEY_RE.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`
    }
    // previewText 会在截断时追加省略号，预留 1 个码元保证包含省略号的最终长度不超上限
    const candidate = path + previewText(segment, PATH_SEGMENT_CHARS - 1)
    if (candidate.length > PATH_TOTAL_CHARS) return previewText(candidate, PATH_TOTAL_CHARS - 1)
    path = candidate
  }
  return path
}

export const PATH_LIMITS = {
  segmentChars: PATH_SEGMENT_CHARS,
  totalChars: PATH_TOTAL_CHARS
} as const
