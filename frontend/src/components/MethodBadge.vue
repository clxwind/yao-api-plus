<script setup lang="ts">
import type { HttpMethod } from '@/types/openapi'

defineProps<{ method: HttpMethod }>()

// 对齐 Element Plus 语义色：GET 绿 / POST 蓝 / PUT 橙 / DELETE 红 / PATCH 紫
const COLOR_MAP: Record<string, string> = {
  get: '#67c23a',
  post: '#409eff',
  put: '#e6a23c',
  patch: '#9254de',
  delete: '#f56c6c',
  options: '#909399',
  head: '#13c2c2',
  trace: '#eb2f96'
}
</script>

<template>
  <span class="method-badge" :style="{ backgroundColor: COLOR_MAP[method] || '#909399' }">
    {{ method.toUpperCase() }}
  </span>
</template>

<style scoped>
.method-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 54px;
  height: 22px;
  padding: 0 8px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  color: #fff;
  border-radius: var(--yao-api-radius-sm);
  letter-spacing: 0.5px;
}
</style>
