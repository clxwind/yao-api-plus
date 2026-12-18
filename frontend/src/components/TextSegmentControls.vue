<script setup lang="ts">
// 受控文本分段导航（长字段查看与 Raw 大文本分段共用）：
// - 只处理页码 / 范围展示与跳转，不持有完整文本副本；
// - 每段文本由调用方按 boundaries 切片渲染并执行 TEXT_SEGMENT_CHARS 硬限制。
import { computed, ref, watch } from 'vue'
import { useI18n } from '@/i18n'

const props = defineProps<{
  modelValue: number
  count: number
  /** 当前分段在完整文本中的起止下标（UTF-16 码元，end 为排他） */
  start: number
  end: number
  total: number
}>()
const emit = defineEmits<{ (e: 'update:modelValue', value: number): void }>()
const { t, locale } = useI18n()

function formatCount(n: number): string {
  return n.toLocaleString(locale.value === 'en-US' ? 'en-US' : 'zh-CN')
}

const safeCount = computed(() => Math.max(1, Math.floor(props.count)))
const current = computed(() => Math.max(0, Math.min(safeCount.value - 1, Math.floor(props.modelValue))))
const jumpInput = ref<string | number>(String(current.value + 1))
watch(
  () => current.value,
  (value) => {
    jumpInput.value = String(value + 1)
  }
)
watch(safeCount, (count) => {
  if (props.modelValue > count - 1) emit('update:modelValue', count - 1)
})

function go(target: number): void {
  const next = Math.max(0, Math.min(safeCount.value - 1, target))
  if (next !== props.modelValue) emit('update:modelValue', next)
  jumpInput.value = String(next + 1)
}
function jump(): void {
  const parsed = Number.parseInt(String(jumpInput.value).trim(), 10)
  if (!Number.isFinite(parsed)) {
    jumpInput.value = String(current.value + 1)
    return
  }
  go(parsed - 1)
}
</script>

<template>
  <div class="txt-pager">
    <div class="txt-pager-row">
      <el-button size="small" text bg :disabled="current === 0" @click="go(0)">{{ t('try.view.segmentFirst') }}</el-button>
      <el-button size="small" text bg :disabled="current === 0" @click="go(current - 1)">{{ t('try.view.segmentPrev') }}</el-button>
      <span class="txt-pager-range">
        {{ t('try.view.segmentRange', { start: formatCount(start + 1), end: formatCount(end), total: formatCount(total) }) }}
      </span>
      <el-button size="small" text bg :disabled="current >= safeCount - 1" @click="go(current + 1)">{{ t('try.view.segmentNext') }}</el-button>
      <el-button size="small" text bg :disabled="current >= safeCount - 1" @click="go(safeCount - 1)">{{ t('try.view.segmentLast') }}</el-button>
      <span class="txt-pager-count">{{ t('try.view.segmentOf', { segment: formatCount(current + 1), count: formatCount(safeCount) }) }}</span>
      <span class="txt-pager-jump">
        <input
          v-model="jumpInput"
          class="txt-pager-input"
          type="number"
          min="1"
          :max="safeCount"
          inputmode="numeric"
          :aria-label="t('try.view.segmentJumpLabel')"
          :title="t('try.view.segmentJumpLabel')"
          @keydown.enter.prevent="jump"
        />
        <el-button size="small" text bg @click="jump">{{ t('try.view.jump') }}</el-button>
      </span>
    </div>
  </div>
</template>

<style scoped>
.txt-pager {
  margin-bottom: 8px;
  padding: 8px 10px;
  border: 1px solid var(--yaodoc-border);
  border-radius: 8px;
  background: var(--yaodoc-panel);
  font-size: 12px;
  line-height: 1.5;
  color: var(--yaodoc-subtext);
  min-width: 0;
}
.txt-pager-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}
.txt-pager-row :deep(.el-button + .el-button) {
  margin-left: 0;
}
.txt-pager-range {
  color: var(--yaodoc-text);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.txt-pager-count {
  color: var(--yaodoc-muted);
}
.txt-pager-jump {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.txt-pager-input {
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
.txt-pager-input:focus-visible {
  outline: 2px solid var(--yaodoc-primary);
  outline-offset: -1px;
}
</style>
