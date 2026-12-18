// JSON 词法高亮（零依赖，供示例展示与调试响应 Raw 模式共用）。
//
// - 仅对合法 JSON 做高亮（先用浏览器内置 JSON.parse 做语法校验，解析结果不用于展示），
//   其余内容返回 null，由调用方按纯文本展示；
// - 逐 token 切分时先跳过并保留空白，保证多行 / 缩进 JSON 的每个 token 与空白都完整保留
//   （渲染后的文本内容必须与原文逐字一致，仅着色不同）；
// - 调用方以文本节点渲染 token（不使用 v-html / innerHTML），不存在 HTML 注入风险。

export type JsonTokenType = 'key' | 'str' | 'num' | 'bool' | 'null' | 'punct'

export interface JsonToken {
  type: JsonTokenType
  value: string
}

// 粘性正则：任一分支都不匹配空白，空白由 WS_RE 单独跳过
const JSON_TOKEN_RE = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false)|(null)|([{}\[\],:])|([^\s{}\[\],:]+)/y
const WS_RE = /\s+/y

export interface JsonTokenizeOptions {
  /**
   * 保留输入首尾空白（默认 false，与原有 SchemaExample 的显示行为一致：首尾空白不参与着色）。
   * Raw 响应查看必须开启，保证 token 拼接结果与输入文本逐字一致、不裁剪任何数据。
   */
  preserveWhitespace?: boolean
  /**
   * 最多允许的 token（含空白）数量；超过后立即停止并返回 null（调用方降级为纯文本）。
   * Raw 模式用它限制语法高亮生成的 DOM span 数量，不依赖字符长度这一单一指标。
   */
  maxTokens?: number
}

export function tokenizeJson(text: string, options: JsonTokenizeOptions = {}): JsonToken[] | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    JSON.parse(trimmed)
  } catch {
    return null
  }
  // 校验只证明内容语法合法；着色与输出一律基于原文（或兼容旧行为的 trim 结果），
  // 不使用 JSON.parse 的返回值，因此数字 / 字符串 token 不会被改写。
  const source = options.preserveWhitespace ? text : trimmed
  const maxTokens = options.maxTokens && options.maxTokens > 0 ? Math.floor(options.maxTokens) : Infinity
  const tokens: JsonToken[] = []
  let overflow = false
  const add = (type: JsonTokenType, value: string) => {
    if (tokens.length >= maxTokens) {
      overflow = true
      return
    }
    tokens.push({ type, value })
  }
  const pushWhitespace = (start: number, end: number) => {
    if (end > start) add('punct', source.slice(start, end))
  }
  let m: RegExpExecArray | null
  let pos = 0
  while (pos < source.length) {
    if (overflow) break
    // 跳过并保留 token 之间的空白（含换行与缩进）
    WS_RE.lastIndex = pos
    const ws = WS_RE.exec(source)
    if (ws) {
      pushWhitespace(pos, WS_RE.lastIndex)
      pos = WS_RE.lastIndex
    }
    if (overflow || pos >= source.length) break
    JSON_TOKEN_RE.lastIndex = pos
    m = JSON_TOKEN_RE.exec(source)
    if (!m) break
    const [full, str, colon, num, bool, nul, punct, other] = m
    if (str !== undefined) add(colon ? 'key' : 'str', str)
    else if (num !== undefined) add('num', num)
    else if (bool !== undefined) add('bool', bool)
    else if (nul !== undefined) add('null', nul)
    else if (punct !== undefined) add('punct', punct)
    else add('punct', other ?? full)
    if (colon) add('punct', colon)
    if (JSON_TOKEN_RE.lastIndex <= pos) break
    pos = JSON_TOKEN_RE.lastIndex
  }
  return overflow ? null : tokens
}

/** 去掉空白 token 后的 token 序列（供“格式化前后 token 一致”测试使用） */
export function significantTokens(text: string): JsonToken[] | null {
  const tokens = tokenizeJson(text)
  return tokens ? tokens.filter((tk) => tk.value.trim() !== '') : null
}
