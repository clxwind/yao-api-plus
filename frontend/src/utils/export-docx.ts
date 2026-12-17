import {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  AlignmentType
} from 'docx'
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
import { safeFileName, downloadBlob, resolveDocTitle } from './export-md'
import type { Translate } from '@/i18n'
import { isUngrouped } from './openapi-normalize'

// 离线导出 Word：由已加载的 spec 在前端生成真实 .docx，零后端依赖。
// 与 Markdown/HTML 导出同源；工具生成的表头 / 章节标题 / 提示按传入的翻译函数
// 以导出启动时锁定的语言渲染，业务内容原样输出。

const HEADER_FILL = 'F5F7FA'
const CODE_FILL = 'F4F4F5'

const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: 'E4E7ED' }
function tableBorders() {
  return {
    top: thinBorder,
    bottom: thinBorder,
    left: thinBorder,
    right: thinBorder,
    insideHorizontal: thinBorder,
    insideVertical: thinBorder
  }
}

function headerCell(text: string): TableCell {
  return new TableCell({
    shading: { type: ShadingType.SOLID, color: HEADER_FILL, fill: HEADER_FILL },
    children: [new Paragraph({ children: [new TextRun({ text, bold: true })] })]
  })
}

function cell(text: string): TableCell {
  return new TableCell({
    children: [new Paragraph({ text: text || '-' })]
  })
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

function paramsTable(params: ParameterObject[], t: Translate): Table | null {
  if (!params.length) return null
  const header = new TableRow({
    tableHeader: true,
    children: [t('export.columns.name'), t('export.columns.description'), t('export.columns.in'), t('export.columns.required'), t('export.columns.type')].map(headerCell)
  })
  const rows = params.map(
    (p) =>
      new TableRow({
        children: [
          cell(p.name),
          cell(p.description ?? '-'),
          cell(p.in),
          cell(p.required ? t('common.yes') : t('common.no')),
          cell(schemaTypeName(p.schema))
        ]
      })
  )
  return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: tableBorders(), rows: [header, ...rows] })
}

function requestBodySection(op: OperationObject, spec: OpenAPISpec | null, t: Translate): Paragraph[] {
  if (!op.requestBody) return []
  const rb: RequestBodyObject | null = isRef(op.requestBody)
    ? resolveRef(op.requestBody.$ref, spec)
    : op.requestBody
  if (!rb) return []
  const json = rb.content?.['application/json']
  const name = json ? schemaTypeName(json.schema) : 'application/json'
  const req = rb.required ? t('export.requiredMarker') : ''
  return [
    new Paragraph({ children: [new TextRun({ text: `${t('export.requestBody')} ${req} ${name}`, bold: true })] })
  ]
}

function responseBlocks(
  op: OperationObject,
  spec: OpenAPISpec | null,
  t: Translate
): { table: Table | null; example: Paragraph[] } {
  const entries = Object.entries(op.responses ?? {})
  if (!entries.length) return { table: null, example: [] }

  const header = new TableRow({
    tableHeader: true,
    children: [t('export.columns.code'), t('export.columns.description'), t('export.columns.schema')].map(headerCell)
  })
  const rows = entries.map(([code, r]) => {
    const resp: ResponseObject = isRef(r) ? (resolveRef(r.$ref, spec) ?? {}) : r
    const json = resp.content?.['application/json']
    const schema = json ? schemaTypeName(json.schema) : '-'
    return new TableRow({
      children: [cell(code), cell(resp.description ?? '-'), cell(schema)]
    })
  })
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tableBorders(),
    rows: [header, ...rows]
  })

  let example: Paragraph[] = []
  for (const [, r] of entries) {
    const resp: ResponseObject = isRef(r) ? (resolveRef(r.$ref, spec) ?? {}) : r
    const json = resp.content?.['application/json']
    if (json) {
      const ex = generateExample(json.schema, spec)
      if (ex !== null && ex !== undefined) {
        example = [
          new Paragraph({ children: [new TextRun({ text: t('export.exampleTitle'), bold: true })] }),
          new Paragraph({
            shading: { type: ShadingType.SOLID, color: CODE_FILL, fill: CODE_FILL },
            children: [
              new TextRun({ text: JSON.stringify(ex, null, 2), font: 'Consolas' })
            ]
          })
        ]
        break
      }
    }
  }
  return { table, example }
}

function endpointBlocks(ep: Endpoint, spec: OpenAPISpec | null, t: Translate): (Paragraph | Table)[] {
  const op = ep.operation
  const out: (Paragraph | Table)[] = []

  out.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_3,
      children: [
        new TextRun({ text: `${ep.method.toUpperCase()} ${ep.path}`, bold: true }),
        ...(ep.summary ? [new TextRun({ text: `  —  ${ep.summary}` })] : [])
      ]
    })
  )

  const desc = ep.description || op.description
  if (desc) out.push(new Paragraph({ text: desc }))

  const pt = paramsTable(resolveParams(op, spec), t)
  if (pt) {
    out.push(new Paragraph({ children: [new TextRun({ text: t('export.paramsTitle'), bold: true })] }))
    out.push(pt)
  }

  out.push(...requestBodySection(op, spec, t))

  const { table, example } = responseBlocks(op, spec, t)
  if (table) {
    out.push(new Paragraph({ children: [new TextRun({ text: t('export.statusTitle'), bold: true })] }))
    out.push(table)
  }
  out.push(...example)

  return out
}

function buildDocument(
  groups: TagGroup[],
  spec: OpenAPISpec | null,
  config: DocConfig,
  t: Translate,
  single?: Endpoint
): Document {
  const info = spec?.info
  const title = resolveDocTitle(spec, config, t)
  const version = info?.version ?? ''
  const desc = (info?.description ?? '').replace(/^\s*#\s+[^\n]*\n+/, '').trim()
  const date = new Date().toISOString().slice(0, 10)

  const children: (Paragraph | Table)[] = []
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: `${title}${version ? ` (v${version})` : ''}` })]
    })
  )
  if (desc) children.push(new Paragraph({ text: desc }))
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: t('export.generatedBy', { date }), italics: true, color: '909399' })]
    })
  )

  if (single) {
    children.push(...endpointBlocks(single, spec, t))
  } else {
    for (const g of groups) {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: isUngrouped(g.name) ? t('group.ungrouped') : g.name })] }))
      if (g.description) children.push(new Paragraph({ text: g.description }))
      for (const ep of g.endpoints) children.push(...endpointBlocks(ep, spec, t))
    }
  }

  return new Document({ sections: [{ children }] })
}

export async function buildFullDocx(
  groups: TagGroup[],
  spec: OpenAPISpec | null,
  config: DocConfig,
  t: Translate
): Promise<void> {
  const base = safeFileName(config.title ?? spec?.info.title ?? 'api')
  const date = new Date().toISOString().slice(0, 10)
  const doc = buildDocument(groups, spec, config, t)
  const blob = await Packer.toBlob(doc)
  downloadBlob(`${base}-${date}.docx`, blob)
}

export async function buildEndpointDocx(
  ep: Endpoint,
  spec: OpenAPISpec | null,
  config: DocConfig,
  t: Translate
): Promise<void> {
  const base = safeFileName(config.title ?? spec?.info.title ?? 'api')
  const epName = ep.id.replace(/[^\w-]+/g, '_')
  const doc = buildDocument([], spec, config, t, ep)
  const blob = await Packer.toBlob(doc)
  downloadBlob(`${base}-${epName}.docx`, blob)
}
