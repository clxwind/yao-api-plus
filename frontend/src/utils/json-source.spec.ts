/**
 * 无损 JSON 解析与仅调整空白的格式化：
 * - 数字 / 字符串 token 原样保留（大整数、-0、指数、转义形式），对象成员顺序与重复键不合并；
 * - 节点以原文偏移量引用 token，节点 id 唯一；
 * - 语法错误与资源限制分别报告；格式化前后的有效 token 序列一致。
 */
import { describe, expect, it, vi } from 'vitest'
import { JSON_LIMITS, formatJsonSource, parseJsonSource, type JsonSource } from './json-source'
import { significantTokens, tokenizeJson } from './json-tokens'

function parseOk(text: string, limits = JSON_LIMITS): JsonSource {
  const r = parseJsonSource(text, limits)
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`)
  return r.source
}

/** 节点的值文本（直接从原文切片，验证偏移量引用） */
function sliceOf(source: JsonSource, id: number): string {
  const n = source.nodes[id]
  return source.text.slice(n.valueStart, n.valueEnd)
}

describe('parseJsonSource · 数字原样保留', () => {
  it.each([
    '9007199254740993',
    '12345678901234567890',
    '-0',
    '0',
    '1.0',
    '1.50',
    '-12.5',
    '1E+2',
    '1e-5',
    '-0.0e0',
    '1000000000000000000000000000000000000000000',
    '1e400',
    '1234567890123456789012345678901234567890.1234567890e-999',
    '9'.repeat(5000)
  ])('%s 不经 Number 转换', (num) => {
    const s = parseOk(`{"v":${num}}`)
    const v = s.nodes[s.nodes[s.root].children[0]]
    expect(v.kind).toBe('number')
    expect(v.raw).toBe(num)
    expect(sliceOf(s, v.id)).toBe(num)
  })

  it.each(['01', '1.', '.5', '-', '+1', '1e', 'Infinity', 'NaN', '0x1', '1_000', '--1'])('非法数字 %s → invalid', (num) => {
    expect(parseJsonSource(`{"v":${num}}`)).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('解析与格式化不依赖 JSON.parse，数字不会被 Number 转换', () => {
    const spy = vi.spyOn(JSON, 'parse')
    try {
      const s = parseOk('{"n":9007199254740993,"e":1E+2,"zero":-0,"s":"\\u0041"}')
      expect(spy).not.toHaveBeenCalled()
      expect(s.nodes[s.root].children.map((id) => s.nodes[id].raw)).toEqual(['9007199254740993', '1E+2', '-0', '"\\u0041"'])
    } finally {
      spy.mockRestore()
    }
  })
})

describe('parseJsonSource · 字符串与键', () => {
  it('转义、Unicode 与代理对：原始 token 与解码值分离', () => {
    const s = parseOk(String.raw`{"s":"a\n\t\"\\\/\b\f\rA😀"}`)
    const v = s.nodes[s.nodes[s.root].children[0]]
    expect(v.raw).toBe(String.raw`"a\n\t\"\\\/\b\f\rA😀"`)
    expect(v.decoded).toBe('a\n\t"\\/\b\f\rA😀')
    // 独立验证 \u0041 与代理对
    const u = parseOk(String.raw`{"k\u0041":"\ud83d\ude00"}`)
    const kv = u.nodes[u.nodes[u.root].children[0]]
    expect(kv.key).toBe('kA')
    expect(kv.keyRaw).toBe(String.raw`"k\u0041"`)
    expect(kv.decoded).toBe('😀')
    expect(kv.raw).toBe(String.raw`"\ud83d\ude00"`)
  })

  it.each([
    String.raw`{"s":"\x41"}`,
    String.raw`{"s":"\u12"}`,
    String.raw`{"s":"\u12g4"}`,
    '{"s":"a\tb"}'.replace(/\\t/, '\t'), // 字符串内出现未转义的控制字符
    '{"s":"unterminated',
    '{"s":a}'
  ])('非法字符串 %j → invalid', (text) => {
    expect(parseJsonSource(text)).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('重复键分别保留并标记，成员顺序不变', () => {
    const s = parseOk('{"a":1,"b":2,"a":3,"a":4}')
    const members = s.nodes[s.root].children.map((id) => s.nodes[id])
    expect(members.map((m) => [m.key, m.raw])).toEqual([
      ['a', '1'],
      ['b', '2'],
      ['a', '3'],
      ['a', '4']
    ])
    expect(members.map((m) => !!m.duplicateKey)).toEqual([false, false, true, true])
    expect(members.map((m) => m.index)).toEqual([0, 1, 2, 3])
    // 节点 id 互不相同，即使键名相同
    expect(new Set(members.map((m) => m.id)).size).toBe(4)
  })

  it.each(['""', '"a:b"', '"__proto__"', '"constructor"', '"a,b"', '" line\\nbreak "', '"中文键"'])('特殊键 %s 正常作为键', (key) => {
    const s = parseOk(`{${key}:1}`)
    const m = s.nodes[s.nodes[s.root].children[0]]
    expect(m.keyRaw).toBe(key)
    expect(JSON.parse(key)).toBe(m.key)
  })

  it('空键与重复空键不碰撞', () => {
    const s = parseOk('{"":1,"":2}')
    const ids = s.nodes[s.root].children
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    expect(s.nodes[ids[1]].duplicateKey).toBe(true)
  })

  it('转义写法不同但解码后相同的键仍视为重复键，原始 keyRaw 各自保留', () => {
    const s = parseOk('{"a":1,"\\u0061":2,"a\\u0000b":3,"a\\u0000b":4}')
    const members = s.nodes[s.root].children.map((id) => s.nodes[id])
    expect(members.map((m) => m.key)).toEqual(['a', 'a', 'a\0b', 'a\0b'])
    expect(members.map((m) => m.keyRaw)).toEqual(['"a"', '"\\u0061"', '"a\\u0000b"', '"a\\u0000b"'])
    expect(members.map((m) => !!m.duplicateKey)).toEqual([false, true, false, true])
  })

  it('允许合法 Unicode 码元与未配对代理项；原始 token 与解码值都不丢失', () => {
    const text = String.raw`{"line":"\u2028\u2029","surrogate":"\ud800","pair":"\ud83d\ude00","literal":"中文😀"}`
    const s = parseOk(text)
    const members = s.nodes[s.root].children.map((id) => s.nodes[id])
    expect(members[0].raw).toBe('"\\u2028\\u2029"')
    expect(members[0].decoded).toBe('\u2028\u2029')
    expect(members[1].decoded).toBe('\ud800')
    expect(members[2].decoded).toBe('😀')
    expect(members[3].raw).toBe('"中文😀"')
    expect(members[3].decoded).toBe('中文😀')
  })
})

describe('parseJsonSource · 根节点与结构', () => {
  it.each([
    ['{"a":[1,{"b":null}]}', 'object'],
    ['[[1,2],[3]]', 'array'],
    ['"text"', 'string'],
    ['1.5', 'number'],
    ['true', 'boolean'],
    ['false', 'boolean'],
    ['null', 'null']
  ])('%s 的根类型为 %s', (text, kind) => {
    const s = parseOk(text)
    expect(s.nodes[s.root].kind).toBe(kind)
    expect(s.nodes[s.root].parent).toBe(-1)
    expect(sliceOf(s, s.root)).toBe(text)
  })

  it('嵌套结构：父子关系、深度、索引与偏移量', () => {
    const text = '{"a":{"b":[1,2,{"c":true}]},"d":null}'
    const s = parseOk(text)
    const root = s.nodes[s.root]
    const a = s.nodes[root.children[0]]
    const b = s.nodes[a.children[0]]
    expect([root.depth, a.depth, b.depth, s.nodes[b.children[2]].depth]).toEqual([0, 1, 2, 3])
    expect(a.start).toBe(1) // 成员起点含键
    expect(text.slice(a.start, a.end)).toBe('"a":{"b":[1,2,{"c":true}]}')
    expect(text.slice(a.valueStart, a.valueEnd)).toBe('{"b":[1,2,{"c":true}]}')
    const arrayItem = s.nodes[b.children[2]]
    expect(arrayItem.kind).toBe('object')
    expect(arrayItem.index).toBe(2)
    const c = s.nodes[arrayItem.children[0]]
    expect(c.key).toBe('c')
    expect(c.index).toBe(0)
    expect(c.raw).toBe('true')
  })

  it('空容器与前后空白', () => {
    const s = parseOk('  {"a":{},"b":[]}  \n')
    const root = s.nodes[s.root]
    expect(s.nodes[root.children[0]].count).toBe(0)
    expect(s.nodes[root.children[1]].kind).toBe('array')
    expect(s.nodes[root.children[1]].count).toBe(0)
  })

  it('数组元素的 start 从值 token 开始，不包含前导空白；valueStart / end 仍可精确切片', () => {
    const text = '[  1 ,\n {"a": 2} , "x" ]'
    const s = parseOk(text)
    const root = s.nodes[s.root]
    expect(root.children.map((id) => s.nodes[id].start)).toEqual([3, 8, 19])
    expect(text.slice(s.nodes[root.children[1]].start, s.nodes[root.children[1]].end)).toBe('{"a": 2}')
    expect(text.slice(s.nodes[root.children[2]].start, s.nodes[root.children[2]].end)).toBe('"x"')
  })

  it.each([
    ['', 'empty'],
    ['   \n\t ', 'empty'],
    ['{} x', 'invalid'],
    ['{,}', 'invalid'],
    ['{"a":}', 'invalid'],
    ['{"a" 1}', 'invalid'],
    ["{'a':1}", 'invalid'],
    ['[1,]', 'invalid'],
    ['[1 2]', 'invalid'],
    ['{}}', 'invalid'],
    ['tru', 'invalid'],
    ['nul', 'invalid'],
    ['{"a":1,}', 'invalid'],
    ['\ufeff{}', 'invalid'],
    ['null null', 'invalid'],
    ['[1,2', 'invalid'],
    ['{"a":1', 'invalid'],
    ['[01]', 'invalid'],
    ['{"a":1,,"b":2}', 'invalid'],
    ['"\\uD83D" "x"', 'invalid'],
    ['{"a":"\\"}', 'invalid'],
    ['// comment\n{}', 'invalid']
  ])('%j → %s', (text, reason) => {
    expect(parseJsonSource(text)).toMatchObject({ ok: false, reason })
  })

  it('尾随字符给出偏移量', () => {
    const r = parseJsonSource('{} x')
    expect(r).toMatchObject({ ok: false, reason: 'invalid', offset: 3 })
  })

  it('非 JSON 空白（如不换行空格）不视为空白', () => {
    expect(parseJsonSource('\u00a0')).toMatchObject({ ok: false, reason: 'invalid' })
    expect(parseJsonSource('{"a":\u00a01}')).toMatchObject({ ok: false, reason: 'invalid' })
  })
})

describe('parseJsonSource · 资源限制', () => {
  it('文本长度超限 → too-large（不扫描）', () => {
    expect(parseJsonSource('{"a":1}', { ...JSON_LIMITS, maxTextLength: 3 })).toEqual({ ok: false, reason: 'too-large' })
  })
  it('节点数超限 → too-many-nodes', () => {
    expect(parseJsonSource('[1,2,3,4,5]', { ...JSON_LIMITS, maxNodes: 4 })).toMatchObject({ ok: false, reason: 'too-many-nodes' })
  })
  it('嵌套深度超限 → too-deep（与语法错误区分）', () => {
    const deep = '['.repeat(6) + ']'.repeat(6)
    expect(parseJsonSource(deep, { ...JSON_LIMITS, maxDepth: 3 })).toMatchObject({ ok: false, reason: 'too-deep' })
    expect(parseJsonSource(deep, { ...JSON_LIMITS, maxDepth: 6 })).toMatchObject({ ok: true })
  })
  it('默认限制：200 层嵌套可通过，201 层失败', () => {
    const ok = '['.repeat(200) + ']'.repeat(200)
    expect(parseJsonSource(ok)).toMatchObject({ ok: true })
    const tooDeep = '['.repeat(201) + ']'.repeat(201)
    expect(parseJsonSource(tooDeep)).toMatchObject({ ok: false, reason: 'too-deep' })
  })
  it('限制边界：文本长度与节点数恰好等于上限时允许，超 1 个即失败', () => {
    const text = '{"a":1}'
    expect(parseJsonSource(text, { ...JSON_LIMITS, maxTextLength: text.length })).toMatchObject({ ok: true })
    expect(parseJsonSource(text + ' ', { ...JSON_LIMITS, maxTextLength: text.length })).toEqual({ ok: false, reason: 'too-large' })
    // {"a":1} 共 2 个节点：根对象 + 一个数字叶子
    expect(parseJsonSource(text, { ...JSON_LIMITS, maxNodes: 2 })).toMatchObject({ ok: true })
    expect(parseJsonSource(text, { ...JSON_LIMITS, maxNodes: 1 })).toMatchObject({ ok: false, reason: 'too-many-nodes' })
  })
  it('根为基本类型时只在嵌套子节点处受深度限制', () => {
    expect(parseJsonSource('1', { ...JSON_LIMITS, maxDepth: 1 })).toMatchObject({ ok: true })
    expect(parseJsonSource('[]', { ...JSON_LIMITS, maxDepth: 1 })).toMatchObject({ ok: true })
    expect(parseJsonSource('[1]', { ...JSON_LIMITS, maxDepth: 1 })).toMatchObject({ ok: false, reason: 'too-deep' })
  })
  it('超限错误携带失败偏移量，语法错误同样携带偏移量', () => {
    const deep = parseJsonSource('[1]', { ...JSON_LIMITS, maxDepth: 1 })
    expect(deep.ok).toBe(false)
    if (!deep.ok) expect(typeof deep.offset).toBe('number')
    const bad = parseJsonSource('{"a": }')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.offset).toBe(6)
  })
})

describe('formatJsonSource · 仅调整空白', () => {
  it('输出为 2 空格缩进的标准排版，token 原样', () => {
    const r = formatJsonSource('{"a":1,"b":[1,2],"c":{}}')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.formatted).toBe('{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ],\n  "c": {}\n}')
    }
  })

  it('大整数、-0、指数、小数原始格式与字符串转义形式不被改写', () => {
    const input = '{"id":9007199254740993,"n":-0,"e":1E+2,"f":1.50,"s":"\\u0041\\n"}'
    const r = formatJsonSource(input)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.formatted).toContain('"id": 9007199254740993')
    expect(r.formatted).toContain('"n": -0')
    expect(r.formatted).toContain('"e": 1E+2')
    expect(r.formatted).toContain('"f": 1.50')
    expect(r.formatted).toContain(String.raw`"s": "\u0041\n"`)
  })

  it('重复键与成员顺序保持不变', () => {
    const r = formatJsonSource('{"b":1,"a":2,"b":3}')
    expect(r.ok && r.formatted).toBe('{\n  "b": 1,\n  "a": 2,\n  "b": 3\n}')
  })

  it('格式化前后有效 token 序列一致（含重复键 / 大整数 / 转义）', () => {
    const input = '{"a":1,"a":2,"big":9007199254740993,"neg":-0,"s":"x\\ny\\ud83d\\ude00","arr":[1.0,1E+2,null,true]}'
    const r = formatJsonSource(input)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(significantTokens(r.formatted)).toEqual(significantTokens(input))
    // 幂等：再次格式化结果不变
    const again = formatJsonSource(r.formatted)
    expect(again.ok && again.formatted).toBe(r.formatted)
  })

  it('各种根类型与空容器', () => {
    const formatted = (text: string): string | null => {
      const r = formatJsonSource(text)
      return r.ok ? r.formatted : null
    }
    expect(formatted('[ ]')).toBe('[]')
    expect(formatted('{ }')).toBe('{}')
    expect(formatted(' null ')).toBe('null')
    expect(formatted('"x"')).toBe('"x"')
    expect(formatted(' 1E+2 ')).toBe('1E+2')
    expect(formatted(' -0 ')).toBe('-0')
    expect(formatted(' 9007199254740993 ')).toBe('9007199254740993')
  })

  it.each([
    ['', 'empty'],
    ['{', 'invalid'],
    ['{"a":1} x', 'invalid'],
    ['[1,]', 'invalid']
  ])('非法输入 %j → %s（调用方保留原输入）', (text, reason) => {
    expect(formatJsonSource(text)).toEqual({ ok: false, reason })
  })

  it('超限时失败而非输出', () => {
    expect(formatJsonSource('[[[[[1]]]]]', { ...JSON_LIMITS, maxDepth: 2 })).toEqual({ ok: false, reason: 'too-deep' })
    expect(formatJsonSource('[1,2,3]', { ...JSON_LIMITS, maxNodes: 2 })).toEqual({ ok: false, reason: 'too-many-nodes' })
  })
})

describe('parseJsonSource · 规模与性能 sanity', () => {
  it('1 MB 量级 JSON 在默认限制内可解析，且偏移量切片等于 token', () => {
    // 用字符串模板直接构造 JSON 文本（避免 BigInt 序列化把大整数转成字符串）
    const parts = Array.from(
      { length: 4000 },
      (_, i) => `{"id":9007199254740993,"name":"item-${i}-${'x'.repeat(40)}","tags":["a","b"],"nested":{"x":${i},"y":[${i},${i + 1}]}}`
    )
    const text = `{"items":[${parts.join(',')}],"total":${parts.length}}`
    expect(text.length).toBeGreaterThan(500_000)
    const started = performance.now()
    const r = parseJsonSource(text)
    const elapsed = performance.now() - started
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.source.nodes.length).toBeGreaterThan(40_000)
    expect(r.source.nodes.length).toBeLessThan(JSON_LIMITS.maxNodes)
    expect(elapsed).toBeLessThan(2000) // 宽松上界：本机实测约 30–60 ms，仅防数量级退化
    const first = r.source.nodes[r.source.nodes[r.source.nodes[r.source.nodes[r.source.root].children[0]].children[0]].children[0]]
    expect(sliceOf(r.source, first.id)).toBe('9007199254740993')
  })

  it('词法高亮器：渲染 token 拼接后与原文逐字一致，非法 JSON 返回 null', () => {
    const text = '{\n  "a": [1, 2.5, -0, true, null, "s\\n"],\n  "b": {"c": 1E+2}\n}'
    const tokens = tokenizeJson(text)!
    expect(tokens).not.toBeNull()
    expect(tokens.map((t) => t.value).join('')).toBe(text.trim())
    const raw = '\n\t ' + text + ' \r\n'
    const preserved = tokenizeJson(raw, { preserveWhitespace: true })!
    // Raw 模式必须逐字保留首尾空白与换行，不裁剪、不改写
    expect(preserved.map((t) => t.value).join('')).toBe(raw)
    // 默认行为保持 SchemaExample 既有显示：忽略首尾空白
    expect(tokenizeJson(raw)!.map((t) => t.value).join('')).toBe(text.trim())
    // 数字 token 原样保留，不经过 Number 转换
    expect(preserved.filter((t) => t.type === 'num').map((t) => t.value)).toEqual(['1', '2.5', '-0', '1E+2'])
    // 高亮 token 数上限：超过即返回 null（由调用方降级为纯文本），未超过则正常返回
    expect(tokenizeJson(raw, { preserveWhitespace: true, maxTokens: 3 })).toBeNull()
    expect(tokenizeJson(raw, { preserveWhitespace: true, maxTokens: 1000 })).not.toBeNull()
    expect(tokenizeJson('   ')).toBeNull()
    expect(tokenizeJson('{a:1}')).toBeNull()
    expect(tokenizeJson('')).toBeNull()
  })
})
