<script setup lang="ts">
// 调试响应体查看器：以 response.rawText（浏览器 Response.text() 解码后的完整文本）为唯一事实来源。
//
// - Pretty：用无损解析器（utils/json-source.ts）建树，按行渲染（JsonTree.vue），节点以唯一 id 标识；
//   当前折叠状态的完整逻辑行按「最大行数 + 累计 token 预览字符」双预算动态分页渲染，每页通过
//   首页 / 上一页 / 页码跳转 / 下一页 / 末页访问，窗口内同时渲染的行数与文本量严格受限；
// - 字段显示另受单字段与当前页累计字符预算约束（utils/json-display.ts），超长 token 仅显示有限预览与
//   明确标记，点击字段可复制完整原始 token 或解码文本，并可打开受控分段的长字段查看对话框；
// - Raw：原文逐字原样展示（不重排、不裁剪），仅在不超过高亮上限时做词法高亮；超过直接渲染上限时
//   按受控字符分段纯文本阅读（首段 / 上一段 / 下一段 / 末段 / 跳转），复制始终获得完整原文；
// - 空 / 合法 null / 非法 JSON / 非 JSON / 超限 / 二进制媒体类型均给出明确提示，不阻止查看；
// - 全部以文本节点渲染（无 v-html），不执行响应内容，不引入外部资源；
// - 查看模式偏好由父组件持有（同一接口的后续响应保留），展开状态属于当前响应实例并由新响应重置。
import { computed, nextTick, ref, watch } from 'vue'
import { CopyDocument } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { useI18n } from '@/i18n'
import type { TryResponse } from '@/api/request'
import { JSON_LIMITS, parseJsonSource } from '@/utils/json-source'
import {
  DEFAULT_EXPAND_DEPTH,
  VIEWER_LIMITS,
  allContainers,
  buildTreeRows,
  defaultCollapsed,
  formatBytes,
  pageIndexForRow,
  rowIndexById
} from '@/utils/json-tree'
import { tokenizeJson, type JsonToken } from '@/utils/json-tokens'
import {
  TEXT_SEGMENT_CHARS,
  buildTextSegmentBoundaries,
  type FieldSelection
} from '@/utils/json-display'
import { formatNodePath } from '@/utils/json-path'
import JsonTree from './JsonTree.vue'
import TextSegmentControls from './TextSegmentControls.vue'
import CompactPager from './CompactPager.vue'

type ViewMode = 'pretty' | 'raw'

const props = defineProps<{
  response: TryResponse
  /** 用户在同一接口上手动选择的查看模式；null 表示尚未选择（默认 Pretty，兼容时） */
  modePreference?: ViewMode | null
}>()
const emit = defineEmits<{ (e: 'update:modePreference', mode: ViewMode): void }>()
const { t, locale } = useI18n()

function formatCount(n: number): string {
  return n.toLocaleString(locale.value === 'en-US' ? 'en-US' : 'zh-CN')
}

const rawText = computed(() => props.response.rawText ?? '')
const parse = computed(() => parseJsonSource(rawText.value))

/** 响应实际返回的 Content-Type 头（保留参数原貌，用于展示） */
const rawContentType = computed(() => {
  const headers = props.response.headers ?? {}
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type')
  return key ? (headers[key] ?? '') : ''
})
/** 归一化媒体类型（仅用于识别，不用于展示） */
const contentType = computed(() => rawContentType.value.split(';')[0].trim().toLowerCase())
const isJsonContentType = computed(() => {
  const ct = contentType.value
  return ct === 'application/json' || ct === 'text/json' || ct.endsWith('+json')
})
const BINARY_MEDIA_TYPES = new Set([
  'application/octet-stream',
  'application/pdf',
  'application/zip',
  'application/gzip',
  'application/x-gzip',
  'application/x-tar',
  'application/x-7z-compressed',
  'application/x-rar-compressed',
  'application/wasm',
  'application/msword',
  'application/java-archive',
  'application/protobuf',
  'application/x-protobuf'
])
const isBinaryType = computed(() => {
  const ct = contentType.value
  if (!ct || isJsonContentType.value || ct.startsWith('text/') || ct.endsWith('+xml') || ct === 'image/svg+xml') return false
  if (/^(image|audio|video|font)\//.test(ct)) return true
  if (ct.startsWith('application/vnd.openxmlformats-officedocument.') || ct.startsWith('application/vnd.oasis.opendocument.')) return true
  return BINARY_MEDIA_TYPES.has(ct)
})

// 用户手动选择的模式：同一接口的后续响应保留；当前响应不适用 Pretty（解析失败或超限）时自动 Raw
const mode = computed<ViewMode>(() => {
  if (!parse.value.ok) return 'raw'
  return props.modePreference === 'raw' ? 'raw' : 'pretty'
})

// 展开状态：节点以唯一 id 记录；新响应到达时重置为默认两层展开
const collapsed = ref<Set<number>>(new Set())
// 逻辑行分页状态：新响应到达时重置到首页；展开 / 折叠后保持操作节点所在页
const page = ref(0)
const pageJumpInput = ref<string | number>('1')
// 当前选中的超长字段（由 JsonTree 的预览字段触发），用于提供完整字段复制操作
const selectedField = ref<FieldSelection | null>(null)
// 长字段查看对话框状态（仅保存字段引用与分段索引，不复制完整字段文本）
const fieldViewerOpen = ref(false)
const fieldViewMode = ref<'raw' | 'decoded'>('raw')
const fieldViewSegment = ref(0)
// Raw 大体积文本分段阅读位置；同一响应 Pretty / Raw 切换时保留，新响应重置
const rawSegmentIndex = ref(0)
// 响应体根元素与长字段分段文本元素，用于受控滚动定位（不操作 window）
const rootRef = ref<HTMLElement | null>(null)
const fvTextRef = ref<HTMLElement | null>(null)
watch(
  () => props.response,
  () => {
    collapsed.value = parse.value.ok ? defaultCollapsed(parse.value.source, DEFAULT_EXPAND_DEPTH) : new Set()
    page.value = 0
    pageJumpInput.value = '1'
    selectedField.value = null
    fieldViewerOpen.value = false
    fieldViewMode.value = 'raw'
    fieldViewSegment.value = 0
    rawSegmentIndex.value = 0
  },
  { immediate: true }
)

const tree = computed(() => {
  if (!parse.value.ok || mode.value !== 'pretty') return null
  return buildTreeRows(parse.value.source, collapsed.value, VIEWER_LIMITS.maxRenderedRows, page.value)
})
// 折叠 / 展开导致总页数变化时，把实际页码同步回状态，避免停留在越界页码
watch(
  () => tree.value?.page,
  (current) => {
    if (current === undefined) return
    if (current !== page.value) page.value = current
    pageJumpInput.value = String(current + 1)
  }
)
// 当前页变化或折叠状态变化后，若选中的字段已不在当前窗口，则取消选中
watch(
  () => tree.value?.rows,
  (rows) => {
    const selected = selectedField.value
    if (!selected || !rows) return
    if (!rows.some((row) => row.kind !== 'more' && row.id === selected.id)) {
      selectedField.value = null
      fieldViewerOpen.value = false
    }
  }
)

/** 当前页起始逻辑行的祖先路径（仅分页时显示；键名与总长度均受安全预览限制） */
const pageContextPath = computed(() => {
  const p = parse.value
  const current = tree.value
  if (!p.ok || !current?.paginated) return ''
  const first = current.rows.find((row) => row.kind !== 'more')
  if (!first) return '$'
  return formatNodePath(p.source, first.id)
})

interface SelectedFieldInfo {
  target: 'key' | 'value'
  path: string
  /** 完整原始 JSON token（含引号 / 转义） */
  rawToken: string
  /** 解码后的完整文本；数字 / 布尔 / null 没有独立的解码文本 */
  decodedText: string | undefined
  rawLength: number
  decodedLength: number | undefined
}
const selectedFieldInfo = computed<SelectedFieldInfo | null>(() => {
  const selected = selectedField.value
  if (!selected || !parse.value.ok) return null
  const node = parse.value.source.nodes[selected.id]
  if (!node) return null
  if (selected.target === 'key') {
    if (node.keyRaw === undefined || node.key === undefined) return null
    return {
      target: 'key',
      path: formatNodePath(parse.value.source, selected.id),
      rawToken: node.keyRaw,
      decodedText: node.key,
      rawLength: node.keyRaw.length,
      decodedLength: node.key.length
    }
  }
  if (node.kind === 'object' || node.kind === 'array') return null
  const raw = node.raw ?? ''
  const decoded = node.kind === 'string' ? node.decoded : undefined
  return {
    target: 'value',
    path: formatNodePath(parse.value.source, selected.id),
    rawToken: raw,
    decodedText: decoded,
    rawLength: raw.length,
    decodedLength: decoded?.length
  }
})

const byteSize = computed(() => {
  const text = rawText.value
  if (!text) return 0
  try {
    return new TextEncoder().encode(text).length
  } catch {
    return text.length
  }
})

interface Hint {
  tone: 'info' | 'warning'
  text: string
}
const hints = computed<Hint[]>(() => {
  const out: Hint[] = []
  const raw = rawText.value
  if (!raw) return out
  const p = parse.value
  if (p.ok) {
    // 非 JSON Content-Type 下仍是合法 JSON：继续支持结构化展示，仅给出轻量提示
    if (contentType.value && !isJsonContentType.value) {
      out.push({ tone: 'info', text: t('try.view.nonJsonType', { type: rawContentType.value }) })
    }
  } else {
    switch (p.reason) {
      case 'too-large':
        out.push({
          tone: 'warning',
          text: t('try.view.tooLarge', {
            size: formatCount(raw.length),
            limit: formatCount(JSON_LIMITS.maxTextLength)
          })
        })
        break
      case 'too-deep':
        out.push({ tone: 'warning', text: t('try.view.tooDeep', { depth: JSON_LIMITS.maxDepth }) })
        break
      case 'too-many-nodes':
        out.push({ tone: 'warning', text: t('try.view.tooManyNodes', { count: formatCount(JSON_LIMITS.maxNodes) }) })
        break
      default:
        // JSON 声明与内容不符 → 警告；普通非 JSON 文本 → 中性回退提示
        out.push({
          tone: isJsonContentType.value ? 'warning' : 'info',
          text: isJsonContentType.value
            ? t('try.view.typeMismatch', { type: rawContentType.value })
            : t('try.view.invalid')
        })
    }
  }
  if (isBinaryType.value) {
    out.push({ tone: 'info', text: t('try.view.binary', { type: rawContentType.value }) })
  }
  if (mode.value === 'raw' && highlight.value.suppressed && !rawPreview.value) {
    out.push({ tone: 'info', text: t('try.view.highlightOff') })
  }
  return out
})

// ---- Raw 模式 ----
const rawPreview = computed(() => rawText.value.length > VIEWER_LIMITS.rawPreviewChars)
/** 大体积 Raw 的分段大小：不超过受控字符硬上限，也不超过 Raw 直接高亮阈值 */
const RAW_SEGMENT_CHARS = Math.max(2, Math.min(TEXT_SEGMENT_CHARS, VIEWER_LIMITS.rawPreviewChars))
const rawSegmentBounds = computed(() => buildTextSegmentBoundaries(rawText.value, RAW_SEGMENT_CHARS))
const rawSegmentCount = computed(() => Math.max(1, rawSegmentBounds.value.length - 1))
const rawSegmentSafe = computed(() => Math.max(0, Math.min(rawSegmentCount.value - 1, rawSegmentIndex.value)))
const rawSegmentStart = computed(() => rawSegmentBounds.value[rawSegmentSafe.value] ?? 0)
const rawSegmentEnd = computed(
  () => rawSegmentBounds.value[rawSegmentSafe.value + 1] ?? rawSegmentStart.value
)
const rawSegmentText = computed(() => rawText.value.slice(rawSegmentStart.value, rawSegmentEnd.value))
watch(rawSegmentCount, (count) => {
  if (rawSegmentIndex.value > count - 1) rawSegmentIndex.value = count - 1
})
interface HighlightState {
  tokens: JsonToken[] | null
  /** 因大小 / token 密度限制停用高亮（不是语法不合法） */
  suppressed: boolean
}
const highlight = computed<HighlightState>(() => {
  const raw = rawText.value
  if (!raw) return { tokens: null, suppressed: false }
  if (rawPreview.value || raw.length > VIEWER_LIMITS.rawHighlightChars) {
    return { tokens: null, suppressed: true }
  }
  // 保留原文首尾空白：Raw 模式下 token 拼接结果必须与响应文本逐字一致；
  // maxTokens 限制同时生成的 span 数，高 token 密度大文本降级为纯文本。
  const tokens = tokenizeJson(raw, { preserveWhitespace: true, maxTokens: VIEWER_LIMITS.rawHighlightTokens })
  if (!tokens && parse.value.ok) return { tokens: null, suppressed: true }
  return { tokens, suppressed: false }
})

// ---- 长字段查看（受控分段；不使用 v-html，不把完整文本放入辅助属性） ----
const fieldViewerText = computed(() => {
  const info = selectedFieldInfo.value
  if (!info) return ''
  if (fieldViewMode.value === 'decoded' && info.decodedText !== undefined) return info.decodedText
  return info.rawToken
})
const fieldViewerBounds = computed(() =>
  buildTextSegmentBoundaries(fieldViewerText.value, TEXT_SEGMENT_CHARS)
)
const fieldViewerCount = computed(() => Math.max(1, fieldViewerBounds.value.length - 1))
const fieldViewerIndex = computed(() =>
  Math.max(0, Math.min(fieldViewerCount.value - 1, fieldViewSegment.value))
)
const fieldViewerStart = computed(() => fieldViewerBounds.value[fieldViewerIndex.value] ?? 0)
const fieldViewerEnd = computed(
  () => fieldViewerBounds.value[fieldViewerIndex.value + 1] ?? fieldViewerStart.value
)
const fieldViewerSegmentText = computed(() =>
  fieldViewerText.value.slice(fieldViewerStart.value, fieldViewerEnd.value)
)
watch(fieldViewerCount, (count) => {
  if (fieldViewSegment.value > count - 1) fieldViewSegment.value = count - 1
})
watch(fieldViewerOpen, (open) => {
  if (!open) {
    selectedField.value = null
    fieldViewMode.value = 'raw'
    fieldViewSegment.value = 0
  }
})

// ---- 操作 ----
function setMode(value: unknown): void {
  if (value !== 'pretty' && value !== 'raw') return
  if (value === 'pretty' && !parse.value.ok) return
  emit('update:modePreference', value)
}
function toggle(id: number): void {
  const p = parse.value
  if (!p.ok || id < 0 || !p.source.nodes[id]) return
  const set = new Set(collapsed.value)
  if (set.has(id)) set.delete(id)
  else set.add(id)
  collapsed.value = set
  // 节点自身的逻辑行下标在展开 / 折叠前后不变；把窗口切到包含该节点的页，尽量保持操作位置
  const rowIndex = rowIndexById(p.source, set, id)
  if (rowIndex >= 0) {
    page.value = pageIndexForRow(p.source, set, VIEWER_LIMITS.maxRenderedRows, rowIndex)
  }
}
function expandAll(): void {
  if (!parse.value.ok) return
  // 完整展开表示逻辑上展开全部容器；同时渲染的行数仍由分页预算约束
  collapsed.value = new Set()
  selectedField.value = null
  fieldViewerOpen.value = false
}
function collapseAll(): void {
  if (!parse.value.ok) return
  collapsed.value = new Set(allContainers(parse.value.source))
  page.value = 0
  pageJumpInput.value = '1'
  selectedField.value = null
  fieldViewerOpen.value = false
}
/** 将当前接口的共享内容滚动容器定位到响应体开头（不操作 window，不影响侧栏 / 其他 Tab） */
function scrollToResponseTop(): void {
  void nextTick(() => {
    const root = rootRef.value
    if (!root) return
    const container = root.closest('.doc-content') as HTMLElement | null
    if (!container) return
    const target =
      container.scrollTop + root.getBoundingClientRect().top - container.getBoundingClientRect().top - 8
    container.scrollTop = Math.max(0, target)
  })
}
function resetFieldTextScroll(): void {
  void nextTick(() => {
    if (fvTextRef.value) fvTextRef.value.scrollTop = 0
  })
}
function goPage(next: number): void {
  const current = tree.value
  if (!current?.paginated) return
  const target = Math.max(0, Math.min(current.pageCount - 1, next))
  if (target !== page.value) {
    page.value = target
    selectedField.value = null
    fieldViewerOpen.value = false
  }
  pageJumpInput.value = String(target + 1)
  // 只有用户主动翻页 / 跳转才定位到新页响应开头；展开 / 折叠 / 重置页码不走这里
  scrollToResponseTop()
}
function jumpToPage(): void {
  const current = tree.value
  if (!current?.paginated) return
  const parsed = Number.parseInt(String(pageJumpInput.value).trim(), 10)
  if (!Number.isFinite(parsed)) {
    pageJumpInput.value = String(current.page + 1)
    return
  }
  goPage(parsed - 1)
  pageJumpInput.value = String((tree.value?.page ?? current.page) + 1)
}
function goRawSegment(next: number): void {
  rawSegmentIndex.value = Math.max(0, Math.min(rawSegmentCount.value - 1, next))
  scrollToResponseTop()
}
function goFieldSegment(next: number): void {
  fieldViewSegment.value = Math.max(0, Math.min(fieldViewerCount.value - 1, next))
  resetFieldTextScroll()
}
function onSelectField(selection: FieldSelection | null): void {
  if (!selection) fieldViewerOpen.value = false
  selectedField.value = selection
}
function clearSelectedField(): void {
  fieldViewerOpen.value = false
  selectedField.value = null
}
function openFieldViewer(): void {
  if (!selectedFieldInfo.value) return
  fieldViewMode.value = 'raw'
  fieldViewSegment.value = 0
  fieldViewerOpen.value = true
  resetFieldTextScroll()
}
function setFieldViewMode(value: unknown): void {
  if (value !== 'raw' && value !== 'decoded') return
  fieldViewMode.value = value
  fieldViewSegment.value = 0
  resetFieldTextScroll()
}
async function copyFieldText(text: string, successKey: 'try.view.copiedRaw' | 'try.view.copiedDecoded'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(t(successKey))
  } catch {
    ElMessage.error(t('common.copyFailed'))
  }
}
function copySelectedRaw(): void {
  const info = selectedFieldInfo.value
  if (info) void copyFieldText(info.rawToken, 'try.view.copiedRaw')
}
function copySelectedDecoded(): void {
  const info = selectedFieldInfo.value
  if (info?.decodedText !== undefined) void copyFieldText(info.decodedText, 'try.view.copiedDecoded')
}
async function copy(): Promise<void> {
  if (!rawText.value) return
  try {
    await navigator.clipboard.writeText(rawText.value)
    ElMessage.success(t('common.copied'))
  } catch {
    ElMessage.error(t('common.copyFailed'))
  }
}
</script>

<template>
  <div ref="rootRef" class="rb">
    <div class="rb-bar">
      <div class="rb-heading">
        <span class="rb-title">{{ t('try.responseBody') }}</span>
        <span class="rb-meta">
          <span class="rb-size" :title="t('try.view.sizeTitle')">{{ formatBytes(byteSize) }}</span>
          <span class="rb-sep">·</span>
          <span class="rb-ct" :title="rawContentType || undefined">{{ rawContentType || t('try.view.contentTypeMissing') }}</span>
        </span>
      </div>
      <div class="rb-actions">
        <el-radio-group
          :model-value="mode"
          size="small"
          class="rb-mode"
          :aria-label="t('try.responseBody')"
          @update:model-value="setMode"
        >
          <el-radio-button value="pretty" :disabled="!parse.ok">{{ t('try.view.pretty') }}</el-radio-button>
          <el-radio-button value="raw">{{ t('try.view.raw') }}</el-radio-button>
        </el-radio-group>
        <template v-if="mode === 'pretty' && parse.ok">
          <el-button size="small" text bg @click="expandAll">{{ t('try.view.expandAll') }}</el-button>
          <el-button size="small" text bg @click="collapseAll">{{ t('try.view.collapseAll') }}</el-button>
        </template>
        <el-button size="small" text bg :icon="CopyDocument" :disabled="!rawText" @click="copy">{{ t('common.copy') }}</el-button>
      </div>
    </div>

    <div v-for="(hint, i) in hints" :key="i" class="rb-hint" :class="hint.tone">{{ hint.text }}</div>

    <div v-if="mode === 'pretty' && parse.ok && tree?.paginated" class="rb-pager">
      <div class="rb-pager-row">
        <el-button size="small" text bg :disabled="tree.page === 0" @click="goPage(0)">{{ t('try.view.firstPage') }}</el-button>
        <el-button size="small" text bg :disabled="tree.page === 0" @click="goPage(tree.page - 1)">{{ t('try.view.prevPage') }}</el-button>
        <span class="rb-pager-range">
          {{ t('try.view.pageRange', { start: formatCount(tree.rangeStart + 1), end: formatCount(tree.rangeEnd), total: formatCount(tree.total) }) }}
        </span>
        <el-button size="small" text bg :disabled="tree.page >= tree.pageCount - 1" @click="goPage(tree.page + 1)">{{ t('try.view.nextPage') }}</el-button>
        <el-button size="small" text bg :disabled="tree.page >= tree.pageCount - 1" @click="goPage(tree.pageCount - 1)">{{ t('try.view.lastPage') }}</el-button>
        <span class="rb-pager-count">{{ t('try.view.pageOf', { page: formatCount(tree.page + 1), pages: formatCount(tree.pageCount) }) }}</span>
        <span class="rb-pager-jump">
          <input
            v-model="pageJumpInput"
            class="rb-page-input"
            type="number"
            min="1"
            :max="tree.pageCount"
            inputmode="numeric"
            :aria-label="t('try.view.pageJumpLabel')"
            :title="t('try.view.pageJumpLabel')"
            @keydown.enter.prevent="jumpToPage"
          />
          <el-button size="small" text bg @click="jumpToPage">{{ t('try.view.jump') }}</el-button>
        </span>
      </div>
      <div class="rb-pager-note">
        <span>{{ t('try.view.pageNote') }}</span>
        <span class="rb-pager-context">{{ t('try.view.pageContext', { path: pageContextPath }) }}</span>
      </div>
    </div>

    <div v-if="mode === 'pretty' && parse.ok && selectedFieldInfo" class="rb-field">
      <div class="rb-field-head">
        <span class="rb-field-title">{{ selectedFieldInfo.target === 'key' ? t('try.view.selectedKey') : t('try.view.selectedValue') }}</span>
        <span class="rb-field-meta">
          {{ t('try.view.fieldRawLength', { count: formatCount(selectedFieldInfo.rawLength) }) }}<template v-if="selectedFieldInfo.decodedLength !== undefined"> · {{ t('try.view.fieldDecodedLength', { count: formatCount(selectedFieldInfo.decodedLength) }) }}</template>
        </span>
        <el-button class="rb-field-clear" size="small" text @click="clearSelectedField">{{ t('try.view.clearSelection') }}</el-button>
      </div>
      <div class="rb-field-actions">
        <el-button size="small" text bg @click="openFieldViewer">{{ t('try.view.viewField') }}</el-button>
        <el-button size="small" text bg :title="t('try.view.copyRawHint')" @click="copySelectedRaw">{{ t('try.view.copyRawToken') }}</el-button>
        <el-button v-if="selectedFieldInfo.decodedText !== undefined" size="small" text bg :title="t('try.view.copyDecodedHint')" @click="copySelectedDecoded">{{ t('try.view.copyDecodedText') }}</el-button>
      </div>
      <div class="rb-field-note">{{ t('try.view.copyNote') }}</div>
    </div>

    <div v-if="!rawText" class="rb-empty">{{ t('try.view.empty') }}</div>

    <template v-else-if="mode === 'pretty' && tree && parse.ok">
      <JsonTree
        :source="parse.source"
        :rows="tree.rows"
        :selected-field="selectedField"
        @toggle="toggle"
        @select-field="onSelectField"
      />
      <CompactPager
        v-if="tree.paginated"
        :model-value="tree.page"
        :count="tree.pageCount"
        :prev-label="t('try.view.prevPage')"
        :next-label="t('try.view.nextPage')"
        :info-label="t('try.view.pageOf', { page: formatCount(tree.page + 1), pages: formatCount(tree.pageCount) })"
        @update:model-value="goPage"
      />
    </template>

    <template v-else>
      <template v-if="rawPreview">
        <div class="rb-hint info">{{ t('try.view.rawSegmentNote') }}</div>
        <TextSegmentControls
          :model-value="rawSegmentSafe"
          :count="rawSegmentCount"
          :start="rawSegmentStart"
          :end="rawSegmentEnd"
          :total="rawText.length"
          @update:model-value="goRawSegment"
        />
        <pre class="rb-raw">{{ rawSegmentText }}</pre>
        <CompactPager
          v-if="rawSegmentCount > 1"
          :model-value="rawSegmentSafe"
          :count="rawSegmentCount"
          :prev-label="t('try.view.segmentPrev')"
          :next-label="t('try.view.segmentNext')"
          :info-label="t('try.view.segmentOf', { segment: formatCount(rawSegmentSafe + 1), count: formatCount(rawSegmentCount) })"
          @update:model-value="goRawSegment"
        />
      </template>
      <template v-else>
        <pre v-if="highlight.tokens" class="rb-raw"><span v-for="(tok, i) in highlight.tokens" :key="i" class="tok" :class="`tok-${tok.type}`">{{ tok.value }}</span></pre>
        <pre v-else class="rb-raw">{{ rawText }}</pre>
      </template>
    </template>

    <el-dialog
      v-model="fieldViewerOpen"
      :title="t('try.view.fieldViewerTitle')"
      width="min(860px, 92vw)"
      class="rb-field-dialog"
    >
      <template v-if="selectedFieldInfo">
        <div class="fv-head">
          <div class="fv-path-row">
            <span class="fv-kind">{{ selectedFieldInfo.target === 'key' ? t('try.view.selectedKey') : t('try.view.selectedValue') }}</span>
            <code class="fv-path" :title="selectedFieldInfo.path">{{ selectedFieldInfo.path }}</code>
          </div>
          <div class="fv-meta">
            {{ t('try.view.fieldRawLength', { count: formatCount(selectedFieldInfo.rawLength) }) }}<template v-if="selectedFieldInfo.decodedLength !== undefined"> · {{ t('try.view.fieldDecodedLength', { count: formatCount(selectedFieldInfo.decodedLength) }) }}</template>
          </div>
        </div>
        <div class="fv-toolbar">
          <el-radio-group
            v-if="selectedFieldInfo.decodedText !== undefined"
            :model-value="fieldViewMode"
            size="small"
            @update:model-value="setFieldViewMode"
          >
            <el-radio-button value="raw">{{ t('try.view.viewRawToken') }}</el-radio-button>
            <el-radio-button value="decoded">{{ t('try.view.viewDecodedText') }}</el-radio-button>
          </el-radio-group>
          <div class="fv-actions">
            <el-button size="small" text bg :title="t('try.view.copyRawHint')" @click="copySelectedRaw">{{ t('try.view.copyRawToken') }}</el-button>
            <el-button v-if="selectedFieldInfo.decodedText !== undefined" size="small" text bg :title="t('try.view.copyDecodedHint')" @click="copySelectedDecoded">{{ t('try.view.copyDecodedText') }}</el-button>
          </div>
        </div>
        <TextSegmentControls
          :model-value="fieldViewerIndex"
          :count="fieldViewerCount"
          :start="fieldViewerStart"
          :end="fieldViewerEnd"
          :total="fieldViewerText.length"
          @update:model-value="goFieldSegment"
        />
        <pre ref="fvTextRef" class="fv-text">{{ fieldViewerSegmentText }}</pre>
        <div class="fv-note">{{ t('try.view.segmentNote') }}</div>
      </template>
      <template #footer>
        <el-button size="small" @click="fieldViewerOpen = false">{{ t('try.view.closeViewer') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.rb {
  margin-top: 10px;
  min-width: 0;
  max-width: 100%;
}
.rb-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.rb-heading {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.rb-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--yaodoc-text);
  flex: none;
}
.rb-meta {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
  font-size: 12px;
  color: var(--yaodoc-muted);
}
.rb-size {
  white-space: nowrap;
  cursor: help;
}
.rb-sep {
  color: var(--yaodoc-muted);
}
.rb-ct {
  font-family: 'SFMono-Regular', Consolas, monospace;
  overflow-wrap: anywhere;
}
.rb-actions {
  display: flex;
  align-items: center;
  gap: 6px 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.rb-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.rb-mode {
  flex-wrap: wrap;
}
.rb-mode :deep(.el-radio-button__inner) {
  padding: 5px 10px;
  font-size: 12px;
}
.rb-pager,
.rb-field {
  margin-bottom: 8px;
  padding: 8px 10px;
  border: 1px solid var(--yaodoc-border);
  border-radius: 8px;
  background: var(--yaodoc-panel);
  font-size: 12px;
  line-height: 1.5;
  color: var(--yaodoc-subtext);
  min-width: 0;
  overflow-wrap: anywhere;
}
.rb-pager {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.rb-pager-row,
.rb-pager-note,
.rb-field-head,
.rb-field-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}
.rb-pager-row :deep(.el-button + .el-button),
.rb-field-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.rb-pager-range {
  color: var(--yaodoc-text);
  font-weight: 600;
}
.rb-pager-count,
.rb-pager-note,
.rb-field-meta,
.rb-field-note {
  color: var(--yaodoc-muted);
}
.rb-pager-context {
  font-family: 'SFMono-Regular', Consolas, monospace;
  color: var(--yaodoc-subtext);
  min-width: 0;
}
.rb-pager-jump {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.rb-page-input {
  width: 68px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--yaodoc-border);
  border-radius: 6px;
  background: var(--yaodoc-bg);
  color: var(--yaodoc-text);
  font: inherit;
  text-align: center;
}
.rb-page-input:focus-visible {
  outline: 2px solid var(--yaodoc-primary);
  outline-offset: -1px;
}
.rb-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: var(--yaodoc-bg);
}
.rb-field-title {
  color: var(--yaodoc-text);
  font-weight: 600;
}
.rb-field-clear {
  margin-left: auto;
}
.rb-field-actions :deep(.el-button) {
  font-size: 12px;
}
.rb-field-note {
  font-size: 11.5px;
}
.fv-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--yaodoc-subtext);
  min-width: 0;
}
.fv-path-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.fv-kind {
  flex: none;
  padding: 0 6px;
  border-radius: 8px;
  line-height: 18px;
  font-size: 11.5px;
  color: var(--yaodoc-primary);
  background: var(--yaodoc-primary-soft2);
  border: 1px solid var(--yaodoc-primary-soft);
}
.fv-path {
  min-width: 0;
  font-family: 'SFMono-Regular', Consolas, monospace;
  color: var(--yaodoc-text);
  overflow-wrap: anywhere;
}
.fv-meta,
.fv-note {
  color: var(--yaodoc-muted);
  font-size: 12px;
}
.fv-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-bottom: 8px;
  min-width: 0;
}
.fv-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.fv-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.fv-text {
  margin: 0;
  max-height: 48vh;
  overflow: auto;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--yaodoc-bg);
  border: 1px solid var(--yaodoc-border);
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--yaodoc-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-all;
}
.fv-note {
  margin-top: 8px;
  line-height: 1.5;
}
.rb-hint {
  margin-bottom: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.rb-hint.info {
  color: var(--yaodoc-subtext);
  background: var(--yaodoc-panel);
  border: 1px solid var(--yaodoc-border);
}
.rb-hint.warning {
  color: #b45309;
  background: #fff7e6;
  border: 1px solid #f3d19e;
}
:root.dark .rb-hint.warning {
  color: #f0a55a;
  background: rgba(208, 134, 11, 0.15);
  border-color: rgba(208, 134, 11, 0.35);
}
.rb-empty {
  padding: 14px 12px;
  border-radius: 8px;
  background: var(--yaodoc-bg);
  color: var(--yaodoc-muted);
  font-size: 13px;
}
.rb-raw {
  margin: 0;
  max-width: 100%;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--yaodoc-bg);
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--yaodoc-text);
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
.tok-key {
  color: var(--yaodoc-tok-key);
}
.tok-str {
  color: var(--yaodoc-tok-str);
}
.tok-num {
  color: var(--yaodoc-tok-num);
}
.tok-bool {
  color: var(--yaodoc-tok-bool);
}
.tok-null {
  color: var(--yaodoc-tok-null);
}
.tok-punct {
  color: var(--yaodoc-tok-punct);
}
</style>
