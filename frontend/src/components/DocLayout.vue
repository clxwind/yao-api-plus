<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Search, Menu, Brush, Download, Lock } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'
import { useUiStore, THEMES } from '@/store/ui'
import GroupTree from './GroupTree.vue'
import EndpointDetail from './EndpointDetail.vue'
import DocTabs from './DocTabs.vue'
import HomeView from './HomeView.vue'
import GlobalParamsView from './GlobalParamsView.vue'
import CustomDocView from './CustomDocView.vue'
import LoginView from './LoginView.vue'
import {
  buildFullMarkdown,
  buildEndpointMarkdown,
  markdownToHtml,
  downloadText,
  openPrintWindow,
  safeFileName
} from '@/utils/export-md'
import { buildFullDocx, buildEndpointDocx } from '@/utils/export-docx'

const doc = useDocStore()
const ui = useUiStore()

// 右侧内容区独立滚动容器：切换标签页时记录/恢复各自滚动位置，避免切到新接口停留在旧滚动位置
const contentRef = ref<HTMLElement | null>(null)
const tabScrollPositions = new Map<string, number>()

watch(
  () => doc.activeTabId,
  (newId, oldId) => {
    if (oldId && contentRef.value) {
      tabScrollPositions.set(oldId, contentRef.value.scrollTop)
    }
    void nextTick(() => {
      if (contentRef.value) {
        contentRef.value.scrollTop = tabScrollPositions.get(newId) ?? 0
      }
    })
  }
)

watch(
  () => doc.openTabs.map((t) => t.id),
  (ids) => {
    const valid = new Set(ids)
    for (const key of Array.from(tabScrollPositions.keys())) {
      if (!key.startsWith('__') && !valid.has(key)) {
        tabScrollPositions.delete(key)
      }
    }
  }
)

const asideWidth = computed(() => (ui.sidebarCollapsed ? '0px' : '280px'))

const currentThemeLabel = computed(
  () => THEMES.find((t) => t.key === ui.theme)?.label ?? '默认蓝'
)

function onLock(): void {
  doc.logout()
}

function onExport(cmd: string): void {
  const spec = doc.spec
  const date = new Date().toISOString().slice(0, 10)
  const base = safeFileName(doc.title || 'api')

  if (cmd === 'all-md') {
    const content = buildFullMarkdown(doc.groups, spec, doc.config)
    downloadText(`${base}-${date}.md`, content, 'text/markdown;charset=utf-8')
  } else if (cmd === 'all-html') {
    const md = buildFullMarkdown(doc.groups, spec, doc.config)
    downloadText(`${base}-${date}.html`, markdownToHtml(md, doc.title), 'text/html;charset=utf-8')
  } else if ((cmd === 'ep-md' || cmd === 'ep-html') && doc.activeEndpoint) {
    const epName = doc.activeEndpoint.id.replace(/[^\w-]+/g, '_')
    const md = buildEndpointMarkdown(doc.activeEndpoint, spec)
    if (cmd === 'ep-md') {
      downloadText(`${base}-${epName}.md`, md, 'text/markdown;charset=utf-8')
    } else {
      downloadText(`${base}-${epName}.html`, markdownToHtml(md, doc.title), 'text/html;charset=utf-8')
    }
  } else if (cmd === 'all-docx') {
    void buildFullDocx(doc.groups, spec, doc.config)
  } else if (cmd === 'ep-docx' && doc.activeEndpoint) {
    void buildEndpointDocx(doc.activeEndpoint, spec, doc.config)
  } else if (cmd === 'all-pdf') {
    const md = buildFullMarkdown(doc.groups, spec, doc.config)
    openPrintWindow(md, doc.title || 'api')
  } else if (cmd === 'ep-pdf' && doc.activeEndpoint) {
    const md = buildEndpointMarkdown(doc.activeEndpoint, spec)
    openPrintWindow(md, doc.title || 'api')
  }
}
</script>

<template>
  <LoginView v-if="doc.docLocked" />

  <el-container v-else class="doc-root">
    <el-header class="doc-header" height="56px">
      <div class="doc-brand">
        <el-button
          class="collapse-btn"
          text
          :icon="Menu"
          :title="ui.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'"
          @click="ui.toggleSidebar"
        />
        <span class="doc-logo">yao-api-plus</span>
        <span class="doc-title">{{ doc.title }}</span>
      </div>

      <div class="doc-actions">
        <el-button
          v-if="doc.authRequired"
          text
          :icon="Lock"
          title="退出登录"
          @click="onLock"
        />

        <el-dropdown trigger="click" @command="ui.setTheme">
          <el-button text :icon="Brush">{{ currentThemeLabel }} · 皮肤</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="t in THEMES"
                :key="t.key"
                :command="t.key"
                :class="{ 'theme-active': ui.theme === t.key }"
              >
                <span class="theme-dot" :style="{ background: t.color }" />
                {{ t.label }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>

        <el-input
          v-model="doc.search"
          class="doc-search"
          placeholder="搜索接口（路径 / 名称 / 方法）"
          clearable
          :prefix-icon="Search"
        />

        <el-dropdown trigger="click" @command="onExport">
          <el-button text :icon="Download">导出</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="all-md">导出全部文档 (Markdown)</el-dropdown-item>
              <el-dropdown-item command="all-html">导出全部文档 (HTML)</el-dropdown-item>
              <el-dropdown-item command="all-docx">导出全部文档 (Word)</el-dropdown-item>
              <el-dropdown-item command="all-pdf">导出全部文档 (PDF)</el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-md">
                导出当前接口 (Markdown)
              </el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-html">
                导出当前接口 (HTML)
              </el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-docx">
                导出当前接口 (Word)
              </el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-pdf">
                导出当前接口 (PDF)
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </el-header>

    <el-container class="doc-body">
      <el-aside class="doc-aside" :width="asideWidth">
        <div class="doc-aside-inner">
          <GroupTree />
        </div>
      </el-aside>

      <el-main class="doc-main">
        <el-alert
          v-if="doc.error"
          type="error"
          :title="`文档加载失败：${doc.error}`"
          :closable="false"
        />
        <el-skeleton v-else-if="doc.loading" :rows="8" animated />
        <template v-else>
          <DocTabs />
          <div ref="contentRef" class="doc-content">
            <HomeView v-if="doc.isHomeActive" />
            <GlobalParamsView v-else-if="doc.isGlobalParamsActive" />
            <CustomDocView v-else-if="doc.activeCustomDoc" :doc="doc.activeCustomDoc" />
            <EndpointDetail
              v-for="tab in doc.openTabs"
              :key="tab.id"
              v-show="doc.activeTabId === tab.id"
              :endpoint="tab"
            />
            <el-empty
              v-if="!doc.isHomeActive && !doc.isGlobalParamsActive && !doc.activeCustomDoc && !doc.activeEndpoint"
              description="从左侧选择接口打开标签"
            />
          </div>
        </template>
      </el-main>
    </el-container>
  </el-container>
</template>

<style scoped>
.doc-root {
  height: 100%;
  overflow: hidden;
}
.doc-header {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--yao-api-panel);
  border-bottom: 1px solid var(--yao-api-border);
  padding: 0 16px;
  transition: background 0.2s ease, border-color 0.2s ease;
}
.doc-brand {
  display: flex;
  align-items: center;
  gap: 8px;
}
.collapse-btn {
  font-size: 18px;
}
.doc-logo {
  font-weight: 700;
  color: #fff;
  background: var(--yao-api-primary);
  border-radius: 6px;
  padding: 2px 8px;
  font-size: 15px;
}
.doc-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--yao-api-text);
}
.doc-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.doc-search {
  width: 300px;
}
.doc-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.doc-aside {
  height: 100%;
  min-height: 0;
  background: var(--yao-api-aside-bg);
  border-right: 1px solid var(--yao-api-border);
  overflow: hidden;
  transition: width 0.22s ease, background 0.2s ease, border-color 0.2s ease;
}
.doc-aside-inner {
  width: 280px;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
}
.doc-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding: 0;
  background: var(--yao-api-bg);
  transition: background 0.2s ease;
}
.doc-content {
  flex: 1;
  min-height: 0;
  padding: 16px 24px;
  overflow-y: auto;
  overflow-x: hidden;
}
.theme-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  margin-right: 8px;
  vertical-align: middle;
  border: 1px solid rgba(0, 0, 0, 0.1);
}
.theme-active {
  color: var(--yao-api-primary);
  font-weight: 600;
}
</style>
