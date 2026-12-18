<script setup lang="ts">
import { computed } from 'vue'
import { CopyDocument } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { formatMessage, useI18n, type MessageDescriptor } from '@/i18n'
import { tokenizeJson, type JsonToken } from '@/utils/json-tokens'

/**
 * 可复制的示例展示（JSON 轻量语法高亮，零依赖）。
 *
 * - 高亮通过共享词法切分器（utils/json-tokens.ts）切分后以文本节点渲染（不使用 v-html / innerHTML），
 *   不存在 HTML 注入风险；
 * - 非 JSON 内容按纯文本展示；
 * - source：declared（OpenAPI 显式 example/examples）| generated（由 schema 自动生成，未校验）| none（无法生成）
 *   前两者为中性展示；仅 none（生成失败/无法解析）使用提示样式；
 * - 复制的是原始文本，而非带格式的 HTML。
 * - 无法生成的原因以消息描述符传入，按当前语言渲染。
 */
const props = defineProps<{
  title?: string
  /** 文本；空字符串表示无示例 */
  text: string
  source: 'declared' | 'generated' | 'none'
  /** 无法生成的原因（source=none 时展示，语言无关的描述符） */
  reason?: MessageDescriptor | null
}>()

// 只切分一次；null 表示非 JSON（按纯文本展示）
const tokens = computed<JsonToken[] | null>(() => tokenizeJson(props.text))
const isJson = computed(() => tokens.value !== null)

const { t } = useI18n()
const sourceLabel = computed(() =>
  props.source === 'declared' ? t('example.source.declared') : props.source === 'generated' ? t('example.source.generated') : ''
)
const emptyText = computed(() => {
  if (!props.reason) return t('example.empty')
  return t('example.emptyWithReason', { reason: formatMessage(props.reason) })
})

async function copy(): Promise<void> {
  if (!props.text) return
  try {
    await navigator.clipboard.writeText(props.text)
    ElMessage.success(t('common.copied'))
  } catch {
    ElMessage.error(t('common.copyFailed'))
  }
}
</script>

<template>
  <div class="sx">
    <div class="sx-head">
      <span class="sx-title">{{ title ?? t('example.defaultTitle') }}</span>
      <span v-if="sourceLabel" class="sx-source" :class="source">{{ sourceLabel }}</span>
      <el-button v-if="text" size="small" text :icon="CopyDocument" class="sx-copy" @click="copy">{{ t('common.copy') }}</el-button>
    </div>
    <pre v-if="text" class="sx-body"><template v-if="isJson"><span v-for="(tok, i) in tokens" :key="i" class="tok" :class="`tok-${tok.type}`">{{ tok.value }}</span></template><template v-else>{{ text }}</template></pre>
    <div v-else class="sx-empty" :class="{ warn: source === 'none' }">{{ emptyText }}</div>
  </div>
</template>

<style scoped>
.sx {
  border: 1px solid var(--yaodoc-border);
  border-radius: var(--yaodoc-radius);
  overflow: hidden;
  margin-top: 12px;
}
.sx-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 12px;
  background: var(--yaodoc-bg);
  border-bottom: 1px solid var(--yaodoc-border);
}
.sx-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--yaodoc-subtext);
  font-family: 'SFMono-Regular', Consolas, monospace;
}
/* 来源标记为中性展示：正常示例不使用警告色 */
.sx-source {
  font-size: 11.5px;
  padding: 0 8px;
  line-height: 18px;
  border-radius: 10px;
  border: 1px solid var(--yaodoc-border);
  color: var(--yaodoc-muted);
  background: var(--yaodoc-panel);
}
.sx-copy {
  margin-left: auto;
}
.sx-body {
  margin: 0;
  padding: 12px 14px;
  max-height: 360px;
  overflow: auto;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--yaodoc-text);
  background: var(--yaodoc-panel);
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
.sx-empty {
  padding: 10px 14px;
  color: var(--yaodoc-muted);
  font-size: 12.5px;
}
.sx-empty.warn {
  color: #d4860b;
  background: #fff4e6;
}
</style>
