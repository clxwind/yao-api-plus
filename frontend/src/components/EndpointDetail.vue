<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import { CopyDocument } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import type {
  Endpoint,
  ParameterObject,
  RequestBodyObject,
  ResponseObject
} from '@/types/openapi'
import MethodBadge from './MethodBadge.vue'
import TryItOut from './TryItOut.vue'
import { isRef, schemaTypeName, generateExample } from '@/utils/schema'
import { useDocStore } from '@/store/doc'

const props = defineProps<{ endpoint: Endpoint }>()
const doc = useDocStore()

const md = new MarkdownIt()
const op = computed(() => props.endpoint.operation)
const activeTab = ref('doc')

// 文档页内层标签：请求参数（含请求体）/ 响应状态 / 响应参数
const docSectionTab = ref('')
const docSectionTabs = computed(() => {
  const tabs: string[] = []
  if (params.value.length || requestBody.value) tabs.push('params')
  if (responses.value.length) tabs.push('status')
  if (responseSchema.value) tabs.push('schema')
  return tabs
})

// 切换接口时重置回「文档」标签（组件实例被复用，activeTab 不会自动回到初始值）
watch(
  () => props.endpoint.id,
  () => {
    activeTab.value = 'doc'
    docSectionTab.value = docSectionTabs.value[0] ?? ''
  }
)
onMounted(() => {
  docSectionTab.value = docSectionTabs.value[0] ?? ''
})

const renderedDescription = computed(() =>
  props.endpoint.description ? md.render(props.endpoint.description) : ''
)

interface ParamRow {
  name: string
  in: string
  required: boolean
  type: string
  description: string
}

const params = computed<ParamRow[]>(() =>
  (op.value.parameters ?? []).map((p) => {
    if (isRef(p)) {
      return { name: '(引用参数)', in: '-', required: false, type: 'ref', description: '' }
    }
    const param = p as ParameterObject
    return {
      name: param.name,
      in: param.in,
      required: !!param.required,
      type: schemaTypeName(param.schema),
      description: param.description ?? ''
    }
  })
)

const requestBody = computed<RequestBodyObject | null>(() => {
  const rb = op.value.requestBody
  if (!rb || isRef(rb)) return null
  return rb as RequestBodyObject
})

const requestSchemaName = computed(() => {
  const content = requestBody.value?.content
  if (!content) return '-'
  const key = Object.keys(content)[0]
  const media = content[key]
  return media ? schemaTypeName(media.schema) : '-'
})

const bodySchema = computed(() => {
  const content = requestBody.value?.content
  if (!content) return null
  const key = Object.keys(content)[0]
  const media = content[key]
  return media ? media.schema : null
})

const bodyExampleText = computed(() => {
  const ex = generateExample(bodySchema.value, doc.spec)
  return ex == null ? '' : JSON.stringify(ex, null, 2)
})

interface ResponseRow {
  code: string
  description: string
  schema: string
}

const responses = computed<ResponseRow[]>(() =>
  Object.entries(op.value.responses ?? {}).map(([code, r]) => {
    const resp = (isRef(r) ? {} : (r as ResponseObject)) as ResponseObject
    const content = resp.content
    const json = content?.['application/json']
    return {
      code,
      description: resp.description ?? '',
      schema: json ? schemaTypeName(json.schema) : '-'
    }
  })
)

const successKey = computed(() => {
  const keys = Object.keys(op.value.responses ?? {}).filter((k) => /^[23]\d\d$/.test(k))
  const sorted = keys.sort()
  return sorted[0] ?? Object.keys(op.value.responses ?? {})[0] ?? '200'
})
const responseSchema = computed(() => {
  const r = (op.value.responses ?? {})[successKey.value]
  if (!r || isRef(r)) return null
  const media = (r as ResponseObject).content?.['application/json']
  return media ? media.schema : null
})
const responseSchemaRawText = computed(() => {
  if (!responseSchema.value) return ''
  return JSON.stringify(responseSchema.value, null, 2)
})

const responseExampleText = computed(() => {
  const ex = generateExample(responseSchema.value, doc.spec)
  return ex == null ? '' : JSON.stringify(ex, null, 2)
})

// ---- Open / Script 标签 ----
const operationJson = computed(() => JSON.stringify(props.endpoint.operation, null, 2))

const sampleBaseUrl = computed(
  () => doc.spec?.servers?.[0]?.url ?? (typeof location !== 'undefined' ? location.origin : '')
)
const sampleUrl = computed(() => `${sampleBaseUrl.value.replace(/\/+$/, '')}${props.endpoint.path}`)

const scripts = computed(() => {
  const method = props.endpoint.method.toUpperCase()
  const url = sampleUrl.value
  const hasBody = !!requestBody.value
  const body = bodyExampleText.value
  const curlHeaders = hasBody
    ? ` \\\n  -H 'Content-Type: application/json'`
    : ''
  const curlBody = hasBody
    ? ` \\\n  -d '${body.replace(/'/g, "'\\''")}'`
    : ''
  const curl = `curl -X ${method} '${url}'${curlHeaders}${curlBody}`

  const python = `import requests

url = "${url}"${hasBody ? `
headers = {"Content-Type": "application/json"}
payload = ${body}` : ''}

response = requests.${props.endpoint.method}(url${hasBody ? ', json=payload, headers=headers' : ''})
print(response.json())`

  const javascript = `fetch("${url}", {
  method: "${method}"${hasBody ? `,
  headers: { "Content-Type": "application/json" },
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
    ElMessage.success('已复制到剪贴板')
  } catch {
    ElMessage.error('复制失败，请手动选择复制')
  }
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
      <el-tab-pane label="文档" name="doc">
        <el-tabs
          v-if="docSectionTabs.length"
          v-model="docSectionTab"
          class="detail-inner-tabs"
          type="border-card"
        >
          <el-tab-pane v-if="params.length || requestBody" label="请求参数" name="params">
            <el-table v-if="params.length" :data="params" size="small" border stripe>
              <el-table-column prop="name" label="参数名称" min-width="140" />
              <el-table-column prop="description" label="参数说明" min-width="200" />
              <el-table-column prop="in" label="请求类型" width="90" />
              <el-table-column prop="required" label="是否必须" width="90">
                <template #default="{ row }">
                  <el-tag size="small" :type="row.required ? 'danger' : 'info'">
                    {{ row.required ? 'true' : 'false' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="type" label="数据类型" width="130" />
            </el-table>

            <div v-if="requestBody" class="rb-block">
              <el-tag size="small" type="primary">{{ requestSchemaName }}</el-tag>
              <span class="rb-note">（在「调试」标签可构造并发起请求）</span>
            </div>
          </el-tab-pane>

          <el-tab-pane v-if="responses.length" label="响应状态" name="status">
            <el-table :data="responses" size="small" border stripe>
              <el-table-column prop="code" label="状态码" width="90" />
              <el-table-column prop="description" label="说明" min-width="200" />
              <el-table-column prop="schema" label="schema" width="160" />
            </el-table>
          </el-tab-pane>

          <el-tab-pane v-if="responseSchemaRawText" label="响应参数" name="schema">
            <pre class="raw-block">{{ responseSchemaRawText }}</pre>
          </el-tab-pane>
        </el-tabs>

      </el-tab-pane>

      <el-tab-pane label="调试" name="debug">
        <TryItOut :endpoint="endpoint" />
      </el-tab-pane>

      <el-tab-pane label="Open" name="open">
        <div class="code-card">
          <div class="code-head">
            <span class="code-lang">OpenAPI Operation</span>
            <el-button
              size="small"
              text
              :icon="CopyDocument"
              @click="copyCode(operationJson)"
            >复制</el-button>
          </div>
          <pre class="code-body">{{ operationJson }}</pre>
        </div>
      </el-tab-pane>

      <el-tab-pane label="Script" name="script">
        <el-tabs v-model="scriptTab" class="detail-inner-tabs" type="border-card">
          <el-tab-pane label="cURL" name="curl">
            <div class="code-card">
              <div class="code-head">
                <span class="code-lang">cURL</span>
                <el-button
                  size="small"
                  text
                  :icon="CopyDocument"
                  @click="copyCode(scripts.curl)"
                >复制</el-button>
              </div>
              <pre class="code-body">{{ scripts.curl }}</pre>
            </div>
          </el-tab-pane>
          <el-tab-pane label="Python" name="python">
            <div class="code-card">
              <div class="code-head">
                <span class="code-lang">Python requests</span>
                <el-button
                  size="small"
                  text
                  :icon="CopyDocument"
                  @click="copyCode(scripts.python)"
                >复制</el-button>
              </div>
              <pre class="code-body">{{ scripts.python }}</pre>
            </div>
          </el-tab-pane>
          <el-tab-pane label="JavaScript" name="javascript">
            <div class="code-card">
              <div class="code-head">
                <span class="code-lang">JavaScript fetch</span>
                <el-button
                  size="small"
                  text
                  :icon="CopyDocument"
                  @click="copyCode(scripts.javascript)"
                >复制</el-button>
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
  color: var(--yao-api-text);
}
.detail-summary {
  margin: 12px 0 4px;
  font-size: 18px;
  color: var(--yao-api-text);
}
.detail-desc {
  color: var(--yao-api-subtext);
  font-size: 14px;
  line-height: 1.7;
}
.detail-desc :deep(pre) {
  background: var(--yao-api-bg);
  padding: 12px;
  border-radius: 6px;
  overflow: auto;
}
.detail-tabs {
  margin-top: 16px;
}
.detail-inner-tabs {
  margin-top: 4px;
  border-radius: var(--yao-api-radius);
}
.detail-inner-tabs :deep(.el-tabs__header) {
  border-radius: var(--yao-api-radius) var(--yao-api-radius) 0 0;
}
.detail-inner-tabs :deep(.el-tabs__content) {
  padding: var(--yao-api-space-lg);
}
.rb-block {
  display: flex;
  align-items: center;
  gap: 10px;
}
.rb-note {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.code-card {
  border: 1px solid var(--yao-api-border);
  border-radius: var(--yao-api-radius);
  overflow: hidden;
}
.code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px 6px 12px;
  background: var(--yao-api-bg);
  border-bottom: 1px solid var(--yao-api-border);
}
.code-lang {
  font-size: 12px;
  font-weight: 600;
  color: var(--yao-api-subtext);
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.code-body {
  margin: 0;
  padding: 12px 14px;
  background: var(--yao-api-panel);
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--yao-api-text);
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
