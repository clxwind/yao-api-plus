<script setup lang="ts">
// 简洁底部分页栏：只读同一 modelValue / count 状态，显示上一页、当前 / 总数、下一页。
// 由父组件处理实际页码变更与滚动定位，避免引入第二份分页状态。
import { computed } from 'vue'

const props = defineProps<{
  modelValue: number
  count: number
  prevLabel: string
  nextLabel: string
  infoLabel: string
}>()
const emit = defineEmits<{ (e: 'update:modelValue', value: number): void }>()

const safeCount = computed(() => Math.max(1, Math.floor(props.count)))
const current = computed(() => Math.max(0, Math.min(safeCount.value - 1, Math.floor(props.modelValue))))

function go(target: number): void {
  const next = Math.max(0, Math.min(safeCount.value - 1, target))
  if (next !== props.modelValue) emit('update:modelValue', next)
}
</script>

<template>
  <div class="compact-pager" role="group" :aria-label="infoLabel">
    <el-button size="small" text bg :disabled="current === 0" @click="go(current - 1)">{{ prevLabel }}</el-button>
    <span class="compact-pager-info" aria-live="polite">{{ infoLabel }}</span>
    <el-button size="small" text bg :disabled="current >= safeCount - 1" @click="go(current + 1)">{{ nextLabel }}</el-button>
  </div>
</template>

<style scoped>
.compact-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
  margin: 10px auto 0;
  padding: 5px 8px;
  border: 1px solid var(--yaodoc-border);
  border-radius: 8px;
  background: var(--yaodoc-panel);
  font-size: 12px;
  line-height: 1.5;
  color: var(--yaodoc-muted);
  min-width: 0;
  box-sizing: border-box;
}
.compact-pager :deep(.el-button + .el-button) {
  margin-left: 0;
}
.compact-pager-info {
  color: var(--yaodoc-text);
  font-weight: 600;
  white-space: nowrap;
}
@media (max-width: 560px) {
  /* 极窄窗口给右下角悬浮返回顶部按钮留出空间，避免底部紧凑分页被遮挡 */
  .compact-pager {
    transform: translateX(-22px);
  }
}
</style>
