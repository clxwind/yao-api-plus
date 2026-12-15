// @vitest-environment happy-dom
/** HomeView 元数据渲染：info.contact / license / termsOfService 来自 OpenAPI（可能来自聚合的第三方），不得注入 HTML 或 javascript: 链接 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import HomeView from './HomeView.vue'
import { useDocStore } from '@/store/doc'
import type { OpenAPISpec } from '@/types/openapi'

function mountWithInfo(info: Record<string, unknown>) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.spec = { openapi: '3.1.0', info: { title: 'T', version: '1', ...info }, paths: {} } as unknown as OpenAPISpec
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
