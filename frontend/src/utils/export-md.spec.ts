/**
 * Markdown / HTML 导出：YaoDoc 生成的表头、章节标题与说明按导出启动时锁定的语言渲染；
 * 接口名称、描述、示例等业务内容原样输出，中英文导出结构一致。
 */
import { describe, expect, it } from 'vitest'
import { buildEndpointMarkdown, buildFullMarkdown, markdownToHtml, resolveDocTitle } from './export-md'
import { normalizeSpec } from './openapi-normalize'
import { setLocale, translatorFor } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'
import demoJson from './__fixtures__/demo-openapi.json'

const spec = demoJson as unknown as OpenAPISpec
const groups = normalizeSpec(spec, {})
const zh = translatorFor('zh-CN')
const en = translatorFor('en-US')

const headings = (md: string) => md.split('\n').filter((l) => l.startsWith('### '))
const firstEndpoint = groups[0].endpoints[0]

describe('export-md · 导出语言', () => {
  it('中文导出：表头 / 章节标题 / 生成说明为中文，业务标题与接口标题原样', () => {
    const md = buildFullMarkdown(groups, spec, { title: '订单服务 API' }, zh)
    expect(md).toContain('# 订单服务 API')
    expect(md).toContain('| 参数名称 | 参数说明 | 参数位置 | 是否必须 | 数据类型 |')
    expect(md).toContain('**请求参数**')
    expect(md).toContain('**响应状态**')
    expect(md).toMatch(/> 由 YaoDoc 导出 · \d{4}-\d{2}-\d{2}/)
    expect(headings(md)[0]).toContain(firstEndpoint.method.toUpperCase())
    expect(headings(md)[0]).toContain(firstEndpoint.path)
  })

  it('英文导出：同一结构，表头 / 标题英文；业务内容与中文导出一致，不含中文工具文案', () => {
    const mdZh = buildFullMarkdown(groups, spec, { title: '订单服务 API' }, zh)
    const mdEn = buildFullMarkdown(groups, spec, { title: '订单服务 API' }, en)
    expect(mdEn).toContain('# 订单服务 API')
    expect(mdEn).toContain('| Name | Description | In | Required | Type |')
    expect(mdEn).toContain('**Request Parameters**')
    expect(mdEn).toContain('**Responses**')
    expect(mdEn).toMatch(/> Exported by YaoDoc · \d{4}-\d{2}-\d{2}/)
    // 演示应用的 description 中可能包含「请求参数」字样（业务内容），因此只断言工具生成的标题 / 表头
    expect(mdEn).not.toContain('**请求参数**')
    expect(mdEn).not.toContain('**响应状态**')
    expect(mdEn).not.toContain('| 参数名称 |')
    expect(mdEn).not.toContain('由 YaoDoc 导出')
    // 业务内容一致：接口标题行（方法 + 路径 + 摘要）在两种导出中完全相同
    expect(headings(mdEn)).toEqual(headings(mdZh))
    expect(mdEn).toContain('| Yes |')
    expect(mdZh).toContain('| 是 |')
  })

  it('translatorFor 锁定语言：切换界面语言后仍按锁定语言输出；默认标题按导出语言回退', () => {
    const locked = translatorFor('en-US')
    setLocale('zh-CN', { persist: false })
    expect(locked('export.paramsTitle')).toBe('Request Parameters')
    expect(locked('app.apiDocs')).toBe('API Docs')
    expect(resolveDocTitle({ info: { title: '', version: '' }, openapi: '3.1.0', paths: {} } as unknown as OpenAPISpec, {}, locked)).toBe('API Docs')
    expect(resolveDocTitle(spec, {}, zh)).toBe(spec.info.title) // 业务标题优先
    setLocale('en-US', { persist: false })
    expect(zh('export.paramsTitle')).toBe('请求参数')
    setLocale('zh-CN', { persist: false })
  })

  it('单接口导出同样按导出语言渲染，默认标题回退', () => {
    const epZh = buildEndpointMarkdown(firstEndpoint, { ...spec, info: { ...spec.info, title: '' } }, zh)
    const epEn = buildEndpointMarkdown(firstEndpoint, { ...spec, info: { ...spec.info, title: '' } }, en)
    expect(epZh.startsWith('# API 文档')).toBe(true)
    expect(epEn.startsWith('# API Docs')).toBe(true)
    expect(headings(epZh)).toEqual(headings(epEn))
  })

  it('「(未分组)」分组标题按导出语言；HTML 的 lang 与字体栈适配语言', () => {
    const ungrouped = {
      openapi: '3.1.0',
      info: { title: 'T', version: '1' },
      paths: { '/c': { get: { summary: 'C' } } }
    } as unknown as OpenAPISpec
    const g = normalizeSpec(ungrouped, {})
    expect(buildFullMarkdown(g, ungrouped, {}, zh)).toContain('## (未分组)')
    expect(buildFullMarkdown(g, ungrouped, {}, en)).toContain('## (Ungrouped)')

    const zhHtml = markdownToHtml('# 标题', '订单服务 API', 'zh-CN')
    expect(zhHtml).toContain('<html lang="zh-CN">')
    expect(zhHtml).toContain('<title>订单服务 API</title>')
    expect(zhHtml).toContain('-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif')
    const enHtml = markdownToHtml('# Title', 'Order API', 'en-US')
    expect(enHtml).toContain('<html lang="en-US">')
    expect(enHtml).toContain('"Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif')
    // 导出 HTML 仍禁用原始 HTML
    expect(markdownToHtml('<script>alert(1)</script>', 't', 'en-US')).not.toContain('<script>')
  })
})
