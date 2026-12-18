/**
 * 节点路径展示：紧凑开发风格 `$[142].value` / `$[142]["user.name"]`，
 * 特殊键使用 JSON 字符串转义括号形式；每段与总长有界；路径不承担节点身份职责。
 */
import { describe, expect, it } from 'vitest'
import { parseJsonSource, type JsonSource } from './json-source'
import { PATH_LIMITS, formatNodePath } from './json-path'

function parseOk(text: string): JsonSource {
  const r = parseJsonSource(text)
  if (!r.ok) throw new Error(r.reason)
  return r.source
}

describe('json-path · 紧凑节点路径', () => {
  it('根 / 简单属性 / 数组下标 / 嵌套组合', () => {
    const source = parseOk('{"a":{"b":1},"users":[{"name":"a"},{"name":"b"}]}')
    const root = source.nodes[source.root]
    expect(formatNodePath(source, source.root)).toBe('$')
    const a = source.nodes[root.children[0]]
    expect(formatNodePath(source, a.id)).toBe('$.a')
    expect(formatNodePath(source, a.children[0])).toBe('$.a.b')
    const users = source.nodes[root.children[1]]
    expect(formatNodePath(source, users.id)).toBe('$.users')
    const secondUser = source.nodes[users.children[1]]
    expect(formatNodePath(source, secondUser.id)).toBe('$.users[1]')
    expect(formatNodePath(source, secondUser.children[0])).toBe('$.users[1].name')
    expect(formatNodePath(source, -1)).toBe('$')
    expect(formatNodePath(source, 99999)).toBe('$')
  })

  it('根数组的开发者习惯路径：$[142].value / $[142]["user.name"]', () => {
    const values = Array.from({ length: 143 }, (_, i) =>
      i === 142 ? '{"value":1,"user.name":2,"a b":3,"a\\"b":4,"a\\\\b":5,"a\\nb":6,"":7,"123":8,"中文":9,"$ok_1":10,"a-b":11}' : '{}'
    )
    const source = parseOk(`[${values.join(',')}]`)
    const root = source.nodes[source.root]
    const item = source.nodes[root.children[142]]
    const byKey = new Map(item.children.map((id) => [source.nodes[id].key, id]))
    expect(formatNodePath(source, byKey.get('value')!)).toBe('$[142].value')
    expect(formatNodePath(source, byKey.get('user.name')!)).toBe('$[142]["user.name"]')
    expect(formatNodePath(source, byKey.get('a b')!)).toBe('$[142]["a b"]')
    expect(formatNodePath(source, byKey.get('a"b')!)).toBe('$[142]["a\\"b"]')
    expect(formatNodePath(source, byKey.get('a\\b')!)).toBe('$[142]["a\\\\b"]')
    expect(formatNodePath(source, byKey.get('a\nb')!)).toBe('$[142]["a\\nb"]')
    expect(formatNodePath(source, byKey.get('')!)).toBe('$[142][""]')
    expect(formatNodePath(source, byKey.get('123')!)).toBe('$[142]["123"]')
    expect(formatNodePath(source, byKey.get('中文')!)).toBe('$[142]["中文"]')
    expect(formatNodePath(source, byKey.get('$ok_1')!)).toBe('$[142].$ok_1')
    expect(formatNodePath(source, byKey.get('a-b')!)).toBe('$[142]["a-b"]')
  })

  it('特殊键名带 JSON 字符串转义；简单键使用点号', () => {
    const keys = ['simple', '_under', '$dollar', 'a1', 'a.b', 'a b', 'q"uote', 'back\\slash', 'line\nbreak', '', '1abc', '中文键']
    const raw = `{${keys.map((k, i) => `${JSON.stringify(k)}:${i}`).join(',')}}`
    const source = parseOk(raw)
    const root = source.nodes[source.root]
    const byKey = new Map(root.children.map((id) => [source.nodes[id].key, id]))
    expect(formatNodePath(source, byKey.get('simple')!)).toBe('$.simple')
    expect(formatNodePath(source, byKey.get('_under')!)).toBe('$._under')
    expect(formatNodePath(source, byKey.get('$dollar')!)).toBe('$.$dollar')
    expect(formatNodePath(source, byKey.get('a1')!)).toBe('$.a1')
    expect(formatNodePath(source, byKey.get('a.b')!)).toBe('$["a.b"]')
    expect(formatNodePath(source, byKey.get('a b')!)).toBe('$["a b"]')
    expect(formatNodePath(source, byKey.get('q"uote')!)).toBe('$["q\\"uote"]')
    expect(formatNodePath(source, byKey.get('back\\slash')!)).toBe('$["back\\\\slash"]')
    expect(formatNodePath(source, byKey.get('line\nbreak')!)).toBe('$["line\\nbreak"]')
    expect(formatNodePath(source, byKey.get('')!)).toBe('$[""]')
    expect(formatNodePath(source, byKey.get('1abc')!)).toBe('$["1abc"]')
    expect(formatNodePath(source, byKey.get('中文键')!)).toBe('$["中文键"]')
  })

  it('超长键名、深层嵌套路径有界并带省略提示；不会无界生成文本', () => {
    const longKey = 'k'.repeat(500)
    const longSource = parseOk(`{"${longKey}":1}`)
    const longPath = formatNodePath(longSource, longSource.nodes[longSource.root].children[0])
    expect(longPath.length).toBeLessThanOrEqual(PATH_LIMITS.totalChars)
    expect(longPath.startsWith('$.kkkk')).toBe(true)
    expect(longPath.endsWith('…')).toBe(true)

    const special = parseOk(`{"${'a.b'.repeat(300)}":1}`)
    const specialPath = formatNodePath(special, special.nodes[special.root].children[0])
    expect(specialPath.length).toBeLessThanOrEqual(PATH_LIMITS.totalChars)
    expect(specialPath.startsWith('$["a.b')).toBe(true)
    expect(specialPath.endsWith('…')).toBe(true)

    const depth = 140
    const deepRaw = '{"a":'.repeat(depth) + '1' + '}'.repeat(depth)
    const deep = parseOk(deepRaw)
    let id = deep.root
    while (deep.nodes[id].children.length) id = deep.nodes[id].children[0]
    const deepPath = formatNodePath(deep, id)
    expect(deepPath.length).toBeLessThanOrEqual(PATH_LIMITS.totalChars)
    expect(deepPath.endsWith('…')).toBe(true)
  })

  it('重复键的展示路径相同但节点 id 仍分别独立（路径不参与节点身份）', () => {
    const source = parseOk('{"dup":1,"dup":2}')
    const [a, b] = source.nodes[source.root].children
    expect(a).not.toBe(b)
    expect(formatNodePath(source, a)).toBe('$.dup')
    expect(formatNodePath(source, b)).toBe('$.dup')
  })
})
