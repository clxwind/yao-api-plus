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
import { isRef, schemaTypeName, generateExample, resolveRef } from './schema'

// 离线导出：由已加载的 spec 在前端生成 Markdown / HTML，零后端依赖。
// 设计文档 §6.4 / §5 前端 MVP「离线导出 Markdown（前端生成）」。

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

function paramsTable(params: ParameterObject[]): string {
  if (!params.length) return ''
  const rows = params.map(
    (p) =>
      `| ${mdEscapeCell(p.name)} | ${mdEscapeCell(p.description ?? '-')} | ${mdEscapeCell(
        p.in
      )} | ${p.required ? '是' : '否'} | ${mdEscapeCell(schemaTypeName(p.schema))} |`
  )
  return [
    '| 参数名称 | 参数说明 | 参数位置 | 是否必须 | 数据类型 |',
    '| --- | --- | --- | --- | --- |',
    ...rows
  ].join('\n')
}

function requestBodySection(op: OperationObject, spec: OpenAPISpec | null): string {
  if (!op.requestBody) return ''
  const rb: RequestBodyObject | null = isRef(op.requestBody)
    ? resolveRef(op.requestBody.$ref, spec)
    : op.requestBody
  if (!rb) return ''
  const json = rb.content?.['application/json']
  const name = json ? schemaTypeName(json.schema) : 'application/json'
  const req = rb.required ? '（必填）' : ''
  const desc = rb.description ? `\n\n${rb.description}\n` : ''
  return `**请求体** ${req} ${name}${desc}`
}

function responseSection(
  op: OperationObject,
  spec: OpenAPISpec | null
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
    '**响应状态**',
    '',
    '| 状态码 | 说明 | Schema |',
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
        example = '**响应示例**\n\n```json\n' + JSON.stringify(ex, null, 2) + '\n```'
        break
      }
    }
  }
  return { table, example }
}

function endpointMarkdown(ep: Endpoint, spec: OpenAPISpec | null): string {
  const op = ep.operation
  const lines: string[] = []

  lines.push(`### ${ep.method.toUpperCase()} ${ep.path}${ep.summary ? ` — ${ep.summary}` : ''}`)
  lines.push('')
  const desc = ep.description || op.description
  if (desc) {
    lines.push(desc)
    lines.push('')
  }

  const pt = paramsTable(resolveParams(op, spec))
  if (pt) lines.push('**请求参数**', '', pt, '')

  const rb = requestBodySection(op, spec)
  if (rb) lines.push(rb, '')

  const { table, example } = responseSection(op, spec)
  if (table) lines.push(table, '')
  if (example) lines.push(example, '')

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function buildFullMarkdown(
  groups: TagGroup[],
  spec: OpenAPISpec | null,
  config: DocConfig
): string {
  const info = spec?.info
  const title = config.title ?? info?.title ?? 'API 文档'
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
  out.push(`> 由 yao-api-plus 导出 · ${date}`)
  out.push('')
  out.push('---')
  out.push('')

  for (const g of groups) {
    out.push(`## ${g.name}`)
    if (g.description) {
      out.push('')
      out.push(g.description)
    }
    out.push('')
    for (const ep of g.endpoints) {
      out.push(endpointMarkdown(ep, spec))
      out.push('---')
      out.push('')
    }
  }

  return out.join('\n')
}

export function buildEndpointMarkdown(ep: Endpoint, spec: OpenAPISpec | null): string {
  const title = spec?.info.title ?? 'API 文档'
  return [`# ${title}`, '', '---', '', endpointMarkdown(ep, spec)].join('\n')
}

export function markdownToHtml(markdown: string, title: string): string {
  const body = md.render(markdown)
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; color: #1f2329; line-height: 1.7; }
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

// 以打印方式导出 PDF：新窗口渲染自带样式的 HTML 后调用浏览器打印，
// 用户在打印对话框选择「另存为 PDF」即可得到文件。零额外依赖、保真度高。
// 若浏览器拦截弹窗，则退化为下载 HTML。
export function openPrintWindow(markdown: string, title: string): void {
  const html = markdownToHtml(markdown, title)
  const w = window.open('', '_blank')
  if (!w) {
    downloadText(`${safeFileName(title)}.html`, html, 'text/html;charset=utf-8')
    return
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
  w.onafterprint = () => w.close()
  // 等待渲染完成后触发打印（部分浏览器 document.write 后需一点延迟）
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
