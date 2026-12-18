<script setup lang="ts">
// JSON 节点树渲染器：接收当前分页窗口的扁平逻辑行（utils/json-tree.ts 的 buildTreeRows），按行渲染。
// - 全部以文本节点渲染（无 v-html），字符串 / 键显示原始 token（保留转义形式），解码值放入受长度保护的 title；
// - 容器行可点击或键盘操作折叠 / 展开（由父组件管理状态与分页窗口）；
// - 重复键分别展示并带低干扰标记；
// - 字段显示受单字段与当前窗口累计字符预算约束；超长字段显示有限预览与明确标记，
//   点击字段由父组件提供完整原始 token / 解码文本复制操作；
// - 颜色复用 --yaodoc-tok-*（四种主题 + 暗色已定义），样式与 SchemaExample / SchemaFieldTable 一致。
import { computed } from 'vue'
import { ArrowRight } from '@element-plus/icons-vue'
import { useI18n } from '@/i18n'
import type { JsonNode, JsonSource } from '@/utils/json-source'
import type { TreeRow } from '@/utils/json-tree'
import {
  FIELD_DISPLAY_LIMITS,
  createTextBudget,
  takeDisplayText,
  type FieldSelection,
  type FieldTarget,
  type TextDisplay
} from '@/utils/json-display'
import JsonFieldToken from './JsonFieldToken.vue'

const props = defineProps<{
  source: JsonSource
  rows: TreeRow[]
  selectedField?: FieldSelection | null
}>()
const emit = defineEmits<{
  (e: 'toggle', id: number): void
  (e: 'selectField', selection: FieldSelection | null): void
}>()

const { t, locale } = useI18n()

function formatCount(n: number): string {
  return n.toLocaleString(locale.value === 'en-US' ? 'en-US' : 'zh-CN')
}

const VALUE_CLASS: Record<string, string> = {
  string: 'tok-str',
  number: 'tok-num',
  boolean: 'tok-bool',
  null: 'tok-null'
}

interface RowViewModel {
  row: TreeRow
  node: JsonNode | null
  /** 容器开 / 闭括号 */
  open: string
  close: string
  /** 折叠预览文案（{count} 个键 / {count} 项 / 空对象 / 空数组） */
  preview: string
  /** 逗号 */
  comma: string
  valueClass: string
  duplicate: boolean
  expanded: boolean
  toggleLabel: string
  /** 页面边界提示文案（more 行） */
  moreText: string
  /** 已按字段 / 窗口预算裁剪的键与值展示 */
  keyDisplay: TextDisplay | null
  keyTitle: string | undefined
  keySelected: boolean
  valueDisplay: TextDisplay | null
  valueTitle: string | undefined
  valueSelected: boolean
}

const models = computed<RowViewModel[]>(() => {
  // 每次窗口重算都重新分配累计预算：预算属于「当前窗口」，翻页 / 折叠后按新的可见行顺序分配
  const textBudget = createTextBudget(FIELD_DISPLAY_LIMITS.windowChars)
  const titleBudget = createTextBudget(FIELD_DISPLAY_LIMITS.windowTitleChars)
  return props.rows.map((row) => {
    if (row.kind === 'more') {
      return {
        row,
        node: null,
        open: '',
        close: '',
        preview: '',
        comma: '',
        valueClass: '',
        duplicate: false,
        expanded: false,
        toggleLabel: '',
        moreText:
          row.gap === 'above'
            ? t('try.view.pageGapAbove', { hidden: formatCount(row.hidden ?? 0) })
            : t('try.view.pageGapBelow', { hidden: formatCount(row.hidden ?? 0) }),
        keyDisplay: null,
        keyTitle: undefined,
        keySelected: false,
        valueDisplay: null,
        valueTitle: undefined,
        valueSelected: false
      }
    }
    const node = props.source.nodes[row.id]
    const isObject = node.kind === 'object'
    const isArray = node.kind === 'array'
    const preview = !isObject && !isArray
      ? ''
      : node.count === 0
        ? isObject
          ? t('try.view.emptyObject')
          : t('try.view.emptyArray')
        : isObject
          ? t('try.view.keys', { count: formatCount(node.count) })
          : t('try.view.items', { count: formatCount(node.count) })

    // 键名仅在实际显示键的行（leaf / open / collapsed）分配预算；close 行不显示键
    let keyDisplay: TextDisplay | null = null
    let keyTitle: string | undefined
    if (row.kind !== 'close' && node.keyRaw !== undefined) {
      keyDisplay = takeDisplayText(node.keyRaw, textBudget, FIELD_DISPLAY_LIMITS.perFieldChars)
      if (node.duplicateKey) keyTitle = t('try.view.duplicateKey')
      else if (keyDisplay.truncated) {
        keyTitle = t('try.view.truncatedTitle', { count: formatCount(keyDisplay.fullLength) })
      } else if (node.key !== undefined) {
        // 普通键名也可被窄布局省略：title 同样受单字段与窗口累计 title 预算保护
        const keyDecodedDisplay = takeDisplayText(
          node.key,
          titleBudget,
          FIELD_DISPLAY_LIMITS.perFieldTitleChars
        )
        if (!keyDecodedDisplay.truncated) keyTitle = keyDecodedDisplay.text
        else {
          const suffix = t('try.view.titleTruncated', { count: formatCount(keyDecodedDisplay.fullLength) })
          keyTitle = keyDecodedDisplay.text ? `${keyDecodedDisplay.text}…${suffix}` : suffix
        }
      }
    }

    let valueDisplay: TextDisplay | null = null
    let valueTitle: string | undefined
    if (row.kind === 'leaf') {
      valueDisplay = takeDisplayText(node.raw ?? '', textBudget, FIELD_DISPLAY_LIMITS.perFieldChars)
      if (node.decoded !== undefined) {
        const decodedDisplay = takeDisplayText(
          node.decoded,
          titleBudget,
          FIELD_DISPLAY_LIMITS.perFieldTitleChars
        )
        if (!decodedDisplay.truncated) valueTitle = decodedDisplay.text
        else {
          const suffix = t('try.view.titleTruncated', { count: formatCount(decodedDisplay.fullLength) })
          valueTitle = decodedDisplay.text ? `${decodedDisplay.text}…${suffix}` : suffix
        }
      }
    }

    return {
      row,
      node,
      open: isObject ? '{' : '[',
      close: isObject ? '}' : ']',
      preview,
      comma: row.last ? '' : ',',
      valueClass: VALUE_CLASS[node.kind] ?? 'tok-punct',
      duplicate: node.duplicateKey === true,
      expanded: row.kind === 'open',
      toggleLabel: row.kind === 'open' ? t('try.view.collapseNode') : t('try.view.expandNode'),
      moreText: '',
      keyDisplay,
      keyTitle,
      keySelected: props.selectedField?.id === row.id && props.selectedField.target === 'key',
      valueDisplay,
      valueTitle,
      valueSelected: props.selectedField?.id === row.id && props.selectedField.target === 'value'
    }
  })
})

function indentStyle(row: TreeRow): Record<string, string> {
  return { paddingLeft: `${row.depth * 14 + 4}px` }
}

function onToggle(row: TreeRow): void {
  if (row.kind === 'open' || row.kind === 'collapsed') emit('toggle', row.id)
}

function selectField(id: number, target: FieldTarget): void {
  if (props.selectedField?.id === id && props.selectedField.target === target) {
    emit('selectField', null)
  } else {
    emit('selectField', { id, target })
  }
}
</script>

<template>
  <div class="jv">
    <div
      v-for="m in models"
      :key="`${m.row.kind}-${m.row.id}`"
      class="jv-row"
      :class="[
        `jv-${m.row.kind}`,
        { 'jv-limited': m.row.limited, 'jv-gap-above': m.row.gap === 'above', 'jv-gap-below': m.row.gap === 'below' }
      ]"
      :style="indentStyle(m.row)"
    >
      <template v-if="m.row.kind === 'leaf'">
        <span class="jv-toggle-placeholder" />
        <span v-if="m.keyDisplay" class="jv-key">
          <JsonFieldToken
            :display="m.keyDisplay"
            token-class="tok-key"
            :single-line="true"
            :title="m.keyTitle"
            :selected="m.keySelected"
            @select="selectField(m.row.id, 'key')"
          />
          <span v-if="m.duplicate" class="jv-dup" :title="t('try.view.duplicateKey')">{{ t('try.view.duplicateBadge') }}</span>
          <span class="tok tok-punct">: </span>
        </span>
        <JsonFieldToken
          v-if="m.valueDisplay"
          :display="m.valueDisplay"
          :token-class="m.valueClass"
          extra-class="jv-value"
          :title="m.valueTitle"
          :selected="m.valueSelected"
          @select="selectField(m.row.id, 'value')"
        />
        <span v-if="m.comma" class="tok tok-punct">{{ m.comma }}</span>
      </template>

      <template v-else-if="m.row.kind === 'open'">
        <button
          type="button"
          class="jv-toggle open"
          :aria-expanded="true"
          :aria-label="m.toggleLabel"
          @click="onToggle(m.row)"
        >
          <el-icon><ArrowRight /></el-icon>
        </button>
        <span v-if="m.keyDisplay" class="jv-key">
          <JsonFieldToken
            :display="m.keyDisplay"
            token-class="tok-key"
            :single-line="true"
            :title="m.keyTitle"
            :selected="m.keySelected"
            @select="selectField(m.row.id, 'key')"
          />
          <span v-if="m.duplicate" class="jv-dup" :title="t('try.view.duplicateKey')">{{ t('try.view.duplicateBadge') }}</span>
          <span class="tok tok-punct">: </span>
        </span>
        <span class="tok tok-punct jv-bracket" @click="onToggle(m.row)">{{ m.open }}</span>
      </template>

      <template v-else-if="m.row.kind === 'close'">
        <span class="jv-toggle-placeholder" />
        <span class="tok tok-punct">{{ m.close }}</span>
        <span v-if="m.comma" class="tok tok-punct">{{ m.comma }}</span>
      </template>

      <template v-else-if="m.row.kind === 'more'">
        <span class="jv-more">{{ m.moreText }}</span>
      </template>

      <template v-else>
        <button
          type="button"
          class="jv-toggle"
          :aria-expanded="false"
          :aria-label="m.toggleLabel"
          @click="onToggle(m.row)"
        >
          <el-icon><ArrowRight /></el-icon>
        </button>
        <span v-if="m.keyDisplay" class="jv-key">
          <JsonFieldToken
            :display="m.keyDisplay"
            token-class="tok-key"
            :single-line="true"
            :title="m.keyTitle"
            :selected="m.keySelected"
            @select="selectField(m.row.id, 'key')"
          />
          <span v-if="m.duplicate" class="jv-dup" :title="t('try.view.duplicateKey')">{{ t('try.view.duplicateBadge') }}</span>
          <span class="tok tok-punct">: </span>
        </span>
        <span class="tok tok-punct jv-preview" @click="onToggle(m.row)">
          <span class="tok tok-punct">{{ m.open }}</span>
          <span class="jv-ellipsis">…</span>
          <span class="jv-count">{{ m.preview }}</span>
          <span class="tok tok-punct">{{ m.close }}</span>
        </span>
        <span v-if="m.comma" class="tok tok-punct">{{ m.comma }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.jv {
  background: var(--yaodoc-bg);
  border-radius: 8px;
  padding: 10px 12px;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--yaodoc-text);
  overflow-x: auto;
  max-width: 100%;
}
.jv-row {
  display: flex;
  align-items: flex-start;
  min-height: 1.6em;
  white-space: pre-wrap;
  word-break: break-all;
}
.jv-row > span,
.jv-row > .jv-trunc {
  min-width: 0;
}
.jv-row > .tok-punct {
  flex: none;
}
.jv-toggle,
.jv-toggle-placeholder {
  flex: none;
  display: inline-flex;
  width: 16px;
  height: 1.6em;
  align-items: center;
  justify-content: center;
  color: var(--yaodoc-muted);
}
.jv-toggle {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  font: inherit;
  cursor: pointer;
  border-radius: 3px;
  transition: background 0.15s, color 0.15s;
}
.jv-toggle:hover {
  background: var(--yaodoc-primary-soft);
  color: var(--yaodoc-primary);
}
.jv-toggle:focus-visible {
  outline: 2px solid var(--yaodoc-primary);
  outline-offset: -2px;
}
.jv-toggle :deep(.el-icon) {
  font-size: 12px;
  transform: rotate(0deg);
  transition: transform 0.15s;
}
.jv-toggle.open :deep(.el-icon) {
  transform: rotate(90deg);
}
.jv-key {
  display: inline-flex;
  align-items: baseline;
  /* 键名不因长 Value 而收缩：普通 Key 完整单行；超过 55% 的极长 Key 由自身省略 / 预览降级 */
  flex: 0 0 auto;
  min-width: 0;
  max-width: 55%;
  white-space: nowrap;
  word-break: normal;
}
.jv-key > .tok-key,
.jv-key > .jv-trunc {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
}
.jv-key > .tok-key {
  display: inline-block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.jv-key > .jv-dup,
.jv-key > .tok-punct {
  flex: none;
}
.jv-value {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  white-space: pre-wrap;
  word-break: break-all;
  overflow-wrap: anywhere;
}
.jv-preview {
  flex: 0 1 auto;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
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
.jv-dup {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 8px;
  font-size: 10.5px;
  line-height: 15px;
  color: var(--yaodoc-muted);
  background: var(--yaodoc-panel);
  border: 1px solid var(--yaodoc-border);
  white-space: nowrap;
}
.jv-bracket,
.jv-preview {
  cursor: pointer;
}
.jv-bracket:hover,
.jv-preview:hover {
  background: var(--yaodoc-primary-soft2);
  border-radius: 3px;
}
.jv-ellipsis,
.jv-count {
  color: var(--yaodoc-muted);
  font-style: normal;
}
.jv-ellipsis {
  padding: 0 2px;
}
.jv-count {
  font-size: 12px;
  padding: 0 4px;
  white-space: nowrap;
}
.jv-more {
  color: var(--yaodoc-muted);
  font-size: 12px;
  white-space: pre-wrap;
  min-width: 0;
}
.jv-gap-above {
  margin-bottom: 4px;
  padding-bottom: 4px;
  border-bottom: 1px dashed var(--yaodoc-border);
}
.jv-gap-below {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px dashed var(--yaodoc-border);
}
</style>
