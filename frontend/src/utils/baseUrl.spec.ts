import { beforeEach, describe, expect, it } from 'vitest'
import {
  appendPath,
  resolveAutomaticBaseUrl,
  resolveEffectiveBaseUrl,
  resolveManualBaseUrl,
  resolveSpecSourceUrl,
  resolveServerUrl,
  type BaseUrlContext
} from './baseUrl'
import { baseUrlSourceLabel, formatMessage } from '@/i18n'
import { useLocale } from '@/test/helpers'

// 错误描述符按当前语言渲染后断言：固定为简体中文
beforeEach(() => {
  useLocale('zh-CN')
})

/**
 * 业务 Base URL 解析：手动 → Operation / Path Item / 全局 servers → origin + 部署前缀 → origin。
 * 挂载路径不参与；相对 servers 按所属 OpenAPI 文档来源解析；无效地址明确报错。
 */
const ORIGIN = 'https://example.com'

function ctx(over: Partial<BaseUrlContext> = {}): BaseUrlContext {
  return { spec: { openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {} }, pathItem: {}, operation: {}, pageOrigin: ORIGIN, rootPath: '', openapiUrl: '/openapi.json', ...over }
}

describe('自动解析：servers → 部署前缀 → 当前站点', () => {
  it('本地直接访问（无 servers、无部署前缀）→ 当前站点', () => {
    const r = resolveAutomaticBaseUrl(ctx({ pageOrigin: 'http://localhost:8000' }))
    expect(r).toMatchObject({ url: 'http://localhost:8000', source: 'origin' })
    expect(appendPath(r.url, '/api/v1/users')).toBe('http://localhost:8000/api/v1/users')
  })

  it('部署前缀 /backend 且未声明 servers → origin + 部署前缀', () => {
    const r = resolveAutomaticBaseUrl(ctx({ rootPath: '/backend' }))
    expect(r).toMatchObject({ url: 'https://example.com/backend', source: 'root-path' })
    expect(appendPath(r.url, '/api/v1/users')).toBe('https://example.com/backend/api/v1/users')
  })

  it('servers 已声明 /backend（与部署前缀相同）→ 不重复拼接', () => {
    const r = resolveAutomaticBaseUrl(ctx({ rootPath: '/backend', spec: { ...ctx().spec!, servers: [{ url: '/backend' }] } }))
    expect(r).toMatchObject({ url: 'https://example.com/backend', source: 'spec', raw: '/backend' })
  })

  it('servers 显式声明 /v2 → 不拼接部署前缀', () => {
    const r = resolveAutomaticBaseUrl(ctx({ rootPath: '/backend', spec: { ...ctx().spec!, servers: [{ url: '/v2' }] } }))
    expect(r.url).toBe('https://example.com/v2')
    expect(appendPath(r.url, '/api/v1/users')).toBe('https://example.com/v2/api/v1/users')
  })

  it('servers 声明绝对地址 https://api.example.com/v3 → 原样使用并保留路径', () => {
    const r = resolveAutomaticBaseUrl(ctx({ spec: { ...ctx().spec!, servers: [{ url: 'https://api.example.com/v3' }] } }))
    expect(r).toMatchObject({ url: 'https://api.example.com/v3', source: 'spec' })
    expect(appendPath(r.url, '/api/v1/users')).toBe('https://api.example.com/v3/api/v1/users')
  })

  it('Operation / Path Item / 全局 servers 同时存在 → 按 Operation > Path Item > 全局 优先', () => {
    const spec = { ...ctx().spec!, servers: [{ url: '/global' }] }
    const pathItem = { servers: [{ url: '/path' }] }
    expect(resolveAutomaticBaseUrl(ctx({ spec, pathItem, operation: { servers: [{ url: '/op' }] } })).source).toBe('operation')
    expect(resolveAutomaticBaseUrl(ctx({ spec, pathItem, operation: {} })).source).toBe('path-item')
    expect(resolveAutomaticBaseUrl(ctx({ spec, pathItem: {}, operation: {} })).source).toBe('spec')
    expect(resolveAutomaticBaseUrl(ctx({ spec, pathItem: {}, operation: { servers: [] } })).url).toBe('https://example.com/global')
  })

  it('多个服务器时稳定取第一个（沿用现有默认策略）', () => {
    const r = resolveAutomaticBaseUrl(ctx({ spec: { ...ctx().spec!, servers: [{ url: '/first' }, { url: '/second' }] } }))
    expect(r.url).toBe('https://example.com/first')
  })
})

describe('服务器变量与相对地址', () => {
  it('服务器地址含变量：按规范要求使用 default 替换', () => {
    const spec = {
      ...ctx().spec!,
      servers: [{ url: '{scheme}://{host}/v3', variables: { scheme: { default: 'https' }, host: { default: 'api.example.com' } } }]
    }
    expect(resolveAutomaticBaseUrl(ctx({ spec })).url).toBe('https://api.example.com/v3')
  })

  it('变量缺少规范要求的 default → 视为无效声明报错，不擅自选择枚举值或其他服务器', () => {
    const spec = { ...ctx().spec!, servers: [{ url: 'https://{host}/v1', variables: {} }] }
    expect(formatMessage(resolveAutomaticBaseUrl(ctx({ spec })).error)).toMatch(/未定义默认值：host/)
    const enumOnly = { ...ctx().spec!, servers: [{ url: 'https://{env}.example.com', variables: { env: { enum: ['staging', 'prod'] } } }, { url: '/second' }] }
    const r = resolveAutomaticBaseUrl(ctx({ spec: enumOnly }))
    expect(r.url).toBe('')
    expect(formatMessage(r.error)).toMatch(/未声明 default.*env/)
  })

  it('拒绝嵌入用户名 / 密码的地址（手动 Base URL 与 servers 均适用）', () => {
    expect(formatMessage(resolveManualBaseUrl('http://user:pass@h/base', ORIGIN)?.error)).toMatch(/Base URL 无效/)
    const spec = { ...ctx().spec!, servers: [{ url: 'https://user:pass@api.example.com/v3' }] }
    expect(formatMessage(resolveAutomaticBaseUrl(ctx({ spec })).error)).toMatch(/http\(s\) 地址/)
  })

  it('根相对服务器地址按文档来源的 origin 解析（不拼接部署前缀）', () => {
    const r = resolveAutomaticBaseUrl(ctx({ rootPath: '/backend', spec: { ...ctx().spec!, servers: [{ url: '/v2' }] } }))
    expect(r.url).toBe('https://example.com/v2')
  })

  it('普通相对服务器地址按所属 OpenAPI 文档来源解析（主文档 = origin + 部署前缀 + openapi_url 所在目录）', () => {
    const spec = { ...ctx().spec!, servers: [{ url: 'v3/api' }] }
    expect(resolveAutomaticBaseUrl(ctx({ spec })).url).toBe('https://example.com/v3/api')
    expect(resolveAutomaticBaseUrl(ctx({ spec, rootPath: '/backend' })).url).toBe('https://example.com/backend/v3/api')
    expect(resolveSpecSourceUrl(ctx({ rootPath: '/backend' }))).toBe('https://example.com/backend/openapi.json')
  })

  it('聚合的远程 spec：相对 / 根相对 servers 按远程文档拉取地址解析，而非文档页面地址或内部转发地址', () => {
    const pathItem = { 'x-yao-api-source': { name: '用户服务', url: 'http://user-svc:8001/openapi.json' }, servers: [{ url: '/v2' }] }
    expect(resolveAutomaticBaseUrl(ctx({ pathItem, rootPath: '/backend' })).url).toBe('http://user-svc:8001/v2')
    const rel = { ...pathItem, servers: [{ url: 'v2' }] }
    expect(resolveAutomaticBaseUrl(ctx({ pathItem: rel })).url).toBe('http://user-svc:8001/v2')
    // 接口级 servers 同样按远程来源解析（路径级无声明）
    const opLevel = { 'x-yao-api-source': pathItem['x-yao-api-source'] }
    expect(resolveAutomaticBaseUrl(ctx({ pathItem: opLevel, operation: { servers: [{ url: '/op' }] } })).url).toBe('http://user-svc:8001/op')
    // 绝对 openapi_url 优先于占位推断
    expect(resolveSpecSourceUrl(ctx({ openapiUrl: 'https://other.example.com/spec.json' }))).toBe('https://other.example.com/spec.json')
  })

  it('聚合的远程 Path Item 未声明 servers（或为空数组）→ 不继承主文档全局 servers，阻止发送并提示手动设置', () => {
    const spec = { ...ctx().spec!, servers: [{ url: '/primary' }] }
    const sourced = { 'x-yao-api-source': { name: '用户服务', url: 'http://user-svc:8001/openapi.json' } }
    const blocked = resolveAutomaticBaseUrl(ctx({ spec, pathItem: sourced }))
    expect(blocked.url).toBe('')
    expect(formatMessage(blocked.error)).toMatch(/未声明 servers.*手动设置 Base URL/)
    const emptyServers = resolveAutomaticBaseUrl(ctx({ spec, pathItem: { ...sourced, servers: [] } }))
    expect(emptyServers.url).toBe('')
    expect(formatMessage(emptyServers.error)).toMatch(/手动设置 Base URL/)
    // 主文档自身的接口仍可使用全局 servers
    expect(resolveAutomaticBaseUrl(ctx({ spec })).url).toBe('https://example.com/primary')
  })

  it('resolveServerUrl：拒绝查询参数 / 片段与无法解析的地址', () => {
    expect(formatMessage(resolveServerUrl('/v1?x=1', 'https://example.com/openapi.json').error)).toMatch(/查询参数/)
    expect(formatMessage(resolveServerUrl('http://', 'https://example.com/openapi.json').error)).toMatch(/无法解析/)
    expect(resolveServerUrl('/ok', 'https://example.com/openapi.json').url).toBe('https://example.com/ok')
  })
})

describe('手动 Base URL', () => {
  it('完整 http(s) 地址优先于自动解析；清空后恢复自动', () => {
    const c = ctx({ rootPath: '/backend', spec: { ...ctx().spec!, servers: [{ url: '/v2' }] } })
    const manual = resolveEffectiveBaseUrl(c, 'http://localhost:9000/custom')
    expect(manual).toMatchObject({ url: 'http://localhost:9000/custom', source: 'manual' })
    expect(appendPath(manual.url, '/api/v1/users')).toBe('http://localhost:9000/custom/api/v1/users')
    expect(resolveEffectiveBaseUrl(c, '   ')).toMatchObject({ url: 'https://example.com/v2', source: 'spec' })
    expect(resolveManualBaseUrl('', ORIGIN)).toBeNull()
  })

  it('以 / 开头的路径按当前站点解析；末尾斜杠被规范化', () => {
    expect(resolveManualBaseUrl('/custom/', ORIGIN)).toMatchObject({ url: 'https://example.com/custom', source: 'manual' })
  })

  it('非法地址明确报错：非 http(s) 协议、缺少协议、含查询参数 / 片段', () => {
    expect(formatMessage(resolveManualBaseUrl('javascript:alert(1)', ORIGIN)?.error)).toMatch(/仅支持 http/)
    expect(formatMessage(resolveManualBaseUrl('file:///etc/passwd', ORIGIN)?.error)).toMatch(/仅支持 http/)
    expect(formatMessage(resolveManualBaseUrl('localhost:9000/custom', ORIGIN)?.error)).toMatch(/完整地址/)
    expect(formatMessage(resolveManualBaseUrl('http://h/base?x=1', ORIGIN)?.error)).toMatch(/Base URL 无效/)
    expect(formatMessage(resolveManualBaseUrl('http://h/base#frag', ORIGIN)?.error)).toMatch(/Base URL 无效/)
  })
})

describe('appendPath', () => {
  it('保留基址路径、避免重复斜杠', () => {
    expect(appendPath('https://h/v3/', '/users')).toBe('https://h/v3/users')
    expect(appendPath('https://h', 'users')).toBe('https://h/users')
    expect(appendPath('https://h/', '/')).toBe('https://h')
  })

  it('来源标签可读', () => {
    expect(baseUrlSourceLabel('root-path')).toBe('部署前缀回退')
    expect(baseUrlSourceLabel('operation')).toBe('接口级 servers')
  })
})
