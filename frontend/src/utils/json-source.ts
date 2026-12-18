// 无损 JSON 源码解析：以原始文本为唯一事实来源，保留数字 / 字符串 token、对象成员顺序与重复键。
//
// - 严格按 RFC 8259 扫描原文：数字不做 Number 转换（原样保留 `9007199254740993`、`-0`、`1E+2` 等），
//   字符串保留原始 token（含引号与转义形式），解码值仅用于键名与悬停提示；
// - 节点以原文偏移量引用 token（start / end），不为深层节点复制子树原文；
// - 节点以自增 id 标识，重复键、特殊字符键的节点身份互不碰撞；
// - 语法错误与资源限制（文本长度 / 节点数 / 嵌套深度）分别报告；
// - 不使用 eval / new Function，不依赖 Vue，可在纯函数环境单测。

export type JsonKind = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'

export interface JsonNode {
  /** 自增唯一标识（节点身份；展开状态以其为准） */
  id: number
  /** 父节点 id，根为 -1 */
  parent: number
  kind: JsonKind
  /** 嵌套深度（根为 0） */
  depth: number
  /** 在父节点中的序号（根为 -1） */
  index: number
  /** 对象成员：键的原始 token（含引号）与解码后的键名 */
  keyRaw?: string
  key?: string
  /** 成员在原文中的范围（对象成员含键；数组元素即值） */
  start: number
  end: number
  /** 值 token 范围：基本类型即 token 本身；容器为整个 {...} / [...] */
  valueStart: number
  valueEnd: number
  /** 基本类型的原始 token（字符串含引号；数字原样；布尔 / null 为字面量） */
  raw?: string
  /** 字符串的解码值（供悬停提示；键名直接用 key） */
  decoded?: string
  /** 容器的子节点 id（对象按成员出现顺序，重复键分别保留） */
  children: number[]
  /** 容器的子节点数量 */
  count: number
  /** 对象成员的键在同一对象中已出现过（不合并，低干扰提示） */
  duplicateKey?: boolean
}

export interface JsonSource {
  text: string
  nodes: JsonNode[]
  root: number
}

export type JsonFailureReason = 'invalid' | 'empty' | 'too-large' | 'too-deep' | 'too-many-nodes'

export interface JsonLimits {
  /** 参与解析的原文长度上限（字符数） */
  maxTextLength: number
  /** 解析节点总数上限 */
  maxNodes: number
  /** 嵌套层级上限（根值计第 1 层；节点 depth 从 0 开始，最大 depth 为 maxDepth - 1） */
  maxDepth: number
}

/**
 * 默认限制（依据 frontend/scripts/bench-json-viewer.ts 的本机基准：
 * 550 KB / 约 4.4 万节点约 13 ms，2 MiB 单字符串约 8 ms，4.9 万节点约 7 ms；
 * 节点 5 万内解析时间可控；深度 200 远超常见业务响应且远低于 JS 递归栈上限）。
 */
export const JSON_LIMITS: JsonLimits = {
  maxTextLength: 2 * 1024 * 1024,
  maxNodes: 50_000,
  maxDepth: 200
}

export type JsonParseResult =
  | { ok: true; source: JsonSource }
  | { ok: false; reason: JsonFailureReason; offset?: number }

class JsonError extends Error {
  constructor(
    public readonly reason: JsonFailureReason,
    public readonly offset: number
  ) {
    super(reason)
    this.name = 'JsonError'
  }
}

const NUMBER_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u'])

function isWs(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d
}

/** 仅含 JSON 空白（空格 / 制表 / 换行 / 回车）的文本 */
function isJsonWhitespaceOnly(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (!isWs(text.charCodeAt(i))) return false
  }
  return true
}

function isHex(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66)
}

/**
 * 解码一个已通过语法校验的 JSON 字符串 token（含首尾引号）。
 * 仅用于键名比较与悬停提示，展示仍然使用 raw；不借助 JSON.parse / eval，
 * 因此不依赖 JavaScript 对数字的转换，也不会丢失原始转义写法。
 */
function decodeString(raw: string): string {
  let out = ''
  for (let i = 1; i < raw.length - 1; ) {
    const code = raw.charCodeAt(i)
    if (code !== 0x5c) {
      let end = i + 1
      while (end < raw.length - 1 && raw.charCodeAt(end) !== 0x5c) end++
      out += raw.slice(i, end)
      i = end
      continue
    }
    const esc = raw[i + 1]
    switch (esc) {
      case '"':
        out += '"'
        i += 2
        break
      case '\\':
        out += '\\'
        i += 2
        break
      case '/':
        out += '/'
        i += 2
        break
      case 'b':
        out += '\b'
        i += 2
        break
      case 'f':
        out += '\f'
        i += 2
        break
      case 'n':
        out += '\n'
        i += 2
        break
      case 'r':
        out += '\r'
        i += 2
        break
      case 't':
        out += '\t'
        i += 2
        break
      case 'u': {
        // 4 位十六进制已由 scanString 校验；保留原始 UTF-16 码元（含未配对代理项）
        out += String.fromCharCode(Number.parseInt(raw.slice(i + 2, i + 6), 16))
        i += 6
        break
      }
      default:
        // 不可达：scanString 已拒绝所有未知转义；保底原样跳过以免死循环
        out += raw.slice(i, i + 2)
        i += 2
    }
  }
  return out
}

interface ParserCtx {
  text: string
  nodes: JsonNode[]
  limits: JsonLimits
}

class Parser {
  pos = 0
  constructor(private readonly ctx: ParserCtx) {}

  private fail(reason: JsonFailureReason, offset = this.pos): never {
    throw new JsonError(reason, offset)
  }

  skipWs(): void {
    const { text } = this.ctx
    while (this.pos < text.length && isWs(text.charCodeAt(this.pos))) this.pos++
  }

  private newNode(init: Omit<JsonNode, 'id' | 'children' | 'count'>): JsonNode {
    if (this.ctx.nodes.length >= this.ctx.limits.maxNodes) this.fail('too-many-nodes', this.pos)
    const node: JsonNode = { ...init, id: this.ctx.nodes.length, children: [], count: 0 }
    this.ctx.nodes.push(node)
    return node
  }

  /** 从 pos 扫描一个字符串 token（含引号），返回原始 token；非法转义 / 控制字符 → invalid */
  private scanString(): { raw: string; decoded: string } {
    const { text } = this.ctx
    const start = this.pos
    this.pos++ // 开头引号
    while (this.pos < text.length) {
      const code = text.charCodeAt(this.pos)
      if (code === 0x22) {
        this.pos++
        const raw = text.slice(start, this.pos)
        return { raw, decoded: decodeString(raw) }
      }
      if (code === 0x5c) {
        // 反斜杠转义：仅接受 " \ / b f n r t uXXXX
        const esc = text[this.pos + 1]
        if (esc === undefined || !ESCAPES.has(esc)) this.fail('invalid', this.pos)
        if (esc === 'u') {
          for (let i = 2; i < 6; i++) {
            if (!isHex(text.charCodeAt(this.pos + i))) this.fail('invalid', this.pos)
          }
          this.pos += 6
        } else {
          this.pos += 2
        }
        continue
      }
      if (code < 0x20) this.fail('invalid', this.pos) // 未转义的控制字符
      this.pos++
    }
    this.fail('invalid', start)
  }

  /** 从 pos 扫描数字 token，按 RFC 8259 数字语法校验并原样返回 */
  private scanNumber(): string {
    NUMBER_RE.lastIndex = this.pos
    const m = NUMBER_RE.exec(this.ctx.text)
    if (!m || m[0].length === 0) this.fail('invalid', this.pos)
    this.pos += m[0].length
    return m[0]
  }

  private scanLiteral(literal: string, kind: JsonKind, depth: number): JsonNode {
    if (!this.ctx.text.startsWith(literal, this.pos)) this.fail('invalid', this.pos)
    this.pos += literal.length
    return this.newNode({
      parent: -1,
      kind,
      depth,
      index: -1,
      start: this.pos - literal.length,
      end: this.pos,
      valueStart: this.pos - literal.length,
      valueEnd: this.pos,
      raw: literal
    })
  }

  /** 解析整个文档：根值后不得再有非空白字符 */
  parseDocument(): JsonSource {
    const root = this.parseValue(0)
    this.skipWs()
    if (this.pos !== this.ctx.text.length) this.fail('invalid', this.pos)
    return { text: this.ctx.text, nodes: this.ctx.nodes, root: root.id }
  }

  /** 解析一个值；parent / depth / index 由调用方补充 */
  parseValue(depth: number): JsonNode {
    // 根为第 1 层（depth 0）：depth 达到 maxDepth 时再嵌套就超过层级上限
    if (depth >= this.ctx.limits.maxDepth) this.fail('too-deep', this.pos)
    this.skipWs()
    if (this.pos >= this.ctx.text.length) this.fail('invalid', this.pos)
    const ch = this.ctx.text[this.pos]
    if (ch === '{') return this.parseObject(depth)
    if (ch === '[') return this.parseArray(depth)
    const start = this.pos
    if (ch === '"') {
      const { raw, decoded } = this.scanString()
      return this.newNode({
        parent: -1,
        kind: 'string',
        depth,
        index: -1,
        start,
        end: this.pos,
        valueStart: start,
        valueEnd: this.pos,
        raw,
        decoded
      })
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const raw = this.scanNumber()
      return this.newNode({
        parent: -1,
        kind: 'number',
        depth,
        index: -1,
        start,
        end: this.pos,
        valueStart: start,
        valueEnd: this.pos,
        raw
      })
    }
    if (ch === 't') return this.scanLiteral('true', 'boolean', depth)
    if (ch === 'f') return this.scanLiteral('false', 'boolean', depth)
    if (ch === 'n') return this.scanLiteral('null', 'null', depth)
    this.fail('invalid', this.pos)
  }

  private attach(node: JsonNode, parent: JsonNode, index: number, start: number, keyRaw?: string, key?: string): void {
    node.parent = parent.id
    node.index = index
    node.start = start
    if (keyRaw !== undefined) {
      node.keyRaw = keyRaw
      node.key = key
    }
    parent.children.push(node.id)
  }

  private parseObject(depth: number): JsonNode {
    const { text } = this.ctx
    const open = this.pos
    const node = this.newNode({
      parent: -1,
      kind: 'object',
      depth,
      index: -1,
      start: open,
      end: open,
      valueStart: open,
      valueEnd: open
    })
    this.pos++ // '{'
    this.skipWs()
    if (text[this.pos] === '}') {
      this.pos++
      node.end = this.pos
      node.valueEnd = this.pos
      return node
    }
    const seen = new Map<string, number>()
    for (;;) {
      this.skipWs()
      if (text[this.pos] !== '"') this.fail('invalid', this.pos)
      const memberStart = this.pos
      const key = this.scanString()
      this.skipWs()
      if (text[this.pos] !== ':') this.fail('invalid', this.pos)
      this.pos++
      const value = this.parseValue(depth + 1)
      this.attach(value, node, node.children.length, memberStart, key.raw, key.decoded)
      if (seen.has(key.decoded)) value.duplicateKey = true
      else seen.set(key.decoded, node.children.length - 1)
      this.skipWs()
      const ch = text[this.pos]
      if (ch === ',') {
        this.pos++
        continue
      }
      if (ch === '}') {
        this.pos++
        break
      }
      this.fail('invalid', this.pos)
    }
    node.count = node.children.length
    node.end = this.pos
    node.valueEnd = this.pos
    return node
  }

  private parseArray(depth: number): JsonNode {
    const { text } = this.ctx
    const open = this.pos
    const node = this.newNode({
      parent: -1,
      kind: 'array',
      depth,
      index: -1,
      start: open,
      end: open,
      valueStart: open,
      valueEnd: open
    })
    this.pos++ // '['
    this.skipWs()
    if (text[this.pos] === ']') {
      this.pos++
      node.end = this.pos
      node.valueEnd = this.pos
      return node
    }
    for (;;) {
      const value = this.parseValue(depth + 1)
      // 数组元素的范围从值 token 本身开始（不含前面的空白）；valueStart 已指向值起点
      this.attach(value, node, node.children.length, value.valueStart)
      this.skipWs()
      const ch = text[this.pos]
      if (ch === ',') {
        this.pos++
        continue
      }
      if (ch === ']') {
        this.pos++
        break
      }
      this.fail('invalid', this.pos)
    }
    node.count = node.children.length
    node.end = this.pos
    node.valueEnd = this.pos
    return node
  }
}

/**
 * 解析 JSON 文本为无损节点树。
 * - 空或仅空白的文本 → empty；
 * - 超过文本长度上限 → too-large（不扫描）；扫描过程中超过节点数 / 深度上限 → too-many-nodes / too-deep；
 * - 语法错误 → invalid（附偏移量），尾随非空白字符同样视为 invalid。
 */
export function parseJsonSource(text: string, limits: JsonLimits = JSON_LIMITS): JsonParseResult {
  if (!text) return { ok: false, reason: 'empty' }
  if (text.length > limits.maxTextLength) return { ok: false, reason: 'too-large' }
  const parser = new Parser({ text, nodes: [], limits })
  try {
    if (isJsonWhitespaceOnly(text)) return { ok: false, reason: 'empty' }
    return { ok: true, source: parser.parseDocument() }
  } catch (e) {
    if (e instanceof JsonError) return { ok: false, reason: e.reason, offset: e.offset }
    throw e
  }
}

/**
 * 仅调整空白 / 缩进的 JSON 格式化（ Pretty 打印）：
 * 数字与字符串 token 原样输出（不改变大整数、-0、指数或转义形式），对象成员顺序与重复键保持不变。
 * 解析失败或超出限制时返回失败，调用方须保留用户原始输入。
 */
export function formatJsonSource(
  text: string,
  limits: JsonLimits = JSON_LIMITS
): { ok: true; formatted: string } | { ok: false; reason: JsonFailureReason } {
  const result = parseJsonSource(text, limits)
  if (!result.ok) return { ok: false, reason: result.reason }
  const { nodes, root } = result.source
  const out: string[] = []
  const emit = (id: number, indent: string, keyPrefix: string): void => {
    const node = nodes[id]
    out.push(indent, keyPrefix)
    if (node.kind === 'object' || node.kind === 'array') {
      if (node.count === 0) {
        out.push(node.kind === 'object' ? '{}' : '[]')
        return
      }
      const open = node.kind === 'object' ? '{' : '['
      const close = node.kind === 'object' ? '}' : ']'
      out.push(open, '\n')
      node.children.forEach((childId, i) => {
        const child = nodes[childId]
        const prefix = node.kind === 'object' ? `${child.keyRaw}: ` : ''
        emit(childId, indent + '  ', prefix)
        if (i < node.count - 1) out.push(',')
        out.push('\n')
      })
      out.push(indent, close)
      return
    }
    out.push(node.raw ?? 'null')
  }
  emit(root, '', '')
  return { ok: true, formatted: out.join('') }
}
