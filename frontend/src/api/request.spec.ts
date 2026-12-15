import { describe, expect, it } from 'vitest'
import { mergeHeaders, buildTryUrl } from './request'

/**
 * 全局 Header 与局部 Header 的合并规则（集中实现，调试发送与预览共用）。
 */
describe('mergeHeaders', () => {
  it('局部未设置 → 继承全局；局部非空 → 覆盖全局', () => {
    expect(mergeHeaders({}, { Authorization: 'Bearer global' })).toEqual({ Authorization: 'Bearer global' })
    expect(mergeHeaders({ Authorization: 'Bearer local' }, { Authorization: 'Bearer global' })).toEqual({
      Authorization: 'Bearer local'
    })
  })

  it('名称匹配不区分大小写：Authorization 与 authorization 视为同一个 Header，不产生重复', () => {
    const merged = mergeHeaders({ authorization: 'Bearer local' }, { Authorization: 'Bearer global' })
    expect(merged).toEqual({ Authorization: 'Bearer local' })
    expect(Object.keys(merged)).toHaveLength(1)
    // 局部留空（大小写不同）→ 继承全局
    expect(mergeHeaders({ AUTHORIZATION: '' }, { authorization: 'Bearer global' })).toEqual({ authorization: 'Bearer global' })
  })

  it('局部清空 → 恢复继承全局，不发送空字符串覆盖', () => {
    expect(mergeHeaders({ Authorization: '' }, { Authorization: 'Bearer global' })).toEqual({ Authorization: 'Bearer global' })
  })

  it('两者均为空 → 不发送该 Header', () => {
    expect(mergeHeaders({ 'X-Empty': '' }, { 'X-Empty': '' })).toEqual({})
    expect(mergeHeaders({}, {})).toEqual({})
  })

  it('接口未声明的全局自定义 Header 同样生效；与局部 Header 共存', () => {
    const merged = mergeHeaders({ 'X-Local': 'l' }, { 'X-Custom-Global': 'g', Authorization: 'Bearer global' })
    expect(merged).toEqual({ 'X-Custom-Global': 'g', Authorization: 'Bearer global', 'X-Local': 'l' })
  })

  it('值为 0 / false 等字符串视为有效值，不被丢弃', () => {
    expect(mergeHeaders({ 'X-Retry': '0', 'X-Flag': 'false' }, {})).toEqual({ 'X-Retry': '0', 'X-Flag': 'false' })
  })

  it('全局值为空字符串视为未设置（删除全局后不再发送）', () => {
    expect(mergeHeaders({ A: 'local' }, { B: '' })).toEqual({ A: 'local' })
  })
})

describe('buildTryUrl（预览与发送共用）', () => {
  it('未填写的 Query 不拼接；0 / false 等字符串保留；path 占位符替换', () => {
    const url = buildTryUrl({
      method: 'get',
      baseUrl: 'http://x/',
      path: '/items/{id}',
      pathParams: { id: '0' },
      queryParams: { flag: 'false', empty: '', skip: undefined as unknown as string, keep: '0' },
      headers: {},
      body: undefined
    })
    expect(url).toBe('http://x/items/0?flag=false&keep=0')
  })

  it('未填写的 path 参数保留占位符（由调用方阻止发送）', () => {
    const url = buildTryUrl({ method: 'get', baseUrl: 'http://x', path: '/items/{id}', pathParams: {}, queryParams: {}, headers: {}, body: undefined })
    expect(url).toBe('http://x/items/{id}')
  })
})
