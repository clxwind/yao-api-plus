<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { Close, HomeFilled } from '@element-plus/icons-vue'
import { useDocStore, HOME_TAB_ID } from '@/store/doc'
import { useI18n } from '@/i18n'
import MethodBadge from './MethodBadge.vue'

const store = useDocStore()
const { t } = useI18n()
const tabBarRef = ref<HTMLElement | null>(null)

// 将当前选中标签滚动至可视区域内（仅在未完整可见时才滚动，避免无意义跳动）
function scrollActiveTabIntoView(): void {
  const bar = tabBarRef.value
  if (!bar) return
  const active = bar.querySelector<HTMLElement>('.tab-item.active')
  if (!active) return
  const barLeft = bar.scrollLeft
  const barRight = barLeft + bar.clientWidth
  const elLeft = active.offsetLeft
  const elRight = elLeft + active.offsetWidth
  if (elLeft >= barLeft && elRight <= barRight) return
  // 标签在右侧不可见：对齐到右边缘；在左侧不可见（或两侧都超出）：对齐到左边缘
  const target = elRight > barRight ? elRight - bar.clientWidth : elLeft
  bar.scrollTo({ left: Math.max(target, 0), behavior: 'smooth' })
}

// 选中标签变化或标签列表变化（新开/关闭）后，确保选中标签可见
watch(
  () => [store.activeTabId, store.openTabs.length] as const,
  () => {
    void nextTick(scrollActiveTabIntoView)
  }
)

// 鼠标悬停标签栏时，把普通纵向滚轮转换为横向滚动；
// 触控板的原生横向滚动（deltaX != 0）直接放行，避免重复滚动。
function onWheel(event: WheelEvent): void {
  const bar = tabBarRef.value
  if (!bar || bar.scrollWidth <= bar.clientWidth) return
  if (event.deltaX !== 0) return
  if (event.deltaY === 0) return
  event.preventDefault()
  bar.scrollLeft += event.deltaY
}

function handleTabClick(id: string): void {
  store.activateTab(id)
}

function handleClose(id: string, event: MouseEvent): void {
  event.stopPropagation()
  store.closeTab(id)
}

function handleContextMenu(id: string, event: MouseEvent): void {
  // 预留右键菜单：关闭其他 / 关闭全部
  // 这里先用 EP MessageBox 简单实现；按钮文案按当前语言提供
  event.preventDefault()
  ElMessageBox.confirm(t('common.closeOthersConfirm'), t('common.tabOps'), {
    confirmButtonText: t('common.closeOthers'),
    cancelButtonText: t('common.closeAll'),
    distinguishCancelAndClose: true,
    type: 'warning'
  })
    .then(() => store.closeOtherTabs(id))
    .catch((action: string) => {
      if (action === 'cancel') store.closeAllTabs()
    })
}
</script>

<template>
  <div ref="tabBarRef" class="doc-tabs" @wheel="onWheel">
    <div
      class="tab-item home-tab"
      :class="{ active: store.activeTabId === HOME_TAB_ID }"
      @click="handleTabClick(HOME_TAB_ID)"
    >
      <el-icon class="tab-badge">
        <HomeFilled />
      </el-icon>
      <span class="tab-title">{{ t('common.home') }}</span>
    </div>
    <div
      v-for="tab in store.openTabs"
      :key="tab.id"
      class="tab-item"
      :class="{ active: store.activeTabId === tab.id }"
      @click="handleTabClick(tab.id)"
      @contextmenu.prevent="handleContextMenu(tab.id, $event)"
    >
      <MethodBadge :method="tab.method" class="tab-badge" />
      <span class="tab-title" :title="`${tab.summary || tab.path} (${tab.method.toUpperCase()} ${tab.path})`">
        {{ tab.summary || tab.path }}
      </span>
      <el-icon class="tab-close" @click="handleClose(tab.id, $event)">
        <Close />
      </el-icon>
    </div>
  </div>
</template>

<style scoped>
.doc-tabs {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  padding: 8px 8px 0;
  border-bottom: 1px solid var(--yaodoc-border);
  background: var(--yaodoc-panel);
  overflow-x: auto;
  overflow-y: hidden;
  flex: none;
  width: 100%;
  scrollbar-width: thin;
}
.doc-tabs::-webkit-scrollbar {
  height: 4px;
}
.doc-tabs::-webkit-scrollbar-thumb {
  background: var(--yaodoc-border);
  border-radius: 2px;
}
.tab-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 180px;
  padding: 8px 12px 8px 10px;
  border: 1px solid var(--yaodoc-border);
  border-bottom: none;
  border-radius: 8px 8px 0 0;
  background: var(--yaodoc-bg);
  color: var(--yaodoc-subtext);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
  white-space: nowrap;
}
.tab-item:hover {
  background: var(--yaodoc-primary-soft2);
}
.tab-item.active {
  background: var(--yaodoc-bg);
  color: var(--yaodoc-text);
  border-color: var(--yaodoc-border);
  border-bottom: 1px solid var(--yaodoc-bg);
  margin-bottom: -1px;
  font-weight: 600;
}
.tab-badge {
  flex: none;
  transform: scale(0.9);
}
.tab-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab-close {
  flex: none;
  margin-left: 2px;
  font-size: 14px;
  color: var(--yaodoc-muted);
  border-radius: 4px;
  padding: 2px;
  transition: background 0.15s, color 0.15s;
}
.tab-close:hover {
  background: var(--yaodoc-primary-soft);
  color: var(--yaodoc-primary);
}
.home-tab .tab-badge {
  transform: none;
}
</style>
