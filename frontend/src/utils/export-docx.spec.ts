/**
 * Word 导出：YaoDoc 生成的表头、章节标题与说明按导出启动时锁定的语言渲染；业务内容原样。
 * 拦截下载后用 JSZip（docx 的打包依赖）解包读取 word/document.xml 文本进行断言，不依赖文件系统。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import * as exportMd from './export-md'
import { buildEndpointDocx, buildFullDocx } from './export-docx'
import { normalizeSpec } from './openapi-normalize'
import { setLocale, translatorFor } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'
import demoJson from './__fixtures__/demo-openapi.json'

const spec = demoJson as unknown as OpenAPISpec
const groups = normalizeSpec(spec, {})
const firstEndpoint = groups[0].endpoints[0]

let documentXml = ''
const textNodes = () => Array.from(documentXml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)).map((m) => m[1])

async function exportText(run: () => Promise<void>): Promise<string[]> {
  await run()
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  documentXml = await zip.file('word/document.xml')!.async('string')
  return textNodes()
}

let blob: Blob

describe('export-docx · 导出语言', () => {
  beforeEach(() => {
    blob = new Blob()
    vi.spyOn(exportMd, 'downloadBlob').mockImplementation((_name, b) => {
      blob = b
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('中文导出：表头 / 章节标题 / 生成说明为中文，业务标题与接口标题原样', async () => {
    const texts = await exportText(() => buildFullDocx(groups, spec, { title: '订单服务 API' }, translatorFor('zh-CN')))
    expect(texts.some((t) => t.startsWith('订单服务 API'))).toBe(true) // 标题与版本号在同一文本节点
    for (const h of ['参数名称', '参数说明', '参数位置', '是否必须', '数据类型']) expect(texts, h).toContain(h)
    expect(texts).toContain('请求参数')
    expect(texts).toContain('响应状态')
    expect(texts.some((t) => t.startsWith('由 YaoDoc 导出'))).toBe(true)
    expect(texts.some((t) => t.includes(firstEndpoint.path))).toBe(true)
    expect(texts).toContain('是')
  })

  it('英文导出：表头 / 章节标题英文；业务内容与中文导出一致，不含中文工具文案', async () => {
    const texts = await exportText(() => buildFullDocx(groups, spec, { title: '订单服务 API' }, translatorFor('en-US')))
    for (const h of ['Name', 'Description', 'In', 'Required', 'Type']) expect(texts, h).toContain(h)
    expect(texts).toContain('Request Parameters')
    expect(texts).toContain('Responses')
    expect(texts.some((t) => t.startsWith('Exported by YaoDoc'))).toBe(true)
    expect(texts.some((t) => t.includes(firstEndpoint.path))).toBe(true)
    expect(texts.some((t) => t.startsWith('订单服务 API'))).toBe(true) // 标题与版本号在同一文本节点
    expect(texts).not.toContain('请求参数')
    expect(texts).not.toContain('响应状态')
    expect(texts).toContain('Yes')
  })

  it('单接口导出同样按导出语言渲染', async () => {
    const texts = await exportText(() => buildEndpointDocx(firstEndpoint, spec, { title: '订单服务 API' }, translatorFor('en-US')))
    expect(texts.some((t) => t.includes(firstEndpoint.path))).toBe(true)
    expect(texts.some((t) => t.startsWith('Exported by YaoDoc'))).toBe(true)
    expect(texts).not.toContain('请求参数')
    expect(texts).not.toContain('响应状态')
  })

  it('异步打包过程中切换界面语言，不影响已锁定的导出语言', async () => {
    setLocale('zh-CN', { persist: false })
    // 启动导出（锁定英文），在打包尚未完成时切换界面语言
    const pending = buildFullDocx(groups, spec, { title: '订单服务 API' }, translatorFor('en-US'))
    setLocale('zh-CN', { persist: false })
    setLocale('en-US', { persist: false })
    await pending
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const texts = Array.from((await zip.file('word/document.xml')!.async('string')).matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)).map((m) => m[1])
    expect(texts).toContain('Request Parameters')
    expect(texts).not.toContain('请求参数')
    setLocale('zh-CN', { persist: false })
  })
})
