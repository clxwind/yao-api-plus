<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import { CopyDocument } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import type { Endpoint, ParameterLocation } from '@/types/openapi'
import MethodBadge from './MethodBadge.vue'
import TryItOut from './TryItOut.vue'
import SchemaFieldTable from './SchemaFieldTable.vue'
import SchemaExample from './SchemaExample.vue'
import { exampleUnavailable, generateExampleResult } from '@/utils/schema'
import {
  buildFieldNode,
  fieldConstraintItems,
  fieldDefaultText,
  fieldTypeLabel,
  isFileField,
  preferredContentType,
  resolveOperationParameters,
  resolveRequestBody,
  resolveResponses,
  shortRefName
} from '@/utils/schema-parse'
import type { FieldNode, ResolvedMediaType, ResolvedParameter, ResolvedResponse } from '@/utils/schema-parse'
import { useDocStore } from '@/store/doc'
import { appendPath, resolveEffectiveBaseUrl, type BaseUrlContext } from '@/utils/baseUrl'
import {
  constraintTag,
  formatMessage,
  tagText,
  useI18n,
  type MessageDescriptor,
  type MessageKey,
  type Tag
} from '@/i18n'

const props = defineProps<{ endpoint: Endpoint }>()
const doc = useDocStore()
const { t } = useI18n()

const md = new MarkdownIt()
const op = computed(() => props.endpoint.operation)
const activeTab = ref('doc')

// 文档页内层标签：请求参数（含请求体）/ 响应状态 / 响应参数
const docSectionTab = ref('')
const docSectionTabs = computed(() => {
  const tabs: string[] = []
  if (paramGroups.value.length || requestBody.value) tabs.push('params')
  if (responses.value.length) tabs.push('status')
  if (responses.value.some((r) => r.mediaTypes.some((m) => m.field))) tabs.push('schema')
  return tabs
})

// 切换接口时重置回「文档」标签（组件实例被复用时 activeTab 不会自动回到初始值）
watch(
  () => props.endpoint.id,
  () => {
    activeTab.value = 'doc'
    docSectionTab.value = docSectionTabs.value[0] ?? ''
    // Script 与调试区共享的地址状态：切换接口时恢复该接口的自动解析与默认请求路径
    baseUrl.value = ''
    requestPath.value = props.endpoint.path
    resetRequestSelection()
    resetResponseSelection()
  }
)
onMounted(() => {
  docSectionTab.value = docSectionTabs.value[0] ?? ''
})

const renderedDescription = computed(() =>
  props.endpoint.description ? md.render(props.endpoint.description) : ''
)

// ---------------------------------------------------------------------------
// 请求参数：PathItem + Operation 合并，按来源分组
// ---------------------------------------------------------------------------
// 分组名在渲染时按语言翻译（endpoint.paramGroups.*）
const PARAM_GROUP_ORDER: ParameterLocation[] = ['path', 'query', 'header', 'cookie']

interface ParamRow {
  key: string
  param: ResolvedParameter
  node: FieldNode
  typeText: string
  defaultText: string
  /** 说明列标签（约束 / 文件 / 废弃 / 覆盖 / 未解析），渲染时翻译 */
  items: Tag[]
}

const allParams = computed(() =>
  resolveOperationParameters(doc.spec?.paths?.[props.endpoint.path], op.value, doc.spec)
)

const paramGroups = computed(() => {
  const groups: { in: ParameterLocation; label: string; rows: ParamRow[] }[] = []
  for (const loc of PARAM_GROUP_ORDER) {
    const list = allParams.value.filter((p) => p.in === loc)
    if (!list.length) continue
    const rows = list.map((p) => {
      const node = p.unresolvable
        ? buildFieldNode({ $ref: p.ref ?? '#' }, doc.spec, p.name, `param:${p.key}`, undefined)
        : buildFieldNode(p.schema ?? true, doc.spec, p.name, `param:${p.key}`, p.required)
      return {
        key: p.key,
        param: p,
        node,
        typeText: p.unresolvable ? `${shortRefName(p.ref) || 'unknown'}` : fieldTypeLabel(node),
        defaultText: fieldDefaultText(node),
        items: [
          ...(p.overriddenBy === 'operation' ? [{ key: 'schema.overriddenByOperation' as MessageKey }] : []),
          ...(node.kind === 'unresolvable' ? [{ key: 'schema.unresolvableRef' as MessageKey, tone: 'warn' as const }] : []),
          ...(isFileField(node)
            ? [
                node.contentMediaType
                  ? { key: 'schema.file' as MessageKey, params: { type: node.contentMediaType }, tone: 'info' as const }
                  : { key: 'schema.fileBinary' as MessageKey, tone: 'info' as const }
              ]
            : []),
          ...(p.deprecated || node.deprecated ? [{ key: 'schema.deprecated' as MessageKey, tone: 'warn' as const }] : []),
          ...fieldConstraintItems(node).map(constraintTag)
        ]
      }
    })
    groups.push({ in: loc, label: t(`endpoint.paramGroups.${loc}`), rows })
  }
  return groups
})

// ---------------------------------------------------------------------------
// 请求体：RequestBody 对象引用 vs content schema 引用；多 Content-Type
// ---------------------------------------------------------------------------
interface ExampleResult {
  text: string
  source: 'declared' | 'generated' | 'none'
  /** 无法生成的原因（语言无关描述符，渲染时翻译） */
  reason?: MessageDescriptor
}

function isJsonContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase()
  return ct === 'application/json' || ct.endsWith('+json')
}

function stringify(value: unknown, contentType = 'application/json'): string {
  // 非 JSON 媒体类型（text/plain、xml 等）的字符串示例按原文展示，不加 JSON 引号
  if (!isJsonContentType(contentType) && typeof value === 'string') return value
  try {
    return typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

/** 示例优先级：media.example > media.examples > schema.example > schema.examples > 自动生成 */
function pickExample(media: ResolvedMediaType): ExampleResult {
  if (media.example !== undefined) return { text: stringify(media.example, media.contentType), source: 'declared' }
  if (media.examples) {
    for (const e of Object.values(media.examples)) {
      const ex = e as { value?: unknown; $ref?: string } | undefined
      if (ex && !ex.$ref && ex.value !== undefined) {
        return { text: stringify(ex.value, media.contentType), source: 'declared' }
      }
    }
  }
  const info = media.info
  if (info.example !== undefined) return { text: stringify(info.example, media.contentType), source: 'declared' }
  if (info.examples && info.examples.length) return { text: stringify(info.examples[0], media.contentType), source: 'declared' }
  // 自动生成：区分「实际示例值 null / false / 0 / ''」与「无法生成」
  const generated = generateExampleResult(media.info.raw, doc.spec)
  if (generated.status === 'unavailable') return { text: '', source: 'none', reason: exampleUnavailable(generated.reason) }
  return { text: stringify(generated.value, media.contentType), source: 'generated' }
}

const requestBody = computed(() => resolveRequestBody(op.value.requestBody, doc.spec))
const reqContentType = ref('')
const reqMedia = computed(() => requestBody.value?.mediaTypes.find((m) => m.contentType === reqContentType.value))
const reqField = computed(() => reqMedia.value?.field)
const NO_SCHEMA: MessageDescriptor = { key: 'example.unavailable.no-schema' }
const reqExample = computed<ExampleResult>(() =>
  reqMedia.value ? pickExample(reqMedia.value) : { text: '', source: 'none', reason: NO_SCHEMA }
)

function resetRequestSelection(): void {
  const body = requestBody.value
  reqContentType.value = body?.preferredContentType ?? body?.mediaTypes[0]?.contentType ?? ''
}
watch(
  () => requestBody.value,
  () => resetRequestSelection(),
  { immediate: true }
)

/** 请求体根节点是否为「无结构」类型（基础类型 / Any / 布尔 / 未解析），此时不渲染字段树 */
const reqIsUnstructured = computed(() => {
  const f = reqField.value
  if (!f) return false
  return ['primitive', 'any', 'never', 'unresolvable', 'recursive'].includes(f.kind)
})

// 兼容 Script 代码生成所需的旧名称
const bodyExampleText = computed(() => reqExample.value.text)

// ---------------------------------------------------------------------------
// 响应：多状态码、各自独立 Schema、多 Content-Type、响应 Header
// ---------------------------------------------------------------------------
const responses = computed(() => resolveResponses(op.value.responses, doc.spec))
const respStatus = ref('')
const respSelected = computed(() => responses.value.find((r) => r.status === respStatus.value))
const respContentType = ref('')
const respMedia = computed(() => respSelected.value?.mediaTypes.find((m) => m.contentType === respContentType.value))
const respExample = computed<ExampleResult>(() =>
  respMedia.value ? pickExample(respMedia.value) : { text: '', source: 'none', reason: NO_SCHEMA }
)

function resetResponseSelection(): void {
  const list = responses.value
  const success = list.find((r) => /^2\d\d$/.test(r.status)) ?? list.find((r) => r.status === 'default') ?? list[0]
  respStatus.value = success?.status ?? ''
  respContentType.value = success ? preferredContentType(success.mediaTypes.map((m) => m.contentType)) ?? '' : ''
}
watch(
  () => responses.value,
  () => resetResponseSelection(),
  { immediate: true }
)
watch(respStatus, () => {
  const sel = respSelected.value
  respContentType.value = sel ? preferredContentType(sel.mediaTypes.map((m) => m.contentType)) ?? '' : ''
})

function statusType(code: string): 'ok' | 'redirect' | 'warn' | 'err' | 'default' {
  if (code === 'default') return 'default'
  if (/^[Xx]/.test(code) || code.endsWith('XX') || code.endsWith('xx')) return 'default'
  const n = Number(code)
  if (Number.isNaN(n)) return 'default'
  if (n >= 500) return 'err'
  if (n >= 400) return 'warn'
  if (n >= 300) return 'redirect'
  return 'ok'
}

const respIsUnstructured = computed(() => {
  const f = respMedia.value?.field
  if (!f) return false
  return ['primitive', 'any', 'never', 'unresolvable', 'recursive'].includes(f.kind)
})

function respHasNoBody(r: ResolvedResponse): boolean {
  return !r.mediaTypes.length
}

// ---- Open / Script 标签 ----
const operationJson = computed(() => JSON.stringify(props.endpoint.operation, null, 2))

// 调试区与 Script 共享的地址状态（每个接口标签页由独立的 EndpointDetail 持有）
const baseUrl = ref('')
const requestPath = ref(props.endpoint.path)
const baseUrlContext = computed<BaseUrlContext>(() => ({
  spec: doc.spec,
  pathItem: doc.spec?.paths?.[props.endpoint.path],
  operation: props.endpoint.operation,
  pageOrigin: typeof location !== 'undefined' ? location.origin : '',
  rootPath: doc.config?.root_path ?? '',
  openapiUrl: doc.config?.openapi_url
}))
const effectiveBase = computed(() => resolveEffectiveBaseUrl(baseUrlContext.value, baseUrl.value))
const effectiveRequestPath = computed(() => {
  const p = requestPath.value.trim()
  return p.startsWith('/') ? p : `/${p}`
})
// 示例代码中的业务请求地址与调试区使用同一套解析结果；解析失败时明确提示，不生成误导地址
const scriptAddressError = computed(() => {
  const base = effectiveBase.value
  if (base.error) return t('endpoint.scriptAddressFailed', { reason: formatMessage(base.error) })
  if (!base.url) return t('endpoint.scriptAddressFailed', { reason: t('endpoint.scriptBaseUnresolved') })
  return ''
})
const sampleUrl = computed(() =>
  effectiveBase.value.url ? appendPath(effectiveBase.value.url, effectiveRequestPath.value) : ''
)

const scripts = computed(() => {
  const method = props.endpoint.method.toUpperCase()
  const url = sampleUrl.value
  const hasBody = !!requestBody.value?.body && !!bodyExampleText.value
  const body = bodyExampleText.value
  const curlHeaders = hasBody
    ? ` \\\n  -H 'Content-Type: ${reqContentType.value || 'application/json'}'`
    : ''
  const curlBody = hasBody
    ? ` \\\n  -d '${body.replace(/'/g, "'\\''")}'`
    : ''
  const curl = `curl -X ${method} '${url}'${curlHeaders}${curlBody}`

  const python = `import requests

url = "${url}"${hasBody ? `
headers = {"Content-Type": "${reqContentType.value || 'application/json'}"}
payload = ${body}` : ''}

response = requests.${props.endpoint.method}(url${hasBody ? ', json=payload, headers=headers' : ''})
print(response.json())`

  const javascript = `fetch("${url}", {
  method: "${method}"${hasBody ? `,
  headers: { "Content-Type": "${reqContentType.value || 'application/json'}" },
  body: JSON.stringify(${body})` : ''}
})
  .then(r => r.json())
  .then(console.log)`

  return { curl, python, javascript }
})

const scriptTab = ref('curl')
async function copyCode(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(t('common.copied'))
  } catch {
    ElMessage.error(t('common.copyFailed'))
  }
}

/** 引用解析失败原因（RequestBody / Response $ref） */
function refReasonText(reason: 'external' | 'wrong-kind' | string | undefined): string {
  const key: MessageKey = reason === 'external' ? 'endpoint.refReason.external' : reason === 'wrong-kind' ? 'endpoint.refReason.wrongKind' : 'endpoint.refReason.missing'
  return t(key)
}
</script>

<template>
  <div class="endpoint-detail">
    <div class="detail-head">
      <MethodBadge :method="endpoint.method" />
      <span class="detail-path">{{ endpoint.path }}</span>
    </div>

    <h2 v-if="endpoint.summary" class="detail-summary">{{ endpoint.summary }}</h2>
    <div v-if="renderedDescription" class="detail-desc" v-html="renderedDescription" />

    <el-tabs v-model="activeTab" class="detail-tabs">
      <el-tab-pane :label="t('endpoint.tabs.doc')" name="doc">
        <el-tabs
          v-if="docSectionTabs.length"
          v-model="docSectionTab"
          class="detail-inner-tabs"
          type="border-card"
        >
          <!-- ===================== 请求参数 ===================== -->
          <el-tab-pane v-if="docSectionTabs.includes('params')" :label="t('endpoint.sections.params')" name="params">
            <!-- 按来源分组的参数表（与字段树共用统一六列样式 .sft-*） -->
            <div v-for="g in paramGroups" :key="g.in" class="sec">
              <div class="sec-title">{{ g.label }}<span class="sec-count">{{ g.rows.length }}</span></div>
              <div class="sft">
                <div class="sft-head">
                  <span>{{ t('endpoint.columns.name') }}</span><span>{{ t('endpoint.columns.type') }}</span><span>{{ t('endpoint.columns.required') }}</span><span>{{ t('endpoint.columns.nullable') }}</span><span>{{ t('endpoint.columns.default') }}</span><span>{{ t('endpoint.columns.description') }}</span>
                </div>
                <div v-for="row in g.rows" :key="row.key" class="sft-row" :class="{ 'is-muted': row.param.unresolvable }">
                  <span class="sft-cell sft-name">
                    <span class="sft-toggle-placeholder" />
                    <span class="sft-name-text" :title="row.param.name">{{ row.param.name }}</span>
                  </span>
                  <span class="sft-cell sft-type">
                    <code :class="{ 'is-warn': row.param.unresolvable }" :title="row.typeText">{{ row.typeText }}</code>
                  </span>
                  <span class="sft-cell sft-req" :class="{ on: row.param.required }">{{ row.param.required ? t('common.yes') : t('common.no') }}</span>
                  <span class="sft-cell sft-null" :class="{ on: row.node.nullable === true }">{{ row.node.nullable === undefined ? t('common.unknown') : row.node.nullable ? t('common.yes') : t('common.no') }}</span>
                  <span class="sft-cell sft-default">
                    <code v-if="row.defaultText" :title="row.defaultText">{{ row.defaultText }}</code>
                    <template v-else>—</template>
                  </span>
                  <span class="sft-cell sft-desc">
                    <span v-if="row.param.description" class="sft-desc-text" :title="row.param.description">{{ row.param.description }}</span>
                    <span v-for="(tag, i) in row.items" :key="i" class="sft-tag" :class="tag.tone" :title="tag.raw || tagText(tag)">{{ tagText(tag) }}</span>
                  </span>
                </div>
              </div>
            </div>

            <!-- 请求体 -->
            <div v-if="requestBody" class="sec">
              <div class="rb-head">
                <span class="sec-title">{{ t('endpoint.requestBody') }}</span>
                <el-tag v-if="requestBody.required" size="small" type="danger" effect="plain">{{ t('schema.required') }}</el-tag>
                <el-tag v-else size="small" type="info" effect="plain">{{ t('schema.optional') }}</el-tag>
                <el-select
                  v-if="requestBody.mediaTypes.length > 1"
                  v-model="reqContentType"
                  size="small"
                  class="rb-ct"
                >
                  <el-option v-for="m in requestBody.mediaTypes" :key="m.contentType" :label="m.contentType" :value="m.contentType" />
                </el-select>
                <span v-else-if="reqContentType" class="rb-ct-text">{{ reqContentType }}</span>
                <span v-if="reqField?.modelName" class="rb-model">{{ t('schema.model') }}<code>{{ reqField.modelName }}</code></span>
              </div>
              <div v-if="requestBody.unresolvable" class="notice warn">
                {{ t('endpoint.bodyRefUnresolvable', { name: shortRefName(requestBody.ref) }) }}
                <span class="notice-sub">{{ t('endpoint.refReasonWrap', { reason: refReasonText(requestBody.resolution.reason) }) }}</span>
              </div>
              <template v-else-if="reqMedia">
                <div v-if="requestBody.description" class="rb-desc">{{ requestBody.description }}</div>
                <div v-if="reqMedia.info.description && reqMedia.info.description !== requestBody.description" class="rb-desc">
                  {{ reqMedia.info.description }}
                </div>
                <SchemaFieldTable
                  v-if="reqField && !reqIsUnstructured"
                  :node="reqField"
                  mode="request"
                  :default-expand-depth="1"
                />
                <div v-else-if="reqField" class="unstructured">
                  <span class="unstructured-label">{{ t('schema.type') }}</span>
                  <code class="ptype">{{ fieldTypeLabel(reqField) }}</code>
                  <span v-if="isFileField(reqField)" class="sft-tag info">{{ reqField.contentMediaType ? t('schema.file', { type: reqField.contentMediaType }) : t('schema.fileBinary') }}</span>
                  <span v-for="(tag, i) in fieldConstraintItems(reqField).map(constraintTag)" :key="i" class="sft-tag" :title="tag.raw || tagText(tag)">{{ tagText(tag) }}</span>
                  <span v-if="reqField.description" class="unstructured-desc">{{ reqField.description }}</span>
                </div>
                <div v-else class="notice">{{ t('endpoint.noSchemaForContentType') }}</div>
                <SchemaExample
                  v-if="reqMedia"
                  :title="t('endpoint.requestExample', { type: reqContentType })"
                  :text="reqExample.text"
                  :source="reqExample.source"
                  :reason="reqExample.reason"
                />
              </template>
              <div v-else class="notice">{{ t('endpoint.noRequestBody') }}</div>
            </div>
          </el-tab-pane>

          <!-- ===================== 响应状态 ===================== -->
          <el-tab-pane v-if="docSectionTabs.includes('status')" :label="t('endpoint.sections.status')" name="status">
            <div class="stable">
              <div class="stable-head">
                <span>{{ t('endpoint.statusColumns.code') }}</span><span>{{ t('endpoint.statusColumns.description') }}</span><span>{{ t('endpoint.statusColumns.contentType') }}</span><span>{{ t('endpoint.statusColumns.headers') }}</span>
              </div>
              <div
                v-for="r in responses"
                :key="r.status"
                class="stable-row"
                :class="{ active: r.status === respStatus, unresolved: r.unresolvable }"
                @click="respStatus = r.status"
              >
                <span class="scell">
                  <span class="scode" :class="`st-${statusType(r.status)}`">{{ r.status }}</span>
                </span>
                <span class="scell sdesc">
                  <template v-if="r.unresolvable">
                    {{ t('endpoint.refUnresolvable', { name: shortRefName(r.ref) }) }}
                  </template>
                  <template v-else>{{ r.description || '—' }}</template>
                </span>
                <span class="scell sct">
                  <template v-if="r.unresolvable">—</template>
                  <template v-else-if="!r.mediaTypes.length"><span class="muted">{{ t('endpoint.noResponseBody') }}</span></template>
                  <template v-else>{{ r.mediaTypes.map((m) => m.contentType).join(', ') }}</template>
                </span>
                <span class="scell sct">
                  <template v-if="!r.unresolvable && r.headers.length">{{ t('endpoint.headersCount', { count: r.headers.length }) }}</template>
                  <template v-else>—</template>
                </span>
              </div>
            </div>

            <!-- 选中状态码的响应详情 -->
            <div v-if="respSelected" class="sec resp-detail">
              <div class="rb-head">
                <span class="sec-title">{{ t('endpoint.response', { status: respSelected.status }) }}</span>
                <el-select
                  v-if="respSelected.mediaTypes.length > 1"
                  v-model="respContentType"
                  size="small"
                  class="rb-ct"
                >
                  <el-option v-for="m in respSelected.mediaTypes" :key="m.contentType" :label="m.contentType" :value="m.contentType" />
                </el-select>
                <span v-else-if="respContentType" class="rb-ct-text">{{ respContentType }}</span>
                <span v-if="respMedia?.info.refName" class="rb-model">{{ t('schema.model') }}<code>{{ respMedia.info.refName }}</code></span>
              </div>
              <div v-if="respSelected.description" class="rb-desc">{{ respSelected.description }}</div>

              <!-- 响应 Header -->
              <div v-if="respSelected.headers.length" class="headers">
                <div class="headers-title">{{ t('endpoint.responseHeaders') }}</div>
                <span v-for="h in respSelected.headers" :key="h.key" class="sft-tag header-tag" :title="h.description || h.typeText">
                  <code>{{ h.name }}</code>{{ h.typeText ? ` · ${h.typeText}` : '' }}
                </span>
              </div>

              <div v-if="respSelected.unresolvable" class="notice warn">{{ t('endpoint.responseRefUnresolvable', { name: shortRefName(respSelected.ref) }) }}</div>
              <div v-else-if="respHasNoBody(respSelected)" class="notice muted">
                {{ t('endpoint.noContent', { reason: respSelected.status === '204' ? t('endpoint.noContent204') : t('endpoint.noContentOther') }) }}
              </div>
              <template v-else-if="respMedia">
                <!-- 字段结构在「响应参数」子标签展示，此处只给引导，避免重复 -->
                <div v-if="respMedia.field && !respIsUnstructured" class="notice muted resp-structure-hint">
                  {{ t('endpoint.responseStructure') }}<code class="ptype">{{ fieldTypeLabel(respMedia.field) }}</code>
                  <span class="notice-sub">{{ t('endpoint.seeResponseParams') }}</span>
                </div>
                <div v-else-if="respMedia.field" class="unstructured">
                  <span class="unstructured-label">{{ t('schema.type') }}</span>
                  <code class="ptype">{{ fieldTypeLabel(respMedia.field) }}</code>
                  <span v-for="(tag, i) in fieldConstraintItems(respMedia.field).map(constraintTag)" :key="i" class="sft-tag" :title="tag.raw || tagText(tag)">{{ tagText(tag) }}</span>
                  <span v-if="respMedia.field.description" class="unstructured-desc">{{ respMedia.field.description }}</span>
                </div>
                <div v-else class="notice">{{ t('endpoint.noResponseSchema') }}</div>
                <SchemaExample
                  v-if="respMedia"
                  :title="t('endpoint.responseExample', { status: respSelected.status, type: respContentType })"
                  :text="respExample.text"
                  :source="respExample.source"
                  :reason="respExample.reason"
                />
              </template>
            </div>
          </el-tab-pane>

          <!-- ===================== 响应参数 ===================== -->
          <el-tab-pane v-if="docSectionTabs.includes('schema')" :label="t('endpoint.sections.schema')" name="schema">
            <el-radio-group v-model="respStatus" size="small" class="resp-switch">
              <el-radio-button v-for="r in responses" :key="r.status" :value="r.status">{{ r.status }}</el-radio-button>
            </el-radio-group>
            <div v-if="respSelected && !respSelected.unresolvable && respSelected.mediaTypes.length > 1" class="resp-ct-row">
              <span class="muted">{{ t('endpoint.contentType') }}</span>
              <el-radio-group v-model="respContentType" size="small">
                <el-radio-button v-for="m in respSelected.mediaTypes" :key="m.contentType" :value="m.contentType">{{ m.contentType }}</el-radio-button>
              </el-radio-group>
            </div>
            <div v-if="respSelected?.unresolvable" class="notice warn">{{ t('endpoint.responseRefUnresolvable', { name: shortRefName(respSelected.ref) }) }}</div>
            <div v-else-if="respSelected && respHasNoBody(respSelected)" class="notice muted">{{ t('endpoint.responseBodyNone') }}</div>
            <template v-else-if="respMedia">
              <SchemaFieldTable
                v-if="respMedia.field && !respIsUnstructured"
                :node="respMedia.field"
                mode="response"
                :default-expand-depth="2"
              />
              <div v-else-if="respMedia.field" class="unstructured">
                <span class="unstructured-label">{{ t('schema.type') }}</span>
                <code class="ptype">{{ fieldTypeLabel(respMedia.field) }}</code>
              </div>
              <div v-else class="notice">{{ t('endpoint.noResponseSchema') }}</div>
            </template>
          </el-tab-pane>
        </el-tabs>
        <div v-else class="notice">{{ t('endpoint.noDeclaration') }}</div>
      </el-tab-pane>

      <el-tab-pane :label="t('endpoint.tabs.debug')" name="debug">
        <TryItOut
          v-model:base-url="baseUrl"
          v-model:request-path="requestPath"
          :endpoint="endpoint"
        />
      </el-tab-pane>

      <el-tab-pane :label="t('endpoint.tabs.open')" name="open">
        <div class="code-card">
          <div class="code-head">
            <span class="code-lang">{{ t('endpoint.codeLang.openapi') }}</span>
            <el-button size="small" text :icon="CopyDocument" @click="copyCode(operationJson)">{{ t('common.copy') }}</el-button>
          </div>
          <pre class="code-body">{{ operationJson }}</pre>
        </div>
      </el-tab-pane>

      <el-tab-pane :label="t('endpoint.tabs.script')" name="script">
        <el-alert
          v-if="scriptAddressError"
          class="script-address-error"
          type="error"
          :closable="false"
          :title="scriptAddressError"
        />
        <el-tabs v-else v-model="scriptTab" class="detail-inner-tabs" type="border-card">
          <el-tab-pane label="cURL" name="curl">
            <div class="code-card">
              <div class="code-head">
                <span class="code-lang">cURL</span>
                <el-button size="small" text :icon="CopyDocument" @click="copyCode(scripts.curl)">{{ t('common.copy') }}</el-button>
              </div>
              <pre class="code-body">{{ scripts.curl }}</pre>
            </div>
          </el-tab-pane>
          <el-tab-pane label="Python" name="python">
            <div class="code-card">
              <div class="code-head">
                <span class="code-lang">Python requests</span>
                <el-button size="small" text :icon="CopyDocument" @click="copyCode(scripts.python)">{{ t('common.copy') }}</el-button>
              </div>
              <pre class="code-body">{{ scripts.python }}</pre>
            </div>
          </el-tab-pane>
          <el-tab-pane label="JavaScript" name="javascript">
            <div class="code-card">
              <div class="code-head">
                <span class="code-lang">JavaScript fetch</span>
                <el-button size="small" text :icon="CopyDocument" @click="copyCode(scripts.javascript)">{{ t('common.copy') }}</el-button>
              </div>
              <pre class="code-body">{{ scripts.javascript }}</pre>
            </div>
          </el-tab-pane>
        </el-tabs>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.endpoint-detail {
  max-width: 960px;
  margin: 0 auto;
}
.detail-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.detail-path {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 16px;
  font-weight: 600;
  color: var(--yaodoc-text);
}
.detail-summary {
  margin: 12px 0 4px;
  font-size: 18px;
  color: var(--yaodoc-text);
}
.detail-desc {
  color: var(--yaodoc-subtext);
  font-size: 14px;
  line-height: 1.7;
}
.detail-desc :deep(pre) {
  background: var(--yaodoc-bg);
  padding: 12px;
  border-radius: 6px;
  overflow: auto;
}
.detail-tabs {
  margin-top: 16px;
}
.detail-inner-tabs {
  margin-top: 4px;
  border-radius: var(--yaodoc-radius);
}
/* 头部按卡片圆角裁切：border-card 选中项是不透明白底矩形，不裁切会盖住顶部圆角。
   overflow 仅作用于 Tabs 头部（内部只有 Tab 项与滚动箭头，均在头部范围内），
   不影响下级内容区与其他组件；EP 的焦点轮廓为 outline-offset: -2px，不会被裁切 */
.detail-inner-tabs :deep(.el-tabs__header) {
  border-radius: var(--yaodoc-radius) var(--yaodoc-radius) 0 0;
  overflow: hidden;
}
.detail-inner-tabs :deep(.el-tabs__content) {
  padding: var(--yaodoc-space-lg);
}

/* ---- 区块 ---- */
.sec {
  margin-bottom: 18px;
}
.sec:last-child {
  margin-bottom: 0;
}
.sec-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--yaodoc-text);
}
.sec-count {
  font-size: 11px;
  font-weight: 500;
  color: var(--yaodoc-muted);
  background: var(--yaodoc-bg);
  border-radius: 9px;
  padding: 0 7px;
  line-height: 17px;
}
.rb-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 8px;
}
.rb-ct {
  width: 260px;
}
.rb-ct-text {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  color: var(--yaodoc-subtext);
  background: var(--yaodoc-bg);
  border: 1px solid var(--yaodoc-border);
  border-radius: 4px;
  padding: 1px 8px;
}
.rb-model {
  font-size: 12px;
  color: var(--yaodoc-muted);
}
.rb-model code,
.header-tag code {
  font-family: 'SFMono-Regular', Consolas, monospace;
  color: var(--yaodoc-primary);
}
.rb-desc {
  font-size: 13px;
  color: var(--yaodoc-subtext);
  margin-bottom: 8px;
}

/* ---- 参数表：复用全局 .sft-* 统一六列样式（见 styles/schema-table.css）；.sft 自带边框 ---- */
.sec > .sft {
  margin-top: 6px;
}
.ptype {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12.5px;
  color: var(--yaodoc-primary);
  background: var(--yaodoc-primary-soft2);
  padding: 1px 6px;
  border-radius: 4px;
}
.resp-structure-hint {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

/* ---- 响应状态表 ---- */
.stable {
  border: 1px solid var(--yaodoc-border);
  border-radius: var(--yaodoc-radius);
  overflow: hidden;
  margin-top: 6px;
}
.stable-head,
.stable-row {
  display: grid;
  grid-template-columns: 72px minmax(180px, 2fr) minmax(160px, 1.6fr) 90px;
  gap: 8px;
  align-items: center;
}
.stable-head {
  padding: 8px 12px;
  background: var(--yaodoc-bg);
  border-bottom: 1px solid var(--yaodoc-border);
  color: var(--yaodoc-muted);
  font-size: 12px;
  font-weight: 600;
}
.stable-row {
  padding: 7px 12px;
  border-bottom: 1px solid var(--yaodoc-border);
  cursor: pointer;
  transition: background 0.15s;
}
.stable-row:last-child {
  border-bottom: none;
}
.stable-row:hover {
  background: var(--yaodoc-primary-soft2);
}
.stable-row.active {
  background: var(--yaodoc-primary-soft);
  box-shadow: inset 3px 0 0 var(--yaodoc-primary);
}
.stable-row.unresolved {
  color: #d4860b;
}
.scell {
  min-width: 0;
  word-break: break-all;
  font-size: 13px;
  color: var(--yaodoc-subtext);
}
.scode {
  display: inline-block;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 10px;
}
.st-ok {
  color: #18a058;
  background: #e9f7ef;
}
.st-redirect {
  color: #1677ff;
  background: #e6f0ff;
}
.st-warn {
  color: #d4860b;
  background: #fff4e6;
}
.st-err {
  color: #f04866;
  background: #ffeeef;
}
.st-default {
  color: #7b8794;
  background: var(--yaodoc-bg);
}
.resp-detail {
  margin-top: 16px;
}
.headers {
  margin-bottom: 8px;
}
.headers-title {
  font-size: 12px;
  color: var(--yaodoc-muted);
  margin-bottom: 2px;
}
.header-tag {
  margin: 2px 6px 2px 0;
}
.resp-switch {
  margin-bottom: 10px;
}
.resp-ct-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

/* ---- 提示 / 无结构类型 ---- */
.notice {
  padding: 10px 12px;
  font-size: 13px;
  color: var(--yaodoc-subtext);
  background: var(--yaodoc-bg);
  border: 1px dashed var(--yaodoc-border);
  border-radius: var(--yaodoc-radius-sm);
}
.notice.warn {
  color: #d4860b;
  background: #fff4e6;
  border-color: #f3d19e;
}
.notice.muted,
.muted {
  color: var(--yaodoc-muted);
}
.notice-sub {
  font-size: 12px;
}
.unstructured {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--yaodoc-border);
  border-radius: var(--yaodoc-radius);
  font-size: 13px;
}
.unstructured-label {
  color: var(--yaodoc-muted);
  font-size: 12px;
}
.unstructured-desc {
  color: var(--yaodoc-subtext);
}

/* ---- 代码块（Open / Script） ---- */
.script-address-error {
  margin-bottom: 12px;
}
.code-card {
  border: 1px solid var(--yaodoc-border);
  border-radius: var(--yaodoc-radius);
  overflow: hidden;
}
.code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px 6px 12px;
  background: var(--yaodoc-bg);
  border-bottom: 1px solid var(--yaodoc-border);
}
.code-lang {
  font-size: 12px;
  font-weight: 600;
  color: var(--yaodoc-subtext);
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.code-body {
  margin: 0;
  padding: 12px 14px;
  background: var(--yaodoc-panel);
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--yaodoc-text);
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
