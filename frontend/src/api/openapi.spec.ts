// @vitest-environment happy-dom
/**
 * 内部数据接口地址解析：文档页面、静态资源与数据接口位于同一挂载路径下，
 * 前端按当前页面 URL 解析接口地址，不依赖构建期路径。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import { fetchAuth, resolveDocsBase } from './openapi'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('resolveDocsBase · 按文档页面 URL 解析数据接口基址', () => {
  it('默认挂载路径', () => {
    expect(resolveDocsBase('http://h:8000/docs/yao-api-plus/')).toBe('http://h:8000/docs/yao-api-plus/')
  })

  it('自定义挂载路径与多层路径', () => {
    expect(resolveDocsBase('http://h:8000/api-reference/')).toBe('http://h:8000/api-reference/')
    expect(resolveDocsBase('http://h:8000/internal/tools/docs/')).toBe('http://h:8000/internal/tools/docs/')
  })

  it('无末尾斜杠的页面 URL 补齐为目录形式', () => {
    expect(resolveDocsBase('http://h:8000/api-reference')).toBe('http://h:8000/api-reference/')
  })

  it('查询参数与片段不参与解析', () => {
    expect(resolveDocsBase('http://h:8000/docs/yao-api-plus/?token=1#debug')).toBe(
      'http://h:8000/docs/yao-api-plus/'
    )
  })

  it('保留反向代理前缀形式的路径', () => {
    expect(resolveDocsBase('https://example.com/svc/docs/yao-api-plus/')).toBe(
      'https://example.com/svc/docs/yao-api-plus/'
    )
  })
})

describe('内部数据接口请求跟随文档页面 URL', () => {
  it('fetchAuth 请求 {页面目录}/auth.json，而不是硬编码的 /yao-api/ 或 /docs/yao-api/', async () => {
    const spy = vi.spyOn(axios, 'get').mockResolvedValue({ data: { required: false, type: 'basic' } })
    const info = await fetchAuth()
    expect(info).toEqual({ required: false, type: 'basic' })
    const url = spy.mock.calls[0][0] as string
    expect(url).toBe(new URL('auth.json', resolveDocsBase(location.href)).toString())
    expect(url).not.toContain('/yao-api/')
    expect(url).not.toContain('/docs/yao-api/')
  })
})
