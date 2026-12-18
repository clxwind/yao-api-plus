<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { Close, HomeFilled } from '@element-plus/icons-vue'
import { useDocStore, HOME_TAB_ID } from '@/store/doc'
import { useI18n } from '@/i18n'
import { tabDomId, tabPanelDomId } from '@/utils/tab-a11y'
import type { Endpoint } from '@/types/openapi'
import MethodBadge from './MethodBadge.vue'

const store = useDocStore()
const { t } = useI18n()
const tabBarRef = ref<HTMLElement | null>(null)

function tabIds(): string[] {
  return [HOME_TAB_ID, ...store.openTabs.map((tab) => tab.id)]
}

/**
 * Exactly one tab is in the Tab sequence. Normally that is the selected tab;
 * if a special (non-bar) page is active, Home is the fallback entry point.
 */
const tabStopId = computed(() => {
  if (store.activeTabId === HOME_TAB_ID || store.openTabs.some((tab) => tab.id === store.activeTabId)) {
    return store.activeTabId
  }
  return HOME_TAB_ID
})

function tabTitle(tab: Endpoint): string {
  return `${tab.summary || tab.path} (${tab.method.toUpperCase()} ${tab.path})`
}

function tabButton(id: string): HTMLButtonElement | null {
  const buttons = tabBarRef.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []
  for (const button of buttons) {
    if (button.dataset.tabId === id) return button
  }
  return null
}

/** Scroll a specific tab (not just the active one) into the visible bar area. */
function scrollTabIntoView(id: string, behavior: ScrollBehavior = 'smooth'): void {
  const bar = tabBarRef.value
  if (!bar) return
  const button = tabButton(id)
  const wrapper = button?.closest<HTMLElement>('.tab-item')
  if (!wrapper) return
  const barLeft = bar.scrollLeft
  const barRight = barLeft + bar.clientWidth
  const elLeft = wrapper.offsetLeft
  const elRight = elLeft + wrapper.offsetWidth
  if (elLeft >= barLeft && elRight <= barRight) return
  const target = Math.max(elRight > barRight ? elRight - bar.clientWidth : elLeft, 0)
  if (typeof bar.scrollTo === 'function') bar.scrollTo({ left: target, behavior })
  else bar.scrollLeft = target
}

function scrollActiveTabIntoView(): void {
  scrollTabIntoView(store.activeTabId, 'smooth')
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

function focusTab(id: string): void {
  void nextTick(() => {
    const button = tabButton(id)
    if (!button) return
    button.focus({ preventScroll: true })
    scrollTabIntoView(id, 'auto')
  })
}

function handleTabClick(id: string): void {
  store.activateTab(id)
}

function handleClose(event: Event, id: string): void {
  event.stopPropagation()
  if (id === HOME_TAB_ID) return
  if ('preventDefault' in event) event.preventDefault()
  store.closeTab(id)
  // Closing an active/focused endpoint may choose the next, previous or Home
  // tab in the store; keep keyboard focus on that visible replacement.
  focusTab(store.activeTabId)
}

/**
 * Roving tabindex with automatic activation: arrows/Home/End move focus and
 * select the target; Enter/Space activate the focused tab; Delete closes it.
 */
function onTabKeydown(event: KeyboardEvent, id: string): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    store.activateTab(id)
    return
  }
  if (event.key === 'Delete') {
    if (id === HOME_TAB_ID) return
    event.preventDefault()
    store.closeTab(id)
    focusTab(store.activeTabId)
    return
  }
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
  const ids = tabIds()
  const index = ids.indexOf(id)
  if (index < 0) return
  event.preventDefault()
  let targetIndex = index
  if (event.key === 'ArrowRight') targetIndex = (index + 1) % ids.length
  else if (event.key === 'ArrowLeft') targetIndex = (index - 1 + ids.length) % ids.length
  else if (event.key === 'Home') targetIndex = 0
  else if (event.key === 'End') targetIndex = ids.length - 1
  const target = ids[targetIndex]
  if (!target) return
  store.activateTab(target)
  focusTab(target)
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
  <div ref="tabBarRef" class="doc-tabs" role="tablist" :aria-label="t('common.tabsLabel')" @wheel="onWheel">
    <div
      class="tab-item home-tab"
      :class="{ active: store.activeTabId === HOME_TAB_ID }"
      role="presentation"
    >
      <button
        type="button"
        class="tab-trigger"
        role="tab"
        :id="tabDomId(HOME_TAB_ID)"
        :aria-selected="store.activeTabId === HOME_TAB_ID"
        :aria-controls="tabPanelDomId(HOME_TAB_ID)"
        :tabindex="tabStopId === HOME_TAB_ID ? 0 : -1"
        :data-tab-id="HOME_TAB_ID"
        @click="handleTabClick(HOME_TAB_ID)"
        @keydown="onTabKeydown($event, HOME_TAB_ID)"
      >
        <el-icon class="tab-badge">
          <HomeFilled />
        </el-icon>
        <span class="tab-title">{{ t('common.home') }}</span>
      </button>
    </div>
    <div
      v-for="tab in store.openTabs"
      :key="tab.id"
      class="tab-item"
      :class="{ active: store.activeTabId === tab.id }"
      role="presentation"
      @contextmenu.prevent="handleContextMenu(tab.id, $event)"
    >
      <button
        type="button"
        class="tab-trigger"
        role="tab"
        :id="tabDomId(tab.id)"
        :aria-selected="store.activeTabId === tab.id"
        :aria-controls="tabPanelDomId(tab.id)"
        :tabindex="tabStopId === tab.id ? 0 : -1"
        :data-tab-id="tab.id"
        @click="handleTabClick(tab.id)"
        @keydown="onTabKeydown($event, tab.id)"
      >
        <MethodBadge :method="tab.method" class="tab-badge" />
        <span class="tab-title" :title="tabTitle(tab)">{{ tab.summary || tab.path }}</span>
      </button>
      <button
        type="button"
        class="tab-close"
        :aria-label="t('common.closeTab', { name: tabTitle(tab) })"
        :title="t('common.closeTab', { name: tabTitle(tab) })"
        @click="handleClose($event, tab.id)"
        @keydown.delete.prevent.stop="handleClose($event, tab.id)"
      >
        <el-icon><Close /></el-icon>
      </button>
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
  align-items: stretch;
  flex: none;
  max-width: 180px;
  padding: 0;
  border: 1px solid var(--yaodoc-border);
  border-bottom: none;
  border-radius: 8px 8px 0 0;
  background: var(--yaodoc-bg);
  color: var(--yaodoc-subtext);
  font-size: 13px;
  user-select: none;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
  white-space: nowrap;
}
.tab-trigger {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 8px 2px 8px 10px;
  border: 0;
  border-radius: 8px 0 0 0;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: inherit;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}
.home-tab .tab-trigger {
  flex: none;
  padding-right: 12px;
  border-radius: 8px 8px 0 0;
}
.tab-item:hover {
  background: var(--yaodoc-primary-soft2);
  color: var(--yaodoc-text);
  border-color: var(--yaodoc-primary-soft);
}
.tab-item.active {
  background: var(--yaodoc-tab-active-bg);
  color: var(--yaodoc-tab-active-fg);
  border-color: var(--yaodoc-tab-active-border);
  /* No margin/border-width change between states: every tab keeps identical box metrics. */
  /* 1px border + 1px inset on top/left/right = 2px visual edge without layout shift. */
  box-shadow:
    inset 0 1px 0 var(--yaodoc-tab-active-border),
    inset 1px 0 0 var(--yaodoc-tab-active-border),
    inset -1px 0 0 var(--yaodoc-tab-active-border);
}
.tab-item.active:hover {
  background: var(--yaodoc-tab-active-bg);
  border-color: var(--yaodoc-tab-active-border);
}
.tab-item.active .tab-title {
  color: var(--yaodoc-tab-active-fg);
}
.tab-item.active .tab-close {
  color: var(--yaodoc-tab-active-fg);
}
.tab-trigger:focus-visible {
  outline: 2px solid var(--yaodoc-tab-active-border);
  outline-offset: -2px;
}
:root.dark .tab-item.active,
:root.dark .tab-item.active:hover {
  background: var(--yaodoc-tab-active-bg);
  border-color: var(--yaodoc-tab-active-border);
  box-shadow:
    inset 0 1px 0 var(--yaodoc-tab-active-border),
    inset 1px 0 0 var(--yaodoc-tab-active-border),
    inset -1px 0 0 var(--yaodoc-tab-active-border);
}
:root.dark .tab-item.active .tab-title,
:root.dark .tab-item.active .tab-close {
  color: var(--yaodoc-tab-active-fg);
}
.tab-badge {
  flex: none;
  transform: scale(0.9);
}
.tab-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab-close {
  appearance: none;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  width: 22px;
  height: 22px;
  margin: 0 5px 0 0;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--yaodoc-muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.tab-close:hover {
  background: var(--yaodoc-primary-soft);
  color: var(--yaodoc-primary);
}
.tab-close:focus-visible {
  outline: 2px solid var(--yaodoc-tab-active-border);
  outline-offset: 1px;
}
.home-tab .tab-badge {
  transform: none;
}
</style>
