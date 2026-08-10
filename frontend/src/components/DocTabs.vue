<script setup lang="ts">
import { ElMessageBox } from 'element-plus'
import { Close, HomeFilled } from '@element-plus/icons-vue'
import { useDocStore, HOME_TAB_ID } from '@/store/doc'
import MethodBadge from './MethodBadge.vue'

const store = useDocStore()

function handleTabClick(id: string): void {
  store.activateTab(id)
}

function handleClose(id: string, event: MouseEvent): void {
  event.stopPropagation()
  store.closeTab(id)
}

function handleContextMenu(id: string, event: MouseEvent): void {
  // 预留右键菜单：关闭其他 / 关闭全部
  // 这里先用 EP MessageBox 简单实现
  event.preventDefault()
  ElMessageBox.confirm('关闭其他标签，仅保留当前标签？', '标签操作', {
    confirmButtonText: '关闭其他',
    cancelButtonText: '关闭全部',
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
  <div class="doc-tabs">
    <div
      class="tab-item home-tab"
      :class="{ active: store.activeTabId === HOME_TAB_ID }"
      @click="handleTabClick(HOME_TAB_ID)"
    >
      <el-icon class="tab-badge">
        <HomeFilled />
      </el-icon>
      <span class="tab-title">主页</span>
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
  border-bottom: 1px solid var(--yao-api-border);
  background: var(--yao-api-panel);
  overflow-x: auto;
  flex: none;
  width: 100%;
}
.doc-tabs::-webkit-scrollbar {
  height: 4px;
}
.doc-tabs::-webkit-scrollbar-thumb {
  background: var(--yao-api-border);
  border-radius: 2px;
}
.tab-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 180px;
  padding: 8px 12px 8px 10px;
  border: 1px solid var(--yao-api-border);
  border-bottom: none;
  border-radius: 8px 8px 0 0;
  background: var(--yao-api-bg);
  color: var(--yao-api-subtext);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
  white-space: nowrap;
}
.tab-item:hover {
  background: var(--yao-api-primary-soft2);
}
.tab-item.active {
  background: var(--yao-api-bg);
  color: var(--yao-api-text);
  border-color: var(--yao-api-border);
  border-bottom: 1px solid var(--yao-api-bg);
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
  color: var(--yao-api-muted);
  border-radius: 4px;
  padding: 2px;
  transition: background 0.15s, color 0.15s;
}
.tab-close:hover {
  background: var(--yao-api-primary-soft);
  color: var(--yao-api-primary);
}
.home-tab .tab-badge {
  transform: none;
}
</style>
