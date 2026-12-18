<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import { ElMessageBox, type UploadFile } from 'element-plus'
import { Delete, Document } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'
import { useGlobalParamsStore } from '@/store/globalParams'
import MethodBadge from './MethodBadge.vue'
import ResponseBody from './ResponseBody.vue'
import JsonBodyEditor from './JsonBodyEditor.vue'
import RequestBodySchemaPanel from './RequestBodySchemaPanel.vue'
import { formatJsonSource } from '@/utils/json-source'
import {
  sendRequest,
  mockResponse,
  buildTryUrl,
  mergeHeaders,
  isAbortError,
  isCrossOrigin,
  isRequestError,
  isSensitiveHeader,
  validateRequestUrl,
  type TryResponse
} from '@/api/request'
import { describeFetchError } from '@/api/openapi'
import { resolveAutomaticBaseUrl, resolveEffectiveBaseUrl, type BaseUrlContext } from '@/utils/baseUrl'
import { isRef, generateExample } from '@/utils/schema'
import {
  detectBodyMedia as detectMode,
  pickPreferredBodyMedia,
  rawContentType,
  selectDeclaredMediaType,
  type BodyMode,
  type RawType
} from '@/utils/body-media'
import {
  buildFieldNode,
  fieldConstraintItems,
  fieldDefaultText,
  fieldTypeLabel,
  isFileField,
  resolveOperationParameters,
  resolveRequestBody
} from '@/utils/schema-parse'
import type { FieldNode, ResolvedParameter } from '@/utils/schema-parse'
import type { Endpoint, ParameterLocation, SchemaObject } from '@/types/openapi'
import {
  baseUrlSourceLabel,
  constraintLabel,
  formatMessage,
  useI18n,
  type MessageDescriptor
} from '@/i18n'

const props = defineProps<{ endpoint: Endpoint }>()
const doc = useDocStore()
const globalParams = useGlobalParamsStore()
const { t, locale } = useI18n()

type ControlKind = 'text' | 'boolean' | 'enum'

// ---------------------------------------------------------------------------
// 参数模型：统一经解析层获取（PathItem + Operation 合并、$ref 解析）
// 初始化原则：**所有非 JSON 请求体参数默认留空**；OpenAPI default / example / 自动生成示例
// 仅作为辅助信息（placeholder / 说明行）展示，不作为实际输入值。
// ---------------------------------------------------------------------------
interface ParamRow {
  key: string
  param: ResolvedParameter
  node: FieldNode
  kind: ControlKind
  enumValues: string[]
  placeholder: string
  hint: string
  /** 该 Header 在全局参数中已配置（局部留空即继承） */
  inheritsGlobal: boolean
}

/** 敏感 Header：继承提示中不展示全局凭证值（判定规则与跨源确认共用） */
const isSensitive = (name: string) => isSensitiveHeader(name)

function maskValue(v: string): string {
  if (!v) return ''
  if (v.length <= 8) return '••••'
  return `${v.slice(0, 4)}••••${v.slice(-2)}`
}

function controlKindOf(node: FieldNode, enumValues: string[]): ControlKind {
  if (enumValues.length) return 'enum'
  if (node.typeText === 'boolean') return 'boolean'
  return 'text'
}

function buildRow(p: ResolvedParameter, globalHeaderNames: Set<string>): ParamRow {
  const node = p.unresolvable
    ? buildFieldNode({ $ref: p.ref ?? '#' }, doc.spec, p.name, `param:${p.key}`, undefined)
    : buildFieldNode(p.schema ?? true, doc.spec, p.name, `param:${p.key}`, p.required)
  const enumRaw = (p.unresolvable ? undefined : node.enumValues) ?? []
  const enumValues = enumRaw.map((v) => (v === null ? 'null' : String(v)))
  const kind = controlKindOf(node, enumValues)
  const typeLabel = p.unresolvable ? t('try.unknownType') : fieldTypeLabel(node)
  const defaultText = fieldDefaultText(node)
  const hintParts = [typeLabel]
  if (kind === 'enum' && enumValues.length) hintParts.push(t('try.enumOptions', { values: enumValues.join(' | ') }))
  if (defaultText) hintParts.push(t('try.defaultHint', { value: defaultText }))
  // 枚举已在「可选」中列出，这里不再重复（按结构化类型判断，不依赖显示文案）
  hintParts.push(...fieldConstraintItems(node).filter((c) => c.kind !== 'enum').map(constraintLabel))
  if (p.required) hintParts.push(t('schema.required'))
  const sensitive = p.in === 'header' && isSensitive(p.name)
  const inheritsGlobal = p.in === 'header' && globalHeaderNames.has(p.name.toLowerCase())
  let placeholder: string
  if (sensitive) placeholder = t('try.placeholderUnset')
  else if (p.description) placeholder = p.description
  else if (kind === 'enum') placeholder = t('try.placeholderEnum')
  else if (kind === 'boolean') placeholder = t('try.placeholderBoolean')
  else placeholder = t('try.placeholderType', { type: typeLabel })
  return {
    key: p.key,
    param: p,
    node,
    kind,
    enumValues,
    placeholder,
    hint: hintParts.filter(Boolean).join(' · '),
    inheritsGlobal
  }
}

const allParams = computed(() =>
  resolveOperationParameters(doc.spec?.paths?.[props.endpoint.path], props.endpoint.operation, doc.spec)
)

/** 全局 Header 名称（小写），用于标记「已在全局设置」 */
const globalHeaderNameSet = computed(() => new Set(globalParams.headers.map((g) => g.name.toLowerCase())))

const rowsOf = (loc: ParameterLocation) =>
  computed<ParamRow[]>(() => allParams.value.filter((p) => p.in === loc).map((p) => buildRow(p, globalHeaderNameSet.value)))
const pathRows = rowsOf('path')
const queryRows = rowsOf('query')
const headerRows = rowsOf('header')
const cookieRows = rowsOf('cookie')

// ---- 全局参数（独立存储；发送时动态合并，不复制到局部输入框） ----
interface GlobalRow {
  name: string
  value: string
  displayValue: string
  sensitive: boolean
  description?: string
}
function toGlobalRow(g: { name: string; value: string }, sensitive: boolean): GlobalRow {
  return { name: g.name, value: g.value, displayValue: maskValue(g.value), sensitive }
}
/** 接口未声明、仅来自全局配置的 Header（大小写不敏感去重） */
const globalOnlyHeaderRows = computed<GlobalRow[]>(() => {
  const opNames = new Set(headerRows.value.map((r) => r.param.name.toLowerCase()))
  return globalParams.headers
    .filter((g) => !opNames.has(g.name.toLowerCase()))
    .map((g) => toGlobalRow(g, isSensitive(g.name)))
})
/** 接口未声明、仅来自全局配置的 Query 参数 */
const globalOnlyQueryRows = computed<GlobalRow[]>(() => {
  const opNames = new Set(queryRows.value.map((r) => r.param.name))
  return globalParams.queries.filter((g) => !opNames.has(g.name)).map((g) => toGlobalRow(g, false))
})
/** 每个 Header 行对应的全局值（用于继承提示；敏感 Header 仅显示掩码） */
function globalValueFor(name: string): GlobalRow | undefined {
  const g = globalParams.headers.find((x) => x.name.toLowerCase() === name.toLowerCase())
  return g ? toGlobalRow(g, isSensitive(g.name)) : undefined
}

/** Header 行的全局继承提示（已覆盖 / 继承全局值 / 敏感值不回显） */
function inheritText(local: string | undefined, sensitive: boolean, globalValue: string): string {
  if (isSet(local)) return t('try.inheritOverridden')
  return sensitive ? t('try.inheritGlobalSensitive') : t('try.inheritGlobal', { value: globalValue })
}

// ---- 表单状态（局部输入；留空 = 未填写） ----
// 用户手动设置的 Base URL / 编辑后的请求路径与 Script 示例共享：
// 由外层 EndpointDetail 持有的接口级状态经 v-model 传入，留空 Base URL 即恢复自动解析。
// 每个接口标签页各自拥有 EndpointDetail 实例，因此状态按接口独立。
const baseUrl = defineModel<string>('baseUrl', { default: '' })
const requestPath = defineModel<string>('requestPath', { default: '' })
// 模拟响应开关：默认关闭（新打开的接口直接发真实请求）。
// 该状态属于当前接口的组件实例：用户手动切换后在各接口间相互独立，
// 顶部标签页以 v-show 保留组件实例，切换标签页不会重置。
const useMock = ref(false)
const sending = ref(false)
const response = ref<TryResponse | null>(null)
// 响应查看模式偏好属于当前接口实例：新响应到达时保留，组件销毁（关闭标签）时随之清除
const viewModePref = ref<'pretty' | 'raw' | null>(null)
// 错误 / 警告保存语言无关的消息描述符，模板按当前语言渲染（切换语言后随之更新）
const error = ref<MessageDescriptor | null>(null)
const warning = ref<MessageDescriptor | null>(null)
const errorText = computed(() => formatMessage(error.value))
const warningText = computed(() => formatMessage(warning.value))

const pathValues = reactive<Record<string, string>>({})
const queryValues = reactive<Record<string, string>>({})
const headerValues = reactive<Record<string, string>>({})
const cookieValues = reactive<Record<string, string>>({})
/** 全局 Header 的局部覆盖值（按全局 Header 名称） */
const globalHeaderOverrides = reactive<Record<string, string>>({})
/** 全局 Query 的局部覆盖值 */
const globalQueryOverrides = reactive<Record<string, string>>({})

/** 是否「已填写」：仅空字符串视为未填写；0、false、null 等字符串均为有效输入 */
function isSet(v: string | undefined): boolean {
  return v !== undefined && v !== ''
}

// 异步请求防串扰与卸载中止控制
let requestSeq = 0
let activeController: AbortController | null = null
let isUnmounted = false

// 请求体相关
const bodyMode = ref<BodyMode>('none')
const rawType = ref<RawType>('json')
const bodyText = ref('')
const jsonEditorRef = ref<{ applyFormat: (next: string) => void } | null>(null)
interface FormItem {
  key: string
  value: string
  /** 由 schema 声明的文件字段 */
  isFile: boolean
  file: File | null
  /** schema 声明的字段说明 */
  description?: string
}
const formItems = reactive<FormItem[]>([])
const binaryFile = ref<File | null>(null)

// ---- 请求体 content-type 与 schema（经统一解析层，支持 RequestBody 对象 $ref） ----
const resolvedBody = computed(() => resolveRequestBody(props.endpoint.operation.requestBody, doc.spec))
const requestBody = computed(() => resolvedBody.value?.body ?? null)
const contentTypes = computed(() => (requestBody.value ? Object.keys(requestBody.value.content ?? {}) : []))
const hasBody = computed(() => contentTypes.value.length > 0)

/**
 * The exact declaration key chosen for the current mode. All derived body
 * consumers (auto example, bodyField, Schema reference, automatic
 * Content-Type) use this single selection; there is no unrelated-media fallback.
 */
const selectedDeclaredType = computed<string | null>(() => {
  if (bodyMode.value === 'none') return null
  if (bodyMode.value === 'binary') {
    return (
      selectDeclaredMediaType(contentTypes.value, 'binary', rawType.value, binaryFile.value?.type || 'application/octet-stream') ??
      null
    )
  }
  return selectDeclaredMediaType(contentTypes.value, bodyMode.value, rawType.value) ?? null
})

const selectedContentType = computed(() => {
  if (selectedDeclaredType.value !== null) return selectedDeclaredType.value.trim()
  switch (bodyMode.value) {
    case 'none':
      return ''
    case 'form-data':
      return 'multipart/form-data'
    case 'x-www-form-urlencoded':
      return 'application/x-www-form-urlencoded'
    case 'raw':
      return rawContentType(rawType.value)
    case 'binary':
      return binaryFile.value?.type || 'application/octet-stream'
  }
})

const currentMedia = computed(() => {
  const key = selectedDeclaredType.value
  if (key === null) return null
  return requestBody.value?.content?.[key] ?? null
})
const selectedMediaInfo = computed(() => {
  const key = selectedDeclaredType.value
  if (key === null) return null
  return resolvedBody.value?.mediaTypes.find((m) => m.contentType === key) ?? null
})
const bodyField = computed<FieldNode | null>(() => {
  const resolvedField = selectedMediaInfo.value?.field
  if (resolvedField) return resolvedField
  const media = currentMedia.value
  if (!media || media.schema === undefined) return null
  return buildFieldNode(media.schema as SchemaObject, doc.spec, '(root)', '$', undefined)
})
const bodySchema = computed<SchemaObject | null>(() => {
  const s = bodyField.value?.schema
  return s && typeof s === 'object' ? (s as SchemaObject) : null
})
const isRawJson = computed(() => rawType.value === 'json')
const schemaPanelOpen = ref(false)
/** Schema reference for the JSON editor; same declared media selection as bodyField. */
const schemaReference = computed<{ field: FieldNode; mediaType: string } | null>(() => {
  if (bodyMode.value !== 'raw' || !isRawJson.value) return null
  const info = selectedMediaInfo.value
  if (!info?.field) return null
  return { field: info.field, mediaType: info.contentType }
})
const schemaReferenceField = computed(() => schemaReference.value?.field ?? null)
const schemaReferenceMediaType = computed(() => schemaReference.value?.mediaType ?? '')
const schemaButtonTitle = computed(() =>
  schemaReferenceField.value
    ? schemaPanelOpen.value
      ? t('try.hideBodySchema')
      : t('try.showBodySchema')
    : t('try.bodySchemaUnavailable')
)

function toggleSchemaPanel(): void {
  if (!schemaReferenceField.value) return
  schemaPanelOpen.value = !schemaPanelOpen.value
}

watch(schemaReferenceField, (field) => {
  if (!field) schemaPanelOpen.value = false
})

// ---- 派生：响应示例（取首个 2xx/3xx，否则首个）----
const responses = computed(() => props.endpoint.operation.responses ?? {})
const successKey = computed(() => {
  const keys = Object.keys(responses.value).filter((k) => /^[23]\d\d$/.test(k))
  const sorted = keys.sort()
  return sorted[0] ?? Object.keys(responses.value)[0] ?? '200'
})
const responseSchema = computed(() => {
  const r = responses.value[successKey.value]
  if (!r || isRef(r)) return null
  const media = (r as { content?: Record<string, { schema?: unknown }> }).content?.['application/json']
  return media ? media.schema : null
})
const mockStatus = computed(() => Number(successKey.value) || 200)

// ---- 发送参数：仅收集已填写项 ----
function pickSet(store: Record<string, string>, rows: ParamRow[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const r of rows) {
    const v = store[r.param.name]
    if (isSet(v)) out[r.param.name] = v
  }
  return out
}

/** 全局 Query：局部覆盖非空 → 覆盖；否则继承全局值 */
function mergeGlobalQuery(local: Record<string, string>): Record<string, string> {
  const out = { ...local }
  for (const g of globalOnlyQueryRows.value) {
    if (isSet(local[g.name])) continue
    if (isSet(globalQueryOverrides[g.name])) out[g.name] = globalQueryOverrides[g.name]
    else if (isSet(g.value)) out[g.name] = g.value
  }
  return out
}

// ---- 预览最终 URL（与实际发送使用同一套收集逻辑） ----
const pageOrigin = typeof location !== 'undefined' ? location.origin : ''
/** Base URL 解析上下文：手动 > Operation / Path Item / 全局 servers > origin + 部署前缀 > origin；挂载路径不参与 */
const baseUrlContext = computed<BaseUrlContext>(() => ({
  spec: doc.spec,
  pathItem: doc.spec?.paths?.[props.endpoint.path],
  operation: props.endpoint.operation,
  pageOrigin,
  rootPath: doc.config?.root_path ?? '',
  openapiUrl: doc.config?.openapi_url
}))
const automaticBase = computed(() => resolveAutomaticBaseUrl(baseUrlContext.value))
const effectiveBase = computed(() => resolveEffectiveBaseUrl(baseUrlContext.value, baseUrl.value))
const effectiveRequestPath = computed(() => {
  const p = requestPath.value.trim()
  return p.startsWith('/') ? p : `/${p}`
})
const previewQuery = computed(() => mergeGlobalQuery(pickSet(queryValues, queryRows.value)))
const resolvedUrl = computed(() => {
  const base = effectiveBase.value
  if (!base.url) return ''
  return buildTryUrl({
    method: props.endpoint.method,
    baseUrl: base.url,
    path: effectiveRequestPath.value,
    pathParams: pickSet(pathValues, pathRows.value),
    queryParams: previewQuery.value,
    headers: {},
    body: undefined
  })
})

/**
 * 跨域凭证提示：基于最终解析后的实际请求 URL（含手动 Base URL 或 servers 自动选中的外部服务器）判断跨源，
 * 若目标与文档不同源，全局/局部认证 Header 将发送给其他域。浏览器通常会因 CORS 拦截响应，
 * 但请求（含凭证）仍可能已到达目标服务，需明确提示。
 */
const crossOriginWarning = computed<string | null>(() => {
  const url = resolvedUrl.value
  if (!url || !pageOrigin) return null
  try {
    const target = new URL(url)
    if (isCrossOrigin(url, pageOrigin)) {
      return t('try.crossOriginWarning', { origin: target.origin })
    }
  } catch {
    /* 非法 URL 不提示 */
  }
  return null
})

// ---- 请求体初始化 ----
function schemaToFormItems(schema: SchemaObject | null): FormItem[] {
  // 仅预填 schema 声明的字段名与说明，值一律留空（文件字段不选择文件）
  const props_ = schema?.properties
  if (!props_) return [{ key: '', value: '', isFile: false, file: null }]
  return Object.entries(props_).map(([k, v]) => {
    const field = buildFieldNode(v as SchemaObject, doc.spec, k, `$form.${k}`, undefined)
    return { key: k, value: '', isFile: isFileField(field), file: null, description: field.description }
  })
}

function clearRecord(obj: Record<string, string>): void {
  for (const key of Object.keys(obj)) delete obj[key]
}

function isFormItemsEmpty(): boolean {
  return formItems.length === 0 || (formItems.length === 1 && !formItems[0].key && !formItems[0].value)
}

function initBodyContent(): void {
  binaryFile.value = null
  formItems.splice(0, formItems.length, ...schemaToFormItems(bodySchema.value))
  // 仅 JSON 请求体保留自动生成示例；text / xml / html / javascript 等文本请求体默认留空
  const ex = bodyMode.value === 'raw' && isRawJson.value ? generateExample(bodyField.value?.raw as SchemaObject, doc.spec) : null
  bodyText.value = ex != null ? JSON.stringify(ex, null, 2) : ''
}

function resetForm(): void {
  activeController?.abort()
  activeController = null
  requestSeq++
  schemaPanelOpen.value = false
  sending.value = false
  response.value = null
  viewModePref.value = null
  error.value = null
  warning.value = null
  // 手动 Base URL 留空 → 自动解析（servers → 部署前缀 → 当前站点）
  baseUrl.value = ''

  // 全部参数留空（含具有 default / example / enum / const 的参数）
  clearRecord(pathValues)
  clearRecord(queryValues)
  clearRecord(headerValues)
  clearRecord(cookieValues)
  clearRecord(globalHeaderOverrides)
  clearRecord(globalQueryOverrides)
  // 显式初始化为空串：统一「未填写」语义（下拉清空后亦为空串）
  for (const r of pathRows.value) pathValues[r.param.name] = ''
  for (const r of queryRows.value) queryValues[r.param.name] = ''
  for (const r of headerRows.value) headerValues[r.param.name] = ''
  for (const r of cookieRows.value) cookieValues[r.param.name] = ''
  requestPath.value = props.endpoint.path

  const preferredCt = pickPreferredBodyMedia(contentTypes.value)
  const detected = detectMode(preferredCt ?? '')
  bodyMode.value = hasBody.value ? detected.mode : 'none'
  rawType.value = detected.rawType
  initBodyContent()
  paramTab.value = availableParamTabs.value[0] ?? ''
}

// ---- Header 合并：局部覆盖 > 全局（大小写不敏感），集中由 mergeHeaders 实现 ----
function localHeaderMap(): Record<string, string> {
  const m: Record<string, string> = {}
  for (const r of headerRows.value) {
    const v = headerValues[r.param.name]
    if (isSet(v)) m[r.param.name] = v
  }
  for (const g of globalOnlyHeaderRows.value) {
    const v = globalHeaderOverrides[g.name]
    if (isSet(v)) m[g.name] = v
  }
  return m
}
function globalHeaderMap(): Record<string, string> {
  const m: Record<string, string> = {}
  for (const g of globalParams.headers) if (isSet(g.value)) m[g.name] = g.value
  return m
}
function cookieHeader(): string | null {
  const parts: string[] = []
  for (const r of cookieRows.value) {
    const v = cookieValues[r.param.name]
    if (isSet(v)) parts.push(`${r.param.name}=${v}`)
  }
  return parts.length ? parts.join('; ') : null
}

function buildHeaders(): Record<string, string> {
  const merged = mergeHeaders(localHeaderMap(), globalHeaderMap())
  const ck = cookieHeader()
  if (ck) merged['Cookie'] = ck
  // 协议头由请求体模式决定（multipart 的 boundary 由浏览器 / HTTP 客户端生成，不手动设置）
  if (bodyMode.value === 'binary') merged['Content-Type'] = binaryFile.value?.type || 'application/octet-stream'
  else if (bodyMode.value === 'raw' || bodyMode.value === 'x-www-form-urlencoded') merged['Content-Type'] = selectedContentType.value
  else if (bodyMode.value === 'none' || bodyMode.value === 'form-data') delete merged['Content-Type']
  return merged
}

function buildBody(): string | FormData | File | null {
  if (bodyMode.value === 'none') return null
  if (bodyMode.value === 'raw') return bodyText.value
  if (bodyMode.value === 'x-www-form-urlencoded') {
    const params = new URLSearchParams()
    for (const item of formItems) {
      if (item.key.trim() && isSet(item.value)) params.append(item.key.trim(), item.value)
    }
    return params.toString()
  }
  if (bodyMode.value === 'form-data') {
    const fd = new FormData()
    for (const item of formItems) {
      if (!item.key.trim()) continue
      if (item.isFile) {
        if (item.file) fd.append(item.key.trim(), item.file)
      } else if (isSet(item.value)) {
        fd.append(item.key.trim(), item.value)
      }
    }
    // 未声明 schema 的 multipart：保留通用文件按钮
    if (!bodySchema.value?.properties && binaryFile.value) fd.append('file', binaryFile.value)
    return fd
  }
  if (bodyMode.value === 'binary') return binaryFile.value
  return null
}

function addFormItem(): void {
  formItems.push({ key: '', value: '', isFile: false, file: null })
}

function removeFormItem(idx: number): void {
  formItems.splice(idx, 1)
  if (formItems.length === 0) formItems.push({ key: '', value: '', isFile: false, file: null })
}

function onFileChange(file: File | null): void {
  binaryFile.value = file
}

function formatBody(): void {
  error.value = null
  if (!isRawJson.value) return
  // 仅调整空白 / 缩进：数字与字符串 token、成员顺序与重复键原样保留；失败或超限时保留用户输入
  const result = formatJsonSource(bodyText.value)
  if (result.ok) {
    if (jsonEditorRef.value) jsonEditorRef.value.applyFormat(result.formatted)
    else bodyText.value = result.formatted
  } else {
    error.value = { key: result.reason === 'invalid' || result.reason === 'empty' ? 'try.invalidJson' : 'try.formatLimit' }
  }
}

// ---- 发送 ----
function missingRequired(): { path: ParamRow[]; other: ParamRow[] } {
  const path = pathRows.value.filter((r) => r.param.required && !isSet(pathValues[r.param.name]))
  const other = [
    ...queryRows.value.filter((r) => r.param.required && !isSet(queryValues[r.param.name])),
    ...headerRows.value.filter((r) => r.param.required && !isSet(headerValues[r.param.name]) && !(r.inheritsGlobal && isSet(globalValueFor(r.param.name)?.value)))
  ]
  return { path, other }
}

async function onSend(): Promise<void> {
  // 必填 Path 参数未填写：不能发送带未替换占位符的 URL，阻止并提示
  const missing = missingRequired()
  if (missing.path.length) {
    error.value = { key: 'try.missingPathParam', params: { names: missing.path.map((r) => r.param.name).join(', ') } }
    return
  }
  // 其他必填参数未填写：仅提示，不阻止（便于测试服务端校验）
  warning.value = missing.other.length
    ? { key: 'try.missingOtherParams', params: { names: missing.other.map((r) => r.param.name).join(', ') } }
    : null

  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const seq = ++requestSeq

  sending.value = true
  error.value = null
  response.value = null
  // Base URL / 最终地址校验：无效或无法解析时阻止发送，不静默发送到其他目标
  const base = effectiveBase.value
  if (base.error || !base.url) {
    error.value = base.error ?? { key: 'try.baseUrlUndetermined' }
    sending.value = false
    return
  }
  const input = {
    method: props.endpoint.method,
    baseUrl: base.url,
    path: effectiveRequestPath.value,
    pathParams: pickSet(pathValues, pathRows.value),
    queryParams: mergeGlobalQuery(pickSet(queryValues, queryRows.value)),
    headers: buildHeaders(),
    body: buildBody()
  }
  const finalUrl = buildTryUrl(input)
  const invalid = validateRequestUrl(finalUrl)
  if (invalid) {
    error.value = invalid
    sending.value = false
    return
  }
  // 所有跨源业务请求（无论是否识别出敏感 Header：Query、请求体、自定义 Header 同样可能含敏感数据）
  // 发送前明确展示实际目标地址并确认，不因自动解析服务器地址而无提示地发送
  if (pageOrigin && isCrossOrigin(finalUrl, pageOrigin)) {
    const targetOrigin = new URL(finalUrl).origin // 已通过 validateRequestUrl
    // 文档页 CSP 仅放行同源与 allowed_connect_origins；未放行的源浏览器会直接拦截，提前给出明确提示
    const allowed = doc.config?.allowed_connect_origins ?? []
    if (!allowed.includes(targetOrigin)) {
      error.value = { key: 'try.cspBlocked', params: { origin: targetOrigin, url: finalUrl } }
      sending.value = false
      return
    }
    const confirmed = await ElMessageBox.confirm(
      t('try.crossOriginConfirm', { url: finalUrl }),
      t('try.crossOriginTitle'),
      { confirmButtonText: t('try.continueSend'), cancelButtonText: t('common.cancel'), type: 'warning' }
    )
      .then(() => true)
      .catch(() => false)
    if (!confirmed || isUnmounted || seq !== requestSeq) {
      if (!isUnmounted && seq === requestSeq) sending.value = false
      if (activeController === controller) activeController = null
      return
    }
  }
  try {
    const res = useMock.value
      ? await mockResponse(mockStatus.value, generateExample(responseSchema.value as SchemaObject, doc.spec))
      : await sendRequest(input, controller.signal)
    if (isUnmounted || seq !== requestSeq) return
    response.value = res
  } catch (e) {
    if (isUnmounted || seq !== requestSeq) return
    if (isAbortError(e)) return
    // 工具自身的错误（RequestError）携带描述符；其他错误按网络 / HTTP / 原始消息归类
    error.value = isRequestError(e) ? e.descriptor : describeFetchError(e)
  } finally {
    if (!isUnmounted && seq === requestSeq) {
      sending.value = false
      if (activeController === controller) activeController = null
    }
  }
}

function statusType(code: number): 'ok' | 'redirect' | 'warn' | 'err' {
  if (code >= 500) return 'err'
  if (code >= 400) return 'warn'
  if (code >= 300) return 'redirect'
  return 'ok'
}

// 参数 / 请求体标签页
const paramTab = ref('')
const availableParamTabs = computed(() => {
  const tabs: string[] = []
  if (pathRows.value.length) tabs.push('path')
  if (headerRows.value.length || globalOnlyHeaderRows.value.length) tabs.push('header')
  if (queryRows.value.length || globalOnlyQueryRows.value.length) tabs.push('query')
  if (cookieRows.value.length) tabs.push('cookie')
  if (hasBody.value) tabs.push('body')
  return tabs
})

let initialized = false
onMounted(() => {
  resetForm()
  initialized = true
})

onUnmounted(() => {
  isUnmounted = true
  requestSeq++
  activeController?.abort()
  activeController = null
})

// 仅首次打开 / 关闭标签重开 / 文档重载（组件重建）时初始化；切换标签、修改全局参数均不清空用户输入
watch(
  () => props.endpoint.id,
  () => resetForm()
)

// 用户主动切换请求体模式/格式：仅在目标编辑器为空时补齐（JSON 示例 / 表单字段名），不覆盖已有输入
watch([bodyMode, rawType], () => {
  if (!initialized) return
  if (bodyMode.value === 'raw' && isRawJson.value && !bodyText.value.trim()) {
    const ex = generateExample(bodyField.value?.raw as SchemaObject, doc.spec)
    if (ex != null) bodyText.value = JSON.stringify(ex, null, 2)
  } else if ((bodyMode.value === 'form-data' || bodyMode.value === 'x-www-form-urlencoded') && isFormItemsEmpty()) {
    formItems.splice(0, formItems.length, ...schemaToFormItems(bodySchema.value))
  }
})
</script>

<template>
  <el-card class="try-card" shadow="never">
    <template #header>
      <div class="try-head">
        <span class="try-title">{{ t('try.title') }}</span>
        <span class="try-sub">{{ t('try.subtitle') }}</span>
      </div>
    </template>

    <!-- URL 栏 -->
    <div class="try-bar">
      <MethodBadge :method="endpoint.method" />
      <el-input
        v-model="baseUrl"
        class="try-base"
        :placeholder="automaticBase.url || t('try.baseUrlPlaceholder')"
        :title="t('try.baseUrlTitle')"
        clearable
        size="default"
      />
      <el-input v-model="requestPath" class="try-path" placeholder="/path" size="default" />
      <el-switch
        v-model="useMock"
        class="try-mock"
        inline-prompt
        :width="locale === 'en-US' ? 54 : 40"
        :active-text="t('try.mock')"
        :inactive-text="t('try.real')"
        :title="t('try.mockTitle')"
      />
      <el-button type="primary" :loading="sending" @click="onSend">{{ t('try.send') }}</el-button>
    </div>
    <div class="try-resolved">
      <span class="try-verb">{{ endpoint.method.toUpperCase() }}</span>
      <code>{{ resolvedUrl || effectiveBase.error && formatMessage(effectiveBase.error) || t('try.baseUrlUnresolved') }}</code>
      <el-tag
        v-if="effectiveBase.url"
        size="small"
        effect="plain"
        :type="effectiveBase.source === 'manual' ? 'warning' : 'info'"
        :title="t('try.baseUrlSourceTitle')"
      >
        {{ baseUrlSourceLabel(effectiveBase.source) }}
      </el-tag>
    </div>

    <el-tabs v-if="availableParamTabs.length" v-model="paramTab" class="try-tabs" type="border-card">
      <!-- 路径参数 -->
      <el-tab-pane v-if="pathRows.length" :label="t('try.tabs.path')" name="path">
        <el-form label-position="left" label-width="200px" class="try-form">
          <el-form-item v-for="r in pathRows" :key="`path-${r.key}`" :label="r.param.name" :required="r.param.required">
            <el-input v-model="pathValues[r.param.name]" size="small" :placeholder="r.placeholder" />
            <div class="try-hint">{{ r.hint }}</div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- 请求头：接口声明 + 仅全局配置的 Header；局部留空即继承全局 -->
      <el-tab-pane v-if="headerRows.length || globalOnlyHeaderRows.length" :label="t('try.tabs.header')" name="header">
        <el-form label-position="left" label-width="200px" class="try-form">
          <el-form-item v-for="r in headerRows" :key="`h-${r.key}`" :label="r.param.name" :required="r.param.required">
            <el-input v-model="headerValues[r.param.name]" size="small" :placeholder="r.placeholder" clearable />
            <div class="try-hint">
              <span>{{ r.hint }}</span>
              <span v-if="r.inheritsGlobal" class="try-inherit" :class="{ overridden: isSet(headerValues[r.param.name]) }">
                {{ inheritText(headerValues[r.param.name], globalValueFor(r.param.name)?.sensitive ?? false, globalValueFor(r.param.name)?.value ?? '') }}
              </span>
            </div>
          </el-form-item>
          <el-form-item v-for="g in globalOnlyHeaderRows" :key="`gh-${g.name}`" :label="g.name">
            <el-input v-model="globalHeaderOverrides[g.name]" size="small" :placeholder="g.sensitive ? t('try.inheritSensitive') : t('try.inheritGlobal', { value: g.value })" clearable />
            <div class="try-hint">
              <span class="try-inherit" :class="{ overridden: isSet(globalHeaderOverrides[g.name]) }">
                {{ isSet(globalHeaderOverrides[g.name]) ? t('try.inheritOverridden') : t('try.globalHeaderNote') }}
              </span>
            </div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- 查询参数：接口声明 + 仅全局配置的 Query -->
      <el-tab-pane v-if="queryRows.length || globalOnlyQueryRows.length" :label="t('try.tabs.query')" name="query">
        <el-form label-position="left" label-width="200px" class="try-form">
          <el-form-item v-for="r in queryRows" :key="`q-${r.key}`" :label="r.param.name" :required="r.param.required">
            <el-select v-if="r.kind === 'enum'" v-model="queryValues[r.param.name]" size="small" clearable :placeholder="r.placeholder" class="try-control">
              <el-option v-for="ev in r.enumValues" :key="ev" :label="ev" :value="ev" />
            </el-select>
            <el-select v-else-if="r.kind === 'boolean'" v-model="queryValues[r.param.name]" size="small" clearable :placeholder="r.placeholder" class="try-control">
              <el-option label="true" value="true" />
              <el-option label="false" value="false" />
            </el-select>
            <el-input v-else v-model="queryValues[r.param.name]" size="small" :placeholder="r.placeholder" clearable />
            <div class="try-hint">{{ r.hint }}</div>
          </el-form-item>
          <el-form-item v-for="g in globalOnlyQueryRows" :key="`gq-${g.name}`" :label="g.name">
            <el-input v-model="globalQueryOverrides[g.name]" size="small" :placeholder="t('try.inheritGlobal', { value: g.value })" clearable />
            <div class="try-hint">
              <span class="try-inherit" :class="{ overridden: isSet(globalQueryOverrides[g.name]) }">
                {{ isSet(globalQueryOverrides[g.name]) ? t('try.inheritOverridden') : t('try.globalQueryNote') }}
              </span>
            </div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- Cookie 参数 -->
      <el-tab-pane v-if="cookieRows.length" :label="t('try.tabs.cookie')" name="cookie">
        <el-alert
          class="try-cookie-note"
          type="info"
          :closable="false"
          :title="t('try.cookieNote')"
        />
        <el-form label-position="left" label-width="200px" class="try-form">
          <el-form-item v-for="r in cookieRows" :key="`c-${r.key}`" :label="r.param.name" :required="r.param.required">
            <el-input v-model="cookieValues[r.param.name]" size="small" :placeholder="r.placeholder" clearable />
            <div class="try-hint">{{ r.hint }}</div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- 请求体 -->
      <el-tab-pane v-if="hasBody" :label="t('try.tabs.body')" name="body">
        <div class="try-body-modes">
          <el-radio-group v-model="bodyMode" size="small">
            <el-radio-button value="none">none</el-radio-button>
            <el-radio-button value="form-data">form-data</el-radio-button>
            <el-radio-button value="x-www-form-urlencoded">x-www-form-urlencoded</el-radio-button>
            <el-radio-button value="raw">raw</el-radio-button>
            <el-radio-button value="binary">binary</el-radio-button>
          </el-radio-group>
          <el-select v-if="bodyMode === 'raw'" v-model="rawType" size="small" class="try-raw-type">
            <el-option label="Text" value="text" />
            <el-option label="JavaScript" value="javascript" />
            <el-option label="JSON" value="json" />
            <el-option label="HTML" value="html" />
            <el-option label="XML" value="xml" />
          </el-select>
        </div>

        <!-- raw 编辑器：JSON 使用 CodeMirror 6，其他文本类型保持普通多行输入 -->
        <template v-if="bodyMode === 'raw'">
          <div v-if="isRawJson" class="try-body-bar">
            <el-button
              class="try-schema-toggle"
              :class="{ active: schemaPanelOpen }"
              size="small"
              text
              bg
              :disabled="!schemaReferenceField"
              :title="schemaButtonTitle"
              :aria-expanded="schemaPanelOpen"
              @click="toggleSchemaPanel"
            >
              <el-icon><Document /></el-icon>
              <span>{{ schemaPanelOpen ? t('try.hideBodySchema') : t('try.bodySchema') }}</span>
            </el-button>
            <el-button class="try-format-button" size="small" text bg @click="formatBody">{{ t('try.format') }}</el-button>
          </div>
          <div
            v-if="isRawJson"
            class="try-editor-layout"
            :class="{ 'with-schema': schemaPanelOpen && schemaReferenceField }"
          >
            <div class="try-editor-pane">
              <JsonBodyEditor
                ref="jsonEditorRef"
                v-model="bodyText"
                :placeholder="t('try.jsonBodyPlaceholder')"
                :aria-label="t('try.jsonBodyEditorLabel')"
              />
            </div>
            <aside
              v-if="schemaPanelOpen && schemaReferenceField"
              class="try-schema-pane"
            >
              <RequestBodySchemaPanel :field="schemaReferenceField" :media-type="schemaReferenceMediaType" />
            </aside>
          </div>
          <el-input
            v-else
            v-model="bodyText"
            type="textarea"
            class="try-body"
            spellcheck="false"
            :placeholder="t('try.textBodyPlaceholder')"
          />
        </template>

        <!-- form / multipart 编辑器 -->
        <template v-if="bodyMode === 'form-data' || bodyMode === 'x-www-form-urlencoded'">
          <div class="try-form-table">
            <div class="try-form-head">
              <span>{{ t('try.formKey') }}</span>
              <span>{{ t('try.formValue') }}</span>
              <span />
            </div>
            <div v-for="(item, idx) in formItems" :key="idx" class="try-form-row">
              <el-input v-model="item.key" size="small" :placeholder="t('try.formKey')" />
              <template v-if="item.isFile">
                <el-upload :auto-upload="false" :show-file-list="false" :on-change="(f: UploadFile) => (item.file = f.raw ?? null)">
                  <el-button size="small" text bg>{{ item.file ? item.file.name : t('try.chooseFileOptional') }}</el-button>
                </el-upload>
              </template>
              <el-input v-else v-model="item.value" size="small" :placeholder="item.description || t('try.placeholderUnset')" />
              <el-button size="small" text @click="removeFormItem(idx)">
                <el-icon><Delete /></el-icon>
              </el-button>
            </div>
          </div>
          <el-button size="small" text bg class="try-add-row" @click="addFormItem">{{ t('try.addRow') }}</el-button>
          <div v-if="bodyMode === 'form-data' && !bodySchema?.properties" class="try-file-row">
            <span class="try-file-label">{{ t('try.file') }}</span>
            <el-upload :auto-upload="false" :show-file-list="false" :on-change="(f: UploadFile) => onFileChange(f.raw ?? null)">
              <el-button size="small" text bg>{{ binaryFile ? binaryFile.name : t('try.chooseFile') }}</el-button>
            </el-upload>
          </div>
        </template>

        <!-- binary 编辑器 -->
        <template v-if="bodyMode === 'binary'">
          <div class="try-file-row">
            <el-upload :auto-upload="false" :show-file-list="false" :on-change="(f: UploadFile) => onFileChange(f.raw ?? null)">
              <el-button size="small" text bg>{{ t('try.chooseFile') }}</el-button>
            </el-upload>
            <span v-if="binaryFile" class="try-file-name">{{ binaryFile.name }}</span>
          </div>
        </template>
      </el-tab-pane>
    </el-tabs>

    <!-- 跨域凭证提示 / 发送提示 / 错误 -->
    <el-alert v-if="crossOriginWarning" class="try-result" type="info" :closable="false" :title="crossOriginWarning" />
    <el-alert v-if="warning" class="try-result" type="warning" :closable="false" :title="warningText" />
    <el-alert v-if="error" class="try-result" type="error" :closable="false" :title="errorText" />

    <!-- 响应 -->
    <div v-if="response" class="try-result">
      <el-divider>{{ t('try.response') }}</el-divider>
      <div class="try-resp-head">
        <span class="try-status" :class="`st-${statusType(response.status)}`">{{ response.status }} {{ response.statusText }}</span>
        <span class="try-dur">{{ response.durationMs }} ms</span>
        <el-tag v-if="response.mock" size="small" type="warning" effect="plain">{{ t('try.mockTag') }}</el-tag>
      </div>
      <div v-if="Object.keys(response.headers).length" class="try-resp-sec">
        <div class="try-sec-title">{{ t('try.responseHeaders') }}</div>
        <div class="try-headers">
          <div v-for="(v, k) in response.headers" :key="k" class="try-header-row">
            <code class="try-header-key">{{ k }}</code>
            <code class="try-header-val">{{ v }}</code>
          </div>
        </div>
      </div>
      <!-- 响应体：Pretty / Raw 查看器，以 rawText 为唯一事实来源；查看模式偏好按接口实例保留 -->
      <ResponseBody
        :response="response"
        :mode-preference="viewModePref"
        @update:mode-preference="viewModePref = $event"
      />
    </div>
  </el-card>
</template>

<style scoped>
.try-card {
  border-radius: var(--yaodoc-radius);
  margin-bottom: 8px;
}
.try-card :deep(.el-card__body) {
  padding: var(--yaodoc-space-lg);
}
.try-form {
  margin-top: 4px;
}
.try-form :deep(.el-form-item) {
  margin-bottom: 12px;
}
.try-form :deep(.el-form-item__label) {
  color: var(--yaodoc-text);
}
.try-form :deep(.el-form-item__content) {
  flex-wrap: wrap;
}
.try-control {
  width: 100%;
}
/* 参数辅助说明：类型 / 枚举 / 默认值 / 约束 / 必填（不是实际输入值） */
.try-hint {
  flex-basis: 100%;
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--yaodoc-muted);
}
.try-inherit {
  display: inline-block;
  margin-left: 8px;
  padding: 0 6px;
  border-radius: 9px;
  line-height: 17px;
  color: var(--yaodoc-primary);
  background: var(--yaodoc-primary-soft2);
  border: 1px solid var(--yaodoc-primary-soft);
}
.try-inherit.overridden {
  color: #d4860b;
  background: #fff4e6;
  border-color: #f3d19e;
}
.try-tabs {
  margin-top: var(--yaodoc-space-lg);
  border-radius: var(--yaodoc-radius);
}
/* 与 EndpointDetail 二级 Tabs 相同：头部按卡片圆角裁切，仅作用于 Tabs 头部 */
.try-tabs :deep(.el-tabs__header) {
  border-radius: var(--yaodoc-radius) var(--yaodoc-radius) 0 0;
  overflow: hidden;
}
.try-tabs :deep(.el-tabs__content) {
  padding: var(--yaodoc-space-lg);
}
.try-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 12px;
}
.try-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--yaodoc-text);
}
.try-sub {
  font-size: 12px;
  color: var(--yaodoc-muted);
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.try-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.try-base {
  width: 220px;
  flex: none;
}
.try-path {
  flex: 1;
  min-width: 220px;
}
.try-mock {
  flex: none;
}
.try-resolved {
  margin-top: 8px;
  font-size: 12px;
  color: var(--yaodoc-subtext);
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.try-resolved code {
  background: var(--yaodoc-bg);
  padding: 2px 8px;
  border-radius: 6px;
  font-family: 'SFMono-Regular', Consolas, monospace;
  word-break: break-all;
}
.try-verb {
  font-weight: 700;
  color: var(--yaodoc-primary);
}
.try-sec-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--yaodoc-text);
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.try-body-modes {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.try-raw-type {
  width: 120px;
}
.try-body-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin-bottom: 6px;
}
.try-body-bar :deep(.el-button + .el-button) {
  margin-left: 0;
}
.try-schema-toggle.active {
  color: var(--yaodoc-primary);
  background: var(--yaodoc-primary-soft);
  border-color: var(--yaodoc-primary-soft);
}
.try-editor-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  min-width: 0;
}
.try-editor-layout.with-schema {
  grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
}
.try-editor-pane,
.try-schema-pane {
  min-width: 0;
}
@media (max-width: 1100px) {
  .try-editor-layout.with-schema {
    grid-template-columns: minmax(0, 1fr);
  }
}
.try-body :deep(textarea) {
  /* 请求体编辑器默认高度：原 rows=10 实测 205px（10 行 × 19.5px 行高 + 10px 内边距）+ 100px；
     仍可拖拽右下角调整（resize: vertical），内容超出时在编辑器内独立滚动 */
  height: 305px;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
}
.try-form-table {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--yaodoc-border);
  border-radius: 8px;
  overflow: hidden;
}
.try-form-head {
  display: grid;
  grid-template-columns: 1fr 1fr 44px;
  gap: 10px;
  font-size: 12px;
  color: var(--yaodoc-muted);
  padding: 8px 12px;
  background: var(--yaodoc-bg);
  border-bottom: 1px solid var(--yaodoc-border);
}
.try-form-row {
  display: grid;
  grid-template-columns: 1fr 1fr 44px;
  gap: 10px;
  align-items: center;
  padding: 6px 12px;
}
.try-form-row:not(:last-child) {
  border-bottom: 1px solid var(--yaodoc-border);
}
.try-form-row :deep(.el-input__wrapper) {
  box-shadow: none;
}
.try-add-row {
  margin-top: 8px;
}
.try-file-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}
.try-file-label {
  font-size: 13px;
  color: var(--yaodoc-text);
  min-width: 40px;
}
.try-file-name {
  font-size: 13px;
  color: var(--yaodoc-subtext);
}
.try-result {
  margin-top: 14px;
}
.try-cookie-note {
  margin-bottom: 10px;
}
.try-resp-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.try-status {
  font-weight: 700;
  font-size: 14px;
  padding: 2px 10px;
  border-radius: 6px;
  font-family: 'SFMono-Regular', Consolas, monospace;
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
.try-dur {
  font-size: 12px;
  color: var(--yaodoc-muted);
}
.try-resp-sec {
  margin-top: 10px;
}
.try-headers {
  background: var(--yaodoc-bg);
  border-radius: 8px;
  padding: 8px 12px;
}
.try-header-row {
  display: flex;
  gap: 12px;
  padding: 2px 0;
  font-size: 12px;
}
.try-header-key {
  color: var(--yaodoc-primary);
  flex: none;
  min-width: 140px;
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.try-header-val {
  color: var(--yaodoc-subtext);
  word-break: break-all;
  font-family: 'SFMono-Regular', Consolas, monospace;
}
</style>
