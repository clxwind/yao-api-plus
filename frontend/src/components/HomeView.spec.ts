// @vitest-environment happy-dom
/** HomeView 元数据渲染：info.contact / license / termsOfService 来自 OpenAPI（可能来自聚合的第三方），不得注入 HTML 或 javascript: 链接 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import HomeView from './HomeView.vue'
import { useDocStore } from '@/store/doc'
import type { DocConfig, OpenAPISpec } from '@/types/openapi'

function mountWithInfo(
  info: Record<string, unknown>,
  config: DocConfig = {},
  specExtra: Record<string, unknown> = {}
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = {
    openapi: '3.1.0',
    info: { title: 'T', version: '1', ...info },
    paths: {},
    ...specExtra
  } as unknown as OpenAPISpec
  doc.config = config
  return mount(HomeView, { global: { plugins: [ElementPlus, pinia] } })
}

describe('HomeView 元数据安全渲染', () => {
  it('javascript: / data: 链接降级为纯文本，不生成 <a href="javascript:...">', () => {
    const w = mountWithInfo({
      contact: { name: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)', email: 'javascript:alert(2)' },
      license: { name: 'MIT', url: 'data:text/html,<script>alert(1)</script>' },
      termsOfService: 'vbscript:msgbox(1)'
    })
    const html = w.find('.meta-list').html()
    expect(html).not.toMatch(/href="[^"]*(javascript:|data:|vbscript:)/i)
    expect(html).not.toContain('data:text/html')
    expect(w.find('.meta-list img').exists()).toBe(false)
    expect(w.find('.meta-list a').exists()).toBe(false)
    // 名称中的 HTML 被转义显示；非法链接以纯文本呈现
    const text = w.find('.meta-list').text()
    expect(text).toContain('<img src=x onerror=alert(1)>')
    expect(text).toContain('javascript:alert(1)')
  })

  it('合法 http(s) / mailto 链接正常生成，并带 rel="noopener noreferrer"', () => {
    const w = mountWithInfo({
      contact: { name: 'team', url: 'https://example.com', email: 'a@example.com' },
      license: { name: 'MIT', url: 'http://opensource.org/licenses/MIT' },
      termsOfService: 'https://example.com/tos'
    })
    const links = w.findAll('.meta-list a')
    expect(links.map((a) => a.attributes('href'))).toEqual([
      'mailto:a@example.com',
      'https://example.com',
      'http://opensource.org/licenses/MIT',
      'https://example.com/tos'
    ])
    for (const a of links) expect(a.attributes('rel')).toContain('noopener')
  })

  it('info.description 中的原始 HTML 经 markdown-it 转义（html: false）', () => {
    const w = mountWithInfo({ description: 'hello <script>alert(1)</script> <b>bold</b>' })
    const html = w.find('.hero-desc').html()
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(w.find('.hero-desc b').exists()).toBe(false)
  })
})

describe('HomeView 全局服务信息', () => {
  const ORIGIN = window.location.origin

  function serverValues(w: ReturnType<typeof mountWithInfo>) {
    const values = w.findAll('.server-value').map((v) => v.text().trim())
    return { host: values[0], basePath: values[1] }
  }

  it('未声明全局 servers：Host 为当前站点，Base Path 使用部署前缀', () => {
    const w = mountWithInfo({}, { root_path: '/backend' })
    expect(serverValues(w)).toEqual({ host: ORIGIN, basePath: '/backend' })
    expect(w.find('.card-sub').text()).toBe(`${ORIGIN}/backend`)
    expect(w.find('.server-note').text()).toContain('不代表所有接口的唯一请求目标')
  })

  it('声明全局 servers 时复用自动解析结果（含服务器变量默认值）', () => {
    const w = mountWithInfo({}, {}, {
      servers: [
        {
          url: 'https://{env}.example.com/v3',
          variables: { env: { default: 'api', enum: ['api', 'staging'] } }
        }
      ]
    })
    expect(serverValues(w)).toEqual({ host: 'https://api.example.com', basePath: '/v3' })
  })

  it('根相对全局 servers 按当前站点解析，且不重复拼接部署前缀', () => {
    const w = mountWithInfo({}, { root_path: '/backend' }, { servers: [{ url: '/v2' }] })
    expect(serverValues(w)).toEqual({ host: ORIGIN, basePath: '/v2' })
  })

  it('全局 servers 无法解析时明确提示，不展示猜测的地址', () => {
    const w = mountWithInfo({}, {}, { servers: [{ url: 'https://{env}.example.com' }] })
    expect(w.find('.server-alert').text()).toContain('全局服务地址解析失败')
    expect(w.find('.server-alert').text()).toContain('默认值')
    expect(serverValues(w)).toEqual({ host: '-', basePath: '-' })
  })
})
