import MarkdownIt from 'markdown-it'
import type {
  OpenAPISpec,
  DocConfig,
  TagGroup,
  Endpoint,
  ParameterObject,
  RequestBodyObject,
  ResponseObject,
  OperationObject
} from '@/types/openapi'
import type { LocaleCode, Translate } from '@/i18n'
import { isUngrouped } from './openapi-normalize'
import { isRef, schemaTypeName, generateExample, resolveRef } from './schema'

// 离线导出：由已加载的 spec 在前端生成 Markdown / HTML，零后端依赖。
// 设计文档 §6.4 / §5 前端 MVP「离线导出 Markdown（前端生成）」。
//
// 国际化：导出中由 YaoDoc 生成的表头、章节标题与提示通过传入的翻译函数按**导出启动时锁定的语言**
// 渲染（调用方使用 i18n.translatorFor(locale)），避免异步导出过程中切换语言造成同一文档中英混排；
// 接口名称、描述、示例等业务内容原样输出。

// 导出 HTML / 打印 PDF：禁用原始 HTML（描述中的 <script>/<img onerror> 等不得进入导出文件），
// markdown-it 默认会转义 HTML 并拦截 javascript: 链接
const md = new MarkdownIt({ html: false, linkify: true })

/** HTML 文本/属性转义（用于 <title> 等非 markdown 位置） */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function mdEscapeCell(s: unknown): string {
  return String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n+/g, ' ')
    .trim()
}

// 去掉 info.description 里可能自带的 H1 标题行，避免与导出标题重复。
function stripLeadingH1(desc: string): string {
  return desc.replace(/^\s*#\s+[^\n]*\n+/, '').trim()
}

function resolveParams(op: OperationObject, spec: OpenAPISpec | null): ParameterObject[] {
  const out: ParameterObject[] = []
  for (const p of op.parameters ?? []) {
    if (isRef(p)) {
      const r = resolveRef<ParameterObject>(p.$ref, spec)
      if (r) out.push(r)
    } else {
      out.push(p)
    }
  }
  return out
}

/** 分组标题：工具生成的「(未分组)」按导出语言显示，业务分组名原样 */
function groupTitle(name: string, t: Translate): string {
  return isUngrouped(name) ? t('group.ungrouped') : name
}

function paramsTable(params: ParameterObject[], t: Translate): string {
  if (!params.length) return ''
  const rows = params.map(
    (p) =>
      `| ${mdEscapeCell(p.name)} | ${mdEscapeCell(p.description ?? '-')} | ${mdEscapeCell(
        p.in
      )} | ${p.required ? t('common.yes') : t('common.no')} | ${mdEscapeCell(schemaTypeName(p.schema))} |`
  )
  return [
    `| ${t('export.columns.name')} | ${t('export.columns.description')} | ${t('export.columns.in')} | ${t('export.columns.required')} | ${t('export.columns.type')} |`,
    '| --- | --- | --- | --- | --- |',
    ...rows
  ].join('\n')
}

function requestBodySection(op: OperationObject, spec: OpenAPISpec | null, t: Translate): string {
  if (!op.requestBody) return ''
  const rb: RequestBodyObject | null = isRef(op.requestBody)
    ? resolveRef(op.requestBody.$ref, spec)
    : op.requestBody
  if (!rb) return ''
  const json = rb.content?.['application/json']
  const name = json ? schemaTypeName(json.schema) : 'application/json'
  const req = rb.required ? t('export.requiredMarker') : ''
  const desc = rb.description ? `\n\n${rb.description}\n` : ''
  return `**${t('export.requestBody')}** ${req} ${name}${desc}`
}

function responseSection(
  op: OperationObject,
  spec: OpenAPISpec | null,
  t: Translate
): { table: string; example: string } {
  const entries = Object.entries(op.responses ?? {})
  if (!entries.length) return { table: '', example: '' }

  const rows = entries.map(([code, r]) => {
    const resp: ResponseObject = isRef(r) ? (resolveRef(r.$ref, spec) ?? {}) : r
    const json = resp.content?.['application/json']
    const schema = json ? schemaTypeName(json.schema) : '-'
    return `| ${code} | ${mdEscapeCell(resp.description ?? '-')} | ${mdEscapeCell(schema)} |`
  })
  const table = [
    `**${t('export.statusTitle')}**`,
    '',
    `| ${t('export.columns.code')} | ${t('export.columns.description')} | ${t('export.columns.schema')} |`,
    '| --- | --- | --- |',
    ...rows
  ].join('\n')

  let example = ''
  for (const [, r] of entries) {
    const resp: ResponseObject = isRef(r) ? (resolveRef(r.$ref, spec) ?? {}) : r
    const json = resp.content?.['application/json']
    if (json) {
      const ex = generateExample(json.schema, spec)
      if (ex !== null && ex !== undefined) {
        example = `**${t('export.exampleTitle')}**\n\n\`\`\`json\n` + JSON.stringify(ex, null, 2) + '\n```'
        break
      }
    }
  }
  return { table, example }
}

function endpointMarkdown(ep: Endpoint, spec: OpenAPISpec | null, t: Translate): string {
  const op = ep.operation
  const lines: string[] = []

  lines.push(`### ${ep.method.toUpperCase()} ${ep.path}${ep.summary ? ` — ${ep.summary}` : ''}`)
  lines.push('')
  const desc = ep.description || op.description
  if (desc) {
    lines.push(desc)
    lines.push('')
  }

  const pt = paramsTable(resolveParams(op, spec), t)
  if (pt) lines.push(`**${t('export.paramsTitle')}**`, '', pt, '')

  const rb = requestBodySection(op, spec, t)
  if (rb) lines.push(rb, '')

  const { table, example } = responseSection(op, spec, t)
  if (table) lines.push(table, '')
  if (example) lines.push(example, '')

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/** 非空字符串视为有效标题（空白视为未配置，与浏览器标题的判定一致） */
function validTitle(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** 文档标题：业务配置 / OpenAPI 标题优先，均无时回退为工具自身的默认标题（按导出语言） */
export function resolveDocTitle(spec: OpenAPISpec | null, config: DocConfig, t: Translate): string {
  return validTitle(config.title) ?? validTitle(spec?.info?.title) ?? t('app.apiDocs')
}

export function buildFullMarkdown(
  groups: TagGroup[],
  spec: OpenAPISpec | null,
  config: DocConfig,
  t: Translate
): string {
  const info = spec?.info
  const title = resolveDocTitle(spec, config, t)
  const version = info?.version ?? ''
  const desc = stripLeadingH1(info?.description ?? '')
  const date = new Date().toISOString().slice(0, 10)

  const out: string[] = []
  out.push(`# ${title}${version ? ` (v${version})` : ''}`)
  out.push('')
  if (desc) {
    out.push(desc)
    out.push('')
  }
  out.push(`> ${t('export.generatedBy', { date })}`)
  out.push('')
  out.push('---')
  out.push('')

  for (const g of groups) {
    out.push(`## ${groupTitle(g.name, t)}`)
    if (g.description) {
      out.push('')
      out.push(g.description)
    }
    out.push('')
    for (const ep of g.endpoints) {
      out.push(endpointMarkdown(ep, spec, t))
      out.push('---')
      out.push('')
    }
  }

  return out.join('\n')
}

export function buildEndpointMarkdown(ep: Endpoint, spec: OpenAPISpec | null, t: Translate): string {
  const title = resolveDocTitle(spec, {}, t)
  return [`# ${title}`, '', '---', '', endpointMarkdown(ep, spec, t)].join('\n')
}

/** 导出 HTML 的字体栈：按语言选择首选字体，中英文均可正常渲染 */
function exportFontFamily(locale: LocaleCode): string {
  if (locale === 'zh-CN') return '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif'
}

export function markdownToHtml(markdown: string, title: string, locale: LocaleCode): string {
  const body = md.render(markdown)
  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
body { font-family: ${exportFontFamily(locale)}; max-width: 960px; margin: 24px auto; padding: 0 16px; color: #1f2329; line-height: 1.7; }
h1 { border-bottom: 2px solid #409eff; padding-bottom: 8px; }
h2 { border-bottom: 1px solid #e4e7ed; padding-bottom: 6px; margin-top: 32px; }
h3 { margin-top: 24px; color: #409eff; }
code { background: #f4f4f5; padding: 2px 6px; border-radius: 4px; font-size: 13px; }
pre { background: #f4f4f5; padding: 16px; border-radius: 8px; overflow-x: auto; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 14px; }
th, td { border: 1px solid #e4e7ed; padding: 8px 12px; text-align: left; }
th { background: #f5f7fa; }
blockquote { color: #909399; border-left: 4px solid #dcdfe6; margin: 12px 0; padding: 4px 12px; }
@media print {
@page { margin: 14mm; }
body { margin: 0; color: #000; }
h1, h2, h3 { page-break-after: avoid; }
pre, table, blockquote { page-break-inside: avoid; }
a { color: inherit; text-decoration: none; }
}
</style>
</head>
<body>
${body}
</body>
</html>`
}

export function openPrintWindow(markdown: string, title: string, locale: LocaleCode): void {
  const html = markdownToHtml(markdown, title, locale)
  const w = window.open('', '_blank')
  if (!w) {
    downloadText(`${safeFileName(title)}.html`, html, 'text/html;charset=utf-8')
    return
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
  w.onafterprint = () => w.close()

  const trigger = () => {
    w.focus()
    w.print()
  }
  if (w.document.readyState === 'complete') {
    setTimeout(trigger, 250)
  } else {
    w.onload = () => setTimeout(trigger, 250)
  }
}

export function safeFileName(title: string): string {
  return (
    title
      .replace(/[^\w一-龥-]+/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 60) || 'api'
  )
}

export function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
