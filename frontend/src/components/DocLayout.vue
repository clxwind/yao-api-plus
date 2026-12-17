<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Search, Menu, Brush, Download, Lock } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'
import { useUiStore, THEMES } from '@/store/ui'
import { currentLocale, formatMessage, translatorFor, useI18n } from '@/i18n'
import GroupTree from './GroupTree.vue'
import EndpointDetail from './EndpointDetail.vue'
import DocTabs from './DocTabs.vue'
import HomeView from './HomeView.vue'
import GlobalParamsView from './GlobalParamsView.vue'
import CustomDocView from './CustomDocView.vue'
import LoginView from './LoginView.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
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
const { t } = useI18n()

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

// 皮肤名在渲染时翻译（THEMES 只保留稳定 key，不保存显示文案）
const currentThemeLabel = computed(() => t(`theme.${ui.theme}`))
// 加载失败原因：store 保存消息描述符，这里按当前语言渲染
const errorMessage = computed(() => formatMessage(doc.error))

function onLock(): void {
  doc.logout()
}

function onExport(cmd: string): void {
  const spec = doc.spec
  const date = new Date().toISOString().slice(0, 10)
  const base = safeFileName(doc.title || 'api')
  // 导出语言在启动导出时锁定：异步生成（如 Word 打包）过程中切换语言不会造成同一文档中英混排
  const locale = currentLocale()
  const exportT = translatorFor(locale)

  if (cmd === 'all-md') {
    const content = buildFullMarkdown(doc.groups, spec, doc.config, exportT)
    downloadText(`${base}-${date}.md`, content, 'text/markdown;charset=utf-8')
  } else if (cmd === 'all-html') {
    const md = buildFullMarkdown(doc.groups, spec, doc.config, exportT)
    downloadText(`${base}-${date}.html`, markdownToHtml(md, doc.title, locale), 'text/html;charset=utf-8')
  } else if ((cmd === 'ep-md' || cmd === 'ep-html') && doc.activeEndpoint) {
    const epName = doc.activeEndpoint.id.replace(/[^\w-]+/g, '_')
    const md = buildEndpointMarkdown(doc.activeEndpoint, spec, exportT)
    if (cmd === 'ep-md') {
      downloadText(`${base}-${epName}.md`, md, 'text/markdown;charset=utf-8')
    } else {
      downloadText(`${base}-${epName}.html`, markdownToHtml(md, doc.title, locale), 'text/html;charset=utf-8')
    }
  } else if (cmd === 'all-docx') {
    void buildFullDocx(doc.groups, spec, doc.config, exportT)
  } else if (cmd === 'ep-docx' && doc.activeEndpoint) {
    void buildEndpointDocx(doc.activeEndpoint, spec, doc.config, exportT)
  } else if (cmd === 'all-pdf') {
    const md = buildFullMarkdown(doc.groups, spec, doc.config, exportT)
    openPrintWindow(md, doc.title || 'api', locale)
  } else if (cmd === 'ep-pdf' && doc.activeEndpoint) {
    const md = buildEndpointMarkdown(doc.activeEndpoint, spec, exportT)
    openPrintWindow(md, doc.title || 'api', locale)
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
          :title="ui.sidebarCollapsed ? t('layout.expandSidebar') : t('layout.collapseSidebar')"
          @click="ui.toggleSidebar"
        />
        <span class="doc-logo">YaoDoc</span>
        <span class="doc-title">{{ doc.title }}</span>
      </div>

      <div class="doc-actions">
        <el-button
          v-if="doc.authRequired"
          text
          :icon="Lock"
          :title="t('layout.logout')"
          @click="onLock"
        />

        <LanguageSwitcher />

        <el-dropdown trigger="click" @command="ui.setTheme">
          <el-button text :icon="Brush">{{ currentThemeLabel }} · {{ t('theme.label') }}</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="theme in THEMES"
                :key="theme.key"
                :command="theme.key"
                :class="{ 'theme-active': ui.theme === theme.key }"
              >
                <span class="theme-dot" :style="{ background: theme.color }" />
                {{ t(`theme.${theme.key}`) }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>

        <el-input
          v-model="doc.search"
          class="doc-search"
          :placeholder="t('layout.searchPlaceholder')"
          clearable
          :prefix-icon="Search"
        />

        <el-dropdown trigger="click" @command="onExport">
          <el-button text :icon="Download">{{ t('layout.export') }}</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="all-md">{{ t('layout.exportAll', { format: 'Markdown' }) }}</el-dropdown-item>
              <el-dropdown-item command="all-html">{{ t('layout.exportAll', { format: 'HTML' }) }}</el-dropdown-item>
              <el-dropdown-item command="all-docx">{{ t('layout.exportAll', { format: 'Word' }) }}</el-dropdown-item>
              <el-dropdown-item command="all-pdf">{{ t('layout.exportAll', { format: 'PDF' }) }}</el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-md">
                {{ t('layout.exportCurrent', { format: 'Markdown' }) }}
              </el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-html">
                {{ t('layout.exportCurrent', { format: 'HTML' }) }}
              </el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-docx">
                {{ t('layout.exportCurrent', { format: 'Word' }) }}
              </el-dropdown-item>
              <el-dropdown-item :disabled="!doc.activeEndpoint" command="ep-pdf">
                {{ t('layout.exportCurrent', { format: 'PDF' }) }}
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
          :title="t('layout.loadFailed', { message: errorMessage })"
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
              :description="t('common.selectEndpoint')"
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
  background: var(--yaodoc-panel);
  border-bottom: 1px solid var(--yaodoc-border);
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
  background: var(--yaodoc-primary);
  border-radius: 6px;
  padding: 2px 8px;
  font-size: 15px;
}
.doc-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--yaodoc-text);
}
.doc-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.doc-search {
  width: 300px;
}
/* 英文占位符更长（Search endpoints (path / name / method)），适当放宽避免截断 */
.doc-search:lang(en) {
  width: 340px;
}
.doc-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.doc-aside {
  height: 100%;
  min-height: 0;
  background: var(--yaodoc-aside-bg);
  border-right: 1px solid var(--yaodoc-border);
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
  background: var(--yaodoc-bg);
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
  color: var(--yaodoc-primary);
  font-weight: 600;
}
</style>
