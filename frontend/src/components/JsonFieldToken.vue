<script setup lang="ts">
// 单个 JSON 键 / 值的显示：普通字段按原有 token 样式输出；超出单字段或窗口字符预算时，
// 只输出受控前缀与明确的预览标记，并成为可选择字段（由父组件提供完整字段复制操作）。
import { computed } from 'vue'
import { useI18n } from '@/i18n'
import type { TextDisplay } from '@/utils/json-display'

const props = defineProps<{
  display: TextDisplay
  /** 词法颜色类：tok-key / tok-str / tok-num / ... */
  tokenClass: string
  /** 额外布局类：jv-value 或省略（键名） */
  extraClass?: string
  /** 已经过长度保护的 title 文本（普通字段保持既有行为） */
  title?: string
  selected?: boolean
  /** 键名场景：单行不换行（可省略），避免把值挤到下一行后破坏 Key 可读性 */
  singleLine?: boolean
}>()
const emit = defineEmits<{ (e: 'select'): void }>()
const { t, locale } = useI18n()

const shownCount = computed(() => {
  const value = props.display.text.length
  return value.toLocaleString(locale.value === 'en-US' ? 'en-US' : 'zh-CN')
})
const fullCount = computed(() => {
  const value = props.display.fullLength
  return value.toLocaleString(locale.value === 'en-US' ? 'en-US' : 'zh-CN')
})
</script>

<template>
  <span
    v-if="!display.truncated"
    class="tok"
    :class="[tokenClass, extraClass, { 'jv-key-single': singleLine }]"
    :title="title"
  >{{ display.text }}</span>
  <button
    v-else
    type="button"
    class="tok jv-trunc"
    :class="[tokenClass, extraClass, { 'is-selected': selected, 'jv-key-single': singleLine }]"
    :title="title"
    :aria-pressed="selected ? 'true' : 'false'"
    @click="emit('select')"
  >
    <span v-if="display.text" class="jv-trunc-text">{{ display.text }}</span>
    <span class="jv-ellipsis">…</span>
    <span class="jv-trunc-badge">{{ t('try.view.previewBadge', { shown: shownCount, count: fullCount }) }}</span>
  </button>
</template>

<style scoped>
.jv-trunc {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  margin: 0;
  font: inherit;
  line-height: inherit;
  text-align: left;
  cursor: pointer;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  min-width: 0;
  max-width: 100%;
  white-space: pre-wrap;
  word-break: break-all;
  color: inherit;
  border-radius: 3px;
}
.jv-trunc:hover {
  background: var(--yaodoc-primary-soft2);
}
.jv-trunc:focus-visible {
  outline: 2px solid var(--yaodoc-primary);
  outline-offset: 1px;
}
.jv-trunc.is-selected {
  background: var(--yaodoc-primary-soft);
}
.jv-trunc.jv-key-single {
  flex-wrap: nowrap;
  white-space: nowrap;
  overflow: hidden;
  max-width: 100%;
}
.jv-trunc.jv-key-single .jv-trunc-text {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jv-trunc.jv-key-single .jv-trunc-badge {
  flex: none;
}
.jv-trunc-text {
  white-space: pre-wrap;
  word-break: break-all;
}
.jv-ellipsis {
  color: var(--yaodoc-muted);
  padding: 0 2px;
}
.jv-trunc-badge {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 8px;
  font-size: 10.5px;
  line-height: 15px;
  color: var(--yaodoc-muted);
  background: var(--yaodoc-panel);
  border: 1px solid var(--yaodoc-border);
  white-space: nowrap;
  font-family: inherit;
}
</style>
