// @vitest-environment happy-dom
/** HomeView 元数据渲染：info.contact / license / termsOfService 来自 OpenAPI（可能来自聚合的第三方），不得注入 HTML 或 javascript: 链接 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import HomeView from './HomeView.vue'
import { useDocStore } from '@/store/doc'
import { normalizeSpec } from '@/utils/openapi-normalize'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'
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
  if (specExtra.paths) doc.groups = normalizeSpec(doc.spec, config)
  doc.config = config
  return mount(HomeView, { global: appPlugins(pinia) })
}

describe('HomeView 元数据安全渲染', () => {
  beforeEach(() => {
    useLocale('zh-CN')
  })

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

  beforeEach(() => {
    useLocale('zh-CN')
  })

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

describe('HomeView 界面语言', () => {
  beforeEach(() => {
    useLocale('zh-CN')
  })

  it('工具自身文案随语言切换；业务标题 / 分组名原样显示，「(未分组)」按语言翻译；说明段落以 <code> 渲染占位符', async () => {
    const w = mountWithInfo(
      { contact: { name: 'team', email: 'a@example.com' }, license: { name: 'MIT' } },
      {},
      {
        paths: {
          '/a': { get: { tags: ['订单'], summary: 'A' } },
          '/c': { post: { summary: 'C' } }
        }
      }
    )
    await flushPromises() // el-table 表体异步渲染
    // 中文：卡片标题、元数据标签、分组表
    expect(w.findAll('.card-title').map((c) => c.text())).toEqual(['服务信息', '接口统计', '分组信息'])
    expect(w.findAll('.meta-label').map((c) => c.text())).toEqual(['作者 / 联系', '许可证'])
    const names = w.findAll('.group-table .el-table__body td:first-child').map((td) => td.text())
    expect(names).toEqual(['(未分组)', '订单']) // 分组按名称排序
    expect(w.find('.server-note code').exists()).toBe(true)

    setLocale('en-US')
    await w.vm.$nextTick()
    await flushPromises()
    expect(w.findAll('.card-title').map((c) => c.text())).toEqual(['Server Info', 'Endpoint Stats', 'Groups'])
    expect(w.findAll('.meta-label').map((c) => c.text())).toEqual(['Author / Contact', 'License'])
    // 业务分组名不变，工具生成的分组名翻译
    const namesEn = w.findAll('.group-table .el-table__body td:first-child').map((td) => td.text())
    expect(namesEn).toEqual(['(Ungrouped)', '订单'])
    // 说明段落：英文句子 + <code> 占位符
    const note = w.find('.server-note')
    expect(note.text()).toContain('resolved from the OpenAPI root servers and the deployment prefix')
    expect(note.findAll('code').map((c) => c.text())).toEqual(['servers', 'Operation / Path Item servers', 'Base URL'])
    expect(w.find('.stat-total-label').text()).toBe('Total endpoints')
    w.unmount()
  })

  it('无简介时的占位提示与标题回退按语言翻译；业务标题优先', async () => {
    // 首页标题优先 OpenAPI info.title；info.title 为空时回退 config.title（业务标题，不翻译）
    const w = mountWithInfo({ title: '' }, { title: '订单服务 API' })
    expect(w.find('.hero-title').text()).toBe('订单服务 API')
    expect(w.find('.hero-desc').text()).toContain('暂无简介')
    setLocale('en-US')
    await w.vm.$nextTick()
    expect(w.find('.hero-title').text()).toBe('订单服务 API')
    expect(w.find('.hero-desc').text()).toContain('No description yet')
    w.unmount()
  })
})
