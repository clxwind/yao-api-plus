<script setup lang="ts">
// 主内容区悬浮返回顶部按钮：
// - 只监听当前共享的 .doc-content 滚动容器（由 DocLayout 传入），避免为隐藏 Tab 注册多个监听；
// - 按钮位于 .doc-main 内绝对定位，不随内容滚动；不操作 window.scrollTo；
// - 点击平滑滚动当前容器到顶部，prefers-reduced-motion 时使用即时滚动。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowUp } from '@element-plus/icons-vue'
import { useI18n } from '@/i18n'

const props = withDefaults(
  defineProps<{
    target: HTMLElement | null
    threshold?: number
  }>(),
  { threshold: 400 }
)
const { t } = useI18n()
const visible = ref(false)
let el: HTMLElement | null = null
const label = computed(() => t('layout.backToTop'))

function update(): void {
  visible.value = !!el && el.scrollTop >= props.threshold
}
function attach(next: HTMLElement | null): void {
  if (el === next) {
    update()
    return
  }
  el?.removeEventListener('scroll', update)
  el = next
  el?.addEventListener('scroll', update, { passive: true })
  update()
}
function scrollToTop(): void {
  if (!el) return
  const reduce =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  } else {
    el.scrollTop = 0
  }
}

watch(() => props.target, (next) => attach(next ?? null), { immediate: true })
watch(() => props.threshold, update)
onMounted(() => attach(props.target ?? null))
onBeforeUnmount(() => {
  el?.removeEventListener('scroll', update)
  el = null
})
</script>

<template>
  <!-- Tooltip 不拦截 Enter / Space，按键交还原生 button（避免默认 triggerKeys 抢先切换弹层而阻止激活） -->
  <el-tooltip
    v-if="visible"
    :content="label"
    placement="left"
    :show-after="250"
    :trigger="['hover', 'focus']"
    :trigger-keys="[]"
  >
    <button type="button" class="backtop-btn" :aria-label="label" @click="scrollToTop">
      <el-icon><ArrowUp /></el-icon>
    </button>
  </el-tooltip>
</template>

<style scoped>
.backtop-btn {
  position: absolute;
  right: 24px;
  bottom: 24px;
  z-index: 30;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid var(--yaodoc-border);
  border-radius: 50%;
  background: var(--yaodoc-panel);
  color: var(--yaodoc-primary);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.16);
  cursor: pointer;
  transition: background 0.15s, color 0.15s, box-shadow 0.15s;
}
.backtop-btn:hover {
  background: var(--yaodoc-primary-soft);
  color: var(--yaodoc-primary);
  box-shadow: 0 3px 14px rgba(0, 0, 0, 0.2);
}
.backtop-btn:focus-visible {
  outline: 2px solid var(--yaodoc-primary);
  outline-offset: 2px;
}
.backtop-btn :deep(.el-icon) {
  font-size: 18px;
}
@media (max-width: 600px) {
  .backtop-btn {
    right: 12px;
    bottom: 12px;
    width: 36px;
    height: 36px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .backtop-btn {
    transition: none;
  }
}
</style>
