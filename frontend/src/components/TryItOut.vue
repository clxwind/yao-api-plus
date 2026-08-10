<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted } from 'vue'
import type { UploadFile } from 'element-plus'
import { Delete } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'
import { useGlobalParamsStore } from '@/store/globalParams'
import MethodBadge from './MethodBadge.vue'
import { sendRequest, mockResponse, buildTryUrl, type TryResponse } from '@/api/request'
import { isRef, generateExample } from '@/utils/schema'
import type {
  Endpoint,
  ParameterObject,
  RequestBodyObject,
  ResponseObject,
  SchemaObject
} from '@/types/openapi'

const props = defineProps<{ endpoint: Endpoint }>()
const doc = useDocStore()
const globalParams = useGlobalParamsStore()

type BodyMode = 'none' | 'form-data' | 'x-www-form-urlencoded' | 'raw' | 'binary'
type RawType = 'text' | 'javascript' | 'json' | 'html' | 'xml'

// ---- 表单状态 ----
const baseUrl = ref('')
const requestPath = ref('')
const useMock = ref(true)
const sending = ref(false)
const response = ref<TryResponse | null>(null)
const error = ref<string | null>(null)

const pathValues = reactive<Record<string, string>>({})
const queryValues = reactive<Record<string, string>>({})
const headerValues = reactive<Record<string, string>>({})

// 请求体相关
const bodyMode = ref<BodyMode>('none')
const rawType = ref<RawType>('json')
const bodyText = ref('')
interface FormItem {
  key: string
  value: string
}
const formItems = reactive<FormItem[]>([])
const binaryFile = ref<File | null>(null)

// ---- 派生：参数分组 ----
const opParams = computed(() =>
  (props.endpoint.operation.parameters ?? []).filter(
    (p): p is ParameterObject => !isRef(p)
  )
)
const pathParams = computed(() => opParams.value.filter((p) => p.in === 'path'))
const queryParams = computed(() => opParams.value.filter((p) => p.in === 'query'))
const opHeaderParams = computed(() => opParams.value.filter((p) => p.in === 'header'))
const globalHeaderParams = computed(() => globalParams.headers)
const globalQueryParams = computed(() => globalParams.queries)

// 去重：接口自身已声明的参数，同名全局参数不再显示（HTTP header 名大小写不敏感）
const opHeaderParamNames = computed(() => new Set(opHeaderParams.value.map((p) => p.name.toLowerCase())))
const opQueryParamNames = computed(() => new Set(queryParams.value.map((p) => p.name)))
const effectiveGlobalHeaderParams = computed(() =>
  globalHeaderParams.value.filter((g) => !opHeaderParamNames.value.has(g.name.toLowerCase()))
)
const effectiveGlobalQueryParams = computed(() =>
  globalQueryParams.value.filter((g) => !opQueryParamNames.value.has(g.name))
)
const effectiveQueryParams = computed(() => [...queryParams.value, ...effectiveGlobalQueryParams.value])

// 参数/请求体标签页：路径/请求头/查询参数/请求体 改为可切换标签
const paramTab = ref('')
const availableParamTabs = computed(() => {
  const tabs: string[] = []
  if (pathParams.value.length) tabs.push('path')
  if (opHeaderParams.value.length || effectiveGlobalHeaderParams.value.length) tabs.push('header')
  if (queryParams.value.length || effectiveGlobalQueryParams.value.length) tabs.push('query')
  if (hasBody.value) tabs.push('body')
  return tabs
})

// ---- 派生：请求体 content-type 与 schema ----
const requestBody = computed<RequestBodyObject | null>(() => {
  const rb = props.endpoint.operation.requestBody
  if (!rb || isRef(rb)) return null
  return rb as RequestBodyObject
})
const contentTypes = computed(() => Object.keys(requestBody.value?.content ?? {}))
const hasBody = computed(() => contentTypes.value.length > 0)

function detectMode(ct: string): { mode: BodyMode; rawType: RawType } {
  if (ct === 'multipart/form-data') return { mode: 'form-data', rawType: 'json' }
  if (ct === 'application/x-www-form-urlencoded') return { mode: 'x-www-form-urlencoded', rawType: 'json' }
  if (ct === 'application/json' || ct.endsWith('+json')) return { mode: 'raw', rawType: 'json' }
  if (ct === 'application/xml' || ct === 'text/xml' || ct.endsWith('+xml')) return { mode: 'raw', rawType: 'xml' }
  if (ct === 'text/html' || ct === 'application/html') return { mode: 'raw', rawType: 'html' }
  if (ct === 'application/javascript') return { mode: 'raw', rawType: 'javascript' }
  if (ct.startsWith('text/')) return { mode: 'raw', rawType: 'text' }
  if (
    ct === 'application/octet-stream' ||
    ct === '*/*' ||
    ct.startsWith('image/') ||
    ct.startsWith('video/') ||
    ct.startsWith('audio/')
  ) {
    return { mode: 'binary', rawType: 'json' }
  }
  return { mode: 'raw', rawType: 'text' }
}

function rawContentType(type: RawType): string {
  const map: Record<RawType, string> = {
    text: 'text/plain',
    javascript: 'application/javascript',
    json: 'application/json',
    html: 'text/html',
    xml: 'application/xml'
  }
  return map[type]
}

const selectedContentType = computed(() => {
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
  const content = requestBody.value?.content
  if (!content) return null
  // 优先取当前选中的 content-type，未声明则回退到 spec 第一个
  return content[selectedContentType.value] ?? content[contentTypes.value[0] ?? '']
})
const bodySchema = computed(() => currentMedia.value?.schema ?? null)
const isRawJson = computed(() => rawType.value === 'json')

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
  const media = (r as ResponseObject).content?.['application/json']
  return media ? media.schema : null
})
const mockStatus = computed(() => Number(successKey.value) || 200)

// ---- 预览最终 URL ----
const effectiveRequestPath = computed(() => {
  const p = requestPath.value.trim()
  return p.startsWith('/') ? p : `/${p}`
})
const resolvedUrl = computed(() =>
  buildTryUrl({
    method: props.endpoint.method,
    baseUrl: baseUrl.value,
    path: effectiveRequestPath.value,
    pathParams: pickFilled(pathValues, pathParams.value),
    queryParams: pickFilled(queryValues, effectiveQueryParams.value),
    headers: {},
    body: undefined
  })
)

const responseBodyText = computed(() => {
  const d = response.value?.data
  if (d == null) return ''
  if (typeof d === 'string') return d
  try {
    return JSON.stringify(d, null, 2)
  } catch {
    return String(d)
  }
})

function defaultFor(p: ParameterObject): string {
  if (p.example !== undefined) return String(p.example)
  const ex = generateExample(p.schema, doc.spec)
  return ex == null ? '' : String(ex)
}

function schemaToFormItems(schema: SchemaObject | null): FormItem[] {
  if (!schema || isRef(schema)) return [{ key: '', value: '' }]
  const ex = generateExample(schema, doc.spec)
  if (ex && typeof ex === 'object' && !Array.isArray(ex)) {
    return Object.entries(ex).map(([k, v]) => ({ key: k, value: String(v) }))
  }
  return [{ key: '', value: '' }]
}

function resetBodyContent(): void {
  binaryFile.value = null
  formItems.splice(0, formItems.length, ...schemaToFormItems(bodySchema.value as SchemaObject | null))
  const ex = generateExample(bodySchema.value, doc.spec)
  bodyText.value = bodyMode.value === 'raw' && ex != null ? JSON.stringify(ex, null, 2) : ''
}

function resetForm(): void {
  response.value = null
  error.value = null
  const servers = doc.spec?.servers
  baseUrl.value =
    servers && servers.length
      ? servers[0].url
      : typeof location !== 'undefined'
        ? location.origin
        : ''

  for (const p of pathParams.value) pathValues[p.name] = defaultFor(p)
  for (const p of queryParams.value) queryValues[p.name] = defaultFor(p)
  for (const p of opHeaderParams.value) headerValues[p.name] = defaultFor(p)
  for (const h of effectiveGlobalHeaderParams.value) headerValues[h.name] = h.value
  for (const q of effectiveGlobalQueryParams.value) queryValues[q.name] = q.value

  requestPath.value = props.endpoint.path

  const firstCt = contentTypes.value[0] ?? ''
  const detected = detectMode(firstCt)
  bodyMode.value = hasBody.value ? detected.mode : 'none'
  rawType.value = detected.rawType
  resetBodyContent()
  paramTab.value = availableParamTabs.value[0] ?? ''
}

function pickFilled(
  store: Record<string, string>,
  rows: { name: string }[]
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const r of rows) {
    const v = (store[r.name] ?? '').trim()
    if (v !== '') out[r.name] = v
  }
  return out
}

function buildHeaders(): Record<string, string> {
  const h: Record<string, string> = {}
  for (const p of opHeaderParams.value) {
    const v = (headerValues[p.name] ?? '').trim()
    if (v) h[p.name] = v
  }
  for (const g of effectiveGlobalHeaderParams.value) {
    const v = (headerValues[g.name] ?? '').trim()
    if (v) h[g.name] = v
  }
  if (bodyMode.value === 'none' || bodyMode.value === 'form-data') return h
  if (bodyMode.value === 'binary') {
    h['Content-Type'] = binaryFile.value?.type || 'application/octet-stream'
  } else {
    h['Content-Type'] = selectedContentType.value
  }
  return h
}

function buildBody(): string | FormData | File | null {
  if (bodyMode.value === 'none') return null
  if (bodyMode.value === 'raw') return bodyText.value
  if (bodyMode.value === 'x-www-form-urlencoded') {
    const params = new URLSearchParams()
    for (const item of formItems) {
      if (item.key.trim()) params.append(item.key.trim(), item.value)
    }
    return params.toString()
  }
  if (bodyMode.value === 'form-data') {
    const fd = new FormData()
    for (const item of formItems) {
      if (item.key.trim()) fd.append(item.key.trim(), item.value)
    }
    if (binaryFile.value) fd.append('file', binaryFile.value)
    return fd
  }
  if (bodyMode.value === 'binary') return binaryFile.value
  return null
}

function addFormItem(): void {
  formItems.push({ key: '', value: '' })
}

function removeFormItem(idx: number): void {
  formItems.splice(idx, 1)
  if (formItems.length === 0) formItems.push({ key: '', value: '' })
}

function onFileChange(file: File | null): void {
  binaryFile.value = file
}

function formatBody(): void {
  error.value = null
  if (!isRawJson.value) return
  try {
    bodyText.value = JSON.stringify(JSON.parse(bodyText.value), null, 2)
  } catch {
    error.value = '请求体不是合法 JSON'
  }
}

async function onSend(): Promise<void> {
  sending.value = true
  error.value = null
  response.value = null
  const input = {
    method: props.endpoint.method,
    baseUrl: baseUrl.value,
    path: effectiveRequestPath.value,
    pathParams: pickFilled(pathValues, pathParams.value),
    queryParams: pickFilled(queryValues, effectiveQueryParams.value),
    headers: buildHeaders(),
    body: buildBody()
  }
  try {
    if (useMock.value) {
      const data = generateExample(responseSchema.value, doc.spec)
      response.value = await mockResponse(mockStatus.value, data)
    } else {
      response.value = await sendRequest(input)
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    sending.value = false
  }
}

function statusType(code: number): 'ok' | 'redirect' | 'warn' | 'err' {
  if (code >= 500) return 'err'
  if (code >= 400) return 'warn'
  if (code >= 300) return 'redirect'
  return 'ok'
}

onMounted(resetForm)
watch(
  () => props.endpoint.id,
  () => resetForm()
)
watch(selectedContentType, () => resetBodyContent())
</script>

<template>
  <el-card class="try-card" shadow="never">
    <template #header>
      <div class="try-head">
        <span class="try-title">调试</span>
        <span class="try-sub">Try It Out</span>
      </div>
    </template>

    <!-- URL 栏 -->
    <div class="try-bar">
      <MethodBadge :method="endpoint.method" />
      <el-input v-model="baseUrl" class="try-base" placeholder="Base URL" size="default" />
      <el-input v-model="requestPath" class="try-path" placeholder="/path" size="default" />
      <el-switch
        v-model="useMock"
        class="try-mock"
        inline-prompt
        active-text="模拟"
        inactive-text="真实"
        title="模拟响应：由 OpenAPI 响应 schema 合成示例，不发起真实请求"
      />
      <el-button type="primary" :loading="sending" @click="onSend">发送</el-button>
    </div>
    <div class="try-resolved">
      <span class="try-verb">{{ endpoint.method.toUpperCase() }}</span>
      <code>{{ resolvedUrl }}</code>
    </div>

    <el-tabs v-if="availableParamTabs.length" v-model="paramTab" class="try-tabs" type="border-card">
      <el-tab-pane v-if="pathParams.length" label="路径参数" name="path">
        <el-form label-position="left" label-width="180px" class="try-form">
          <el-form-item v-for="p in pathParams" :key="`path-${p.name}`" :label="p.name" :required="p.required">
            <el-input v-model="pathValues[p.name]" size="small" :placeholder="p.description || p.name" />
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="opHeaderParams.length || effectiveGlobalHeaderParams.length" label="请求头" name="header">
        <el-form label-position="left" label-width="180px" class="try-form">
          <el-form-item v-for="p in opHeaderParams" :key="`h-${p.name}`" :label="p.name" :required="p.required">
            <el-input v-model="headerValues[p.name]" size="small" :placeholder="p.description || p.name" />
          </el-form-item>
          <el-form-item v-for="g in effectiveGlobalHeaderParams" :key="`g-${g.name}`">
            <template #label>{{ g.name }} <span class="global-hint">(全局)</span></template>
            <el-input v-model="headerValues[g.name]" size="small" :placeholder="g.value || g.name" />
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="queryParams.length || effectiveGlobalQueryParams.length" label="查询参数" name="query">
        <el-form label-position="left" label-width="180px" class="try-form">
          <el-form-item v-for="p in queryParams" :key="`query-${p.name}`" :label="p.name" :required="p.required">
            <el-input v-model="queryValues[p.name]" size="small" :placeholder="p.description || p.name" />
          </el-form-item>
          <el-form-item v-for="q in effectiveGlobalQueryParams" :key="`gq-${q.name}`">
            <template #label>{{ q.name }} <span class="global-hint">(全局)</span></template>
            <el-input v-model="queryValues[q.name]" size="small" :placeholder="q.value || q.name" />
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="hasBody" label="请求体" name="body">
        <div class="try-body-modes">
          <el-radio-group v-model="bodyMode" size="small">
            <el-radio-button label="none">none</el-radio-button>
            <el-radio-button label="form-data">form-data</el-radio-button>
            <el-radio-button label="x-www-form-urlencoded">x-www-form-urlencoded</el-radio-button>
            <el-radio-button label="raw">raw</el-radio-button>
            <el-radio-button label="binary">binary</el-radio-button>
          </el-radio-group>
          <el-select v-if="bodyMode === 'raw'" v-model="rawType" size="small" class="try-raw-type">
            <el-option label="Text" value="text" />
            <el-option label="JavaScript" value="javascript" />
            <el-option label="JSON" value="json" />
            <el-option label="HTML" value="html" />
            <el-option label="XML" value="xml" />
          </el-select>
        </div>

        <!-- raw 编辑器 -->
        <template v-if="bodyMode === 'raw'">
          <div class="try-body-bar">
            <el-button
              v-if="isRawJson"
              size="small"
              text
              bg
              @click="formatBody"
            >格式化</el-button>
          </div>
          <el-input
            v-model="bodyText"
            type="textarea"
            :rows="10"
            class="try-body"
            spellcheck="false"
          />
        </template>

        <!-- form / multipart 编辑器 -->
        <template v-if="bodyMode === 'form-data' || bodyMode === 'x-www-form-urlencoded'">
          <div class="try-form-table">
            <div class="try-form-head">
              <span>Key</span>
              <span>Value</span>
              <span />
            </div>
            <div v-for="(item, idx) in formItems" :key="idx" class="try-form-row">
              <el-input v-model="item.key" size="small" placeholder="Key" />
              <el-input v-model="item.value" size="small" placeholder="Value" />
              <el-button size="small" text @click="removeFormItem(idx)">
                <el-icon>
                  <Delete />
                </el-icon>
              </el-button>
            </div>
          </div>
          <el-button size="small" text bg class="try-add-row" @click="addFormItem">+ Add new row</el-button>
          <div v-if="bodyMode === 'form-data'" class="try-file-row">
            <span class="try-file-label">文件</span>
            <el-upload
              :auto-upload="false"
              :show-file-list="false"
              :on-change="(file: UploadFile) => onFileChange(file.raw ?? null)"
            >
              <el-button size="small" text bg>
                {{ binaryFile ? binaryFile.name : 'Select File' }}
              </el-button>
            </el-upload>
          </div>
        </template>

        <!-- binary 编辑器 -->
        <template v-if="bodyMode === 'binary'">
          <div class="try-file-row">
            <el-upload
              :auto-upload="false"
              :show-file-list="false"
              :on-change="(file: UploadFile) => onFileChange(file.raw ?? null)"
            >
              <el-button size="small" text bg>Select File</el-button>
            </el-upload>
            <span v-if="binaryFile" class="try-file-name">{{ binaryFile.name }}</span>
          </div>
        </template>
      </el-tab-pane>
    </el-tabs>

    <!-- 错误 -->
    <el-alert
      v-if="error"
      class="try-result"
      type="error"
      :closable="false"
      :title="error"
    />

    <!-- 响应 -->
    <div v-if="response" class="try-result">
      <el-divider>响应</el-divider>
      <div class="try-resp-head">
        <span class="try-status" :class="`st-${statusType(response.status)}`">
          {{ response.status }} {{ response.statusText }}
        </span>
        <span class="try-dur">{{ response.durationMs }} ms</span>
        <el-tag v-if="response.mock" size="small" type="warning" effect="plain">模拟</el-tag>
      </div>

      <div v-if="Object.keys(response.headers).length" class="try-resp-sec">
        <div class="try-sec-title">响应头</div>
        <div class="try-headers">
          <div v-for="(v, k) in response.headers" :key="k" class="try-header-row">
            <code class="try-header-key">{{ k }}</code>
            <code class="try-header-val">{{ v }}</code>
          </div>
        </div>
      </div>

      <div class="try-resp-sec">
        <div class="try-sec-title">响应体</div>
        <pre class="try-resp-body">{{ responseBodyText }}</pre>
      </div>
    </div>
  </el-card>
</template>

<style scoped>
.try-card {
  border-radius: var(--yao-api-radius);
  margin-bottom: 8px;
}
.try-card :deep(.el-card__body) {
  padding: var(--yao-api-space-lg);
}
.try-form {
  margin-top: 4px;
}
.try-form :deep(.el-form-item) {
  margin-bottom: 12px;
}
.try-form :deep(.el-form-item__label) {
  color: var(--yao-api-text);
}
.global-hint {
  font-size: 12px;
  color: var(--yao-api-muted);
  margin-left: 4px;
}
.try-tabs {
  margin-top: var(--yao-api-space-lg);
  border-radius: var(--yao-api-radius);
}
.try-tabs :deep(.el-tabs__header) {
  border-radius: var(--yao-api-radius) var(--yao-api-radius) 0 0;
}
.try-tabs :deep(.el-tabs__content) {
  padding: var(--yao-api-space-lg);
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
  color: var(--yao-api-text);
}
.try-sub {
  font-size: 12px;
  color: var(--yao-api-muted);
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
  color: var(--yao-api-subtext);
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.try-resolved code {
  background: var(--yao-api-bg);
  padding: 2px 8px;
  border-radius: 6px;
  font-family: 'SFMono-Regular', Consolas, monospace;
  word-break: break-all;
}
.try-verb {
  font-weight: 700;
  color: var(--yao-api-primary);
}
.try-sec-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--yao-api-text);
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
  justify-content: flex-end;
  margin-bottom: 6px;
}
.try-body :deep(textarea) {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
}
.try-form-table {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--yao-api-border);
  border-radius: 8px;
  overflow: hidden;
}
.try-form-head {
  display: grid;
  grid-template-columns: 1fr 1fr 44px;
  gap: 10px;
  font-size: 12px;
  color: var(--yao-api-muted);
  padding: 8px 12px;
  background: var(--yao-api-bg);
  border-bottom: 1px solid var(--yao-api-border);
}
.try-form-row {
  display: grid;
  grid-template-columns: 1fr 1fr 44px;
  gap: 10px;
  align-items: center;
  padding: 6px 12px;
}
.try-form-row:not(:last-child) {
  border-bottom: 1px solid var(--yao-api-border);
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
  color: var(--yao-api-text);
  min-width: 40px;
}
.try-file-name {
  font-size: 13px;
  color: var(--yao-api-subtext);
}
.try-result {
  margin-top: 14px;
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
  color: var(--yao-api-muted);
}
.try-resp-sec {
  margin-top: 10px;
}
.try-headers {
  background: var(--yao-api-bg);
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
  color: var(--yao-api-primary);
  flex: none;
  min-width: 140px;
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.try-header-val {
  color: var(--yao-api-subtext);
  word-break: break-all;
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.try-resp-body {
  background: var(--yao-api-bg);
  border-radius: 8px;
  padding: 12px;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--yao-api-text);
  overflow-x: auto;
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
