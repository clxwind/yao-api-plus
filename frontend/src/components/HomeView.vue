<script setup lang="ts">
import { computed } from 'vue'
import MarkdownIt from 'markdown-it'
import { useDocStore } from '@/store/doc'
import MethodBadge from './MethodBadge.vue'
import type { HttpMethod } from '@/types/openapi'

const doc = useDocStore()
const md = new MarkdownIt()

const info = computed(() => doc.spec?.info)
const descriptionHtml = computed(() =>
  info.value?.description ? md.render(info.value.description) : ''
)
const servers = computed(() => doc.spec?.servers ?? [])
const specVersion = computed(() => doc.spec?.openapi ?? '3.1.0')
const displayTitle = computed(() => info.value?.title || doc.title || 'API 文档')

interface ServerInfo {
  host: string
  basePath: string
  rawUrl: string
}

function parseServerUrl(url: string | undefined): ServerInfo {
  if (!url || url === '/') {
    return {
      host: typeof window !== 'undefined' ? window.location.origin : '-',
      basePath: '/',
      rawUrl: url || '/'
    }
  }
  try {
    const u = new URL(url)
    return {
      host: `${u.protocol}//${u.host}`,
      basePath: u.pathname || '/',
      rawUrl: url
    }
  } catch {
    return {
      host: typeof window !== 'undefined' ? window.location.origin : '-',
      basePath: url.startsWith('/') ? url : `/${url}`,
      rawUrl: url
    }
  }
}

const serverInfo = computed(() => parseServerUrl(servers.value[0]?.url))

const methodStats = computed(() => {
  const stats: Record<string, number> = {}
  for (const ep of doc.allEndpoints) {
    stats[ep.method] = (stats[ep.method] ?? 0) + 1
  }
  return stats
})

const totalEndpoints = computed(() => doc.allEndpoints.length)
const groupRows = computed(() =>
  doc.groups.map((g) => ({ name: g.name, count: g.endpoints.length }))
)

/** 元数据片段：text 以插值渲染；link 仅允许 http(s) / mailto，防止 javascript: 等协议注入 */
interface MetaPart {
  text: string
  href?: string
}
interface MetaRow {
  label: string
  parts: MetaPart[]
}

function safeHref(raw: string | undefined, kind: 'url' | 'email'): string | undefined {
  if (!raw) return undefined
  if (kind === 'email') {
    // 仅接受形如 local@domain 的邮箱；其他内容（含 javascript: 等）降级为纯文本
    const addr = raw.replace(/^mailto:/i, '')
    return /^[^\s@<>:"']+@[^\s@<>:"']+\.[^\s@<>:"']+$/.test(addr) ? `mailto:${addr}` : undefined
  }
  // 仅放行绝对 http(s) URL；其他协议（javascript:、data:、vbscript: 等）一律降级为纯文本
  try {
    const u = new URL(raw)
    if (u.protocol === 'http:' || u.protocol === 'https:') return raw
  } catch {
    /* 非合法 URL */
  }
  return undefined
}

const metadataRows = computed<MetaRow[]>(() => {
  const rows: MetaRow[] = []
  const c = info.value?.contact
  if (c && (c.name || c.email || c.url)) {
    const parts: MetaPart[] = []
    if (c.name) parts.push({ text: c.name })
    if (c.email) {
      const href = safeHref(c.email, 'email')
      parts.push(href ? { text: c.email, href } : { text: c.email })
    }
    if (c.url) {
      const href = safeHref(c.url, 'url')
      parts.push(href ? { text: c.url, href } : { text: c.url })
    }
    rows.push({ label: '作者 / 联系', parts })
  }
  const l = info.value?.license
  if (l && l.name) {
    const href = safeHref(l.url, 'url')
    rows.push({ label: '许可证', parts: [href ? { text: l.name, href } : { text: l.name }] })
  }
  const tos = info.value?.termsOfService
  if (tos) {
    const href = safeHref(tos, 'url')
    rows.push({ label: 'API 服务条款', parts: [href ? { text: tos, href } : { text: tos }] })
  }
  return rows
})
</script>

<template>
  <div class="home-view">
    <!-- 标题区 -->
    <div class="home-hero">
      <div class="hero-title-row">
        <h1 class="hero-title">{{ displayTitle }}</h1>
        <div class="hero-badges">
          <el-tag v-if="info?.version" type="info" effect="plain" size="small">
            v{{ info.version }}
          </el-tag>
          <el-tag type="success" effect="plain" size="small">OAS {{ specVersion }}</el-tag>
        </div>
      </div>
      <div
        v-if="descriptionHtml"
        class="hero-desc markdown-body"
        v-html="descriptionHtml"
      />
      <p v-else class="hero-desc muted">暂无简介，可在 FastAPI 中设置 description，或传给 YaoAPI(description="...")</p>
    </div>

    <!-- 服务信息 -->
    <el-card shadow="never" class="home-card">
      <template #header>
        <div class="card-header">
          <span class="card-title">服务信息</span>
          <span class="card-sub">{{ serverInfo.rawUrl }}</span>
        </div>
      </template>

      <div class="server-grid">
        <div class="server-item">
          <div class="server-label">Host</div>
          <div class="server-value">
            <code>{{ serverInfo.host }}</code>
          </div>
        </div>
        <div class="server-item">
          <div class="server-label">Base Path</div>
          <div class="server-value">
            <code>{{ serverInfo.basePath || '/' }}</code>
          </div>
        </div>
      </div>

      <el-divider v-if="metadataRows.length" class="meta-divider" />

      <div v-if="metadataRows.length" class="meta-list">
        <div v-for="row in metadataRows" :key="row.label" class="meta-row">
          <span class="meta-label">{{ row.label }}</span>
          <span class="meta-value">
            <template v-for="(part, i) in row.parts" :key="i">
              <span v-if="i > 0" class="meta-sep"> · </span>
              <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer">{{ part.text }}</a>
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
        </div>
      </div>
    </el-card>

    <!-- 接口统计 -->
    <el-card shadow="never" class="home-card">
      <template #header>
        <span class="card-title">接口统计</span>
      </template>
      <div class="stats-grid">
        <div class="stat-total">
          <div class="stat-total-num">{{ totalEndpoints }}</div>
          <div class="stat-total-label">接口总数</div>
        </div>
        <div class="stat-methods">
          <div v-for="(count, method) in methodStats" :key="method" class="stat-chip">
            <MethodBadge :method="method as HttpMethod" />
            <span class="stat-chip-num">{{ count }}</span>
          </div>
          <el-empty
            v-if="!Object.keys(methodStats).length"
            description="暂无接口"
            :image-size="48"
            class="stat-empty"
          />
        </div>
      </div>
    </el-card>

    <!-- 分组信息 -->
    <el-card shadow="never" class="home-card">
      <template #header>
        <span class="card-title">分组信息</span>
      </template>
      <el-table v-if="doc.groups.length" :data="groupRows" size="small" class="group-table">
        <el-table-column prop="name" label="分组" min-width="200" />
        <el-table-column prop="count" label="接口数" width="100" align="right" />
      </el-table>
      <el-empty v-else description="暂无分组" :image-size="56" />
    </el-card>
  </div>
</template>

<style scoped>
.home-view {
  width: 100%;
  padding: 8px 0 32px;
}

.home-hero {
  margin-bottom: var(--yao-api-space-lg);
}
.hero-title-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.hero-title {
  font-size: 24px;
  font-weight: 700;
  color: var(--yao-api-text);
  margin: 0;
  line-height: 1.3;
}
.hero-badges {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hero-desc {
  color: var(--yao-api-subtext);
  font-size: 14px;
  line-height: 1.7;
  margin: 0;
}
.hero-desc.muted {
  color: var(--yao-api-muted);
}

.home-card {
  margin-bottom: var(--yao-api-space-lg);
  border-radius: var(--yao-api-radius);
}
.home-card :deep(.el-card__header) {
  padding: 14px var(--yao-api-space-lg);
  border-bottom: 1px solid var(--yao-api-border);
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.card-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--yao-api-text);
}
.card-sub {
  font-size: 12px;
  color: var(--yao-api-muted);
  font-family: 'SFMono-Regular', Consolas, monospace;
}

.server-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--yao-api-space-lg);
}
.server-item {
  background: var(--yao-api-bg);
  border-radius: var(--yao-api-radius-sm);
  padding: 14px 16px;
}
.server-label {
  font-size: 12px;
  color: var(--yao-api-muted);
  margin-bottom: 6px;
}
.server-value {
  font-size: 14px;
  color: var(--yao-api-text);
  word-break: break-all;
}
.server-value code {
  font-family: 'SFMono-Regular', Consolas, monospace;
  background: #fff;
  padding: 2px 8px;
  border-radius: var(--yao-api-radius-sm);
  border: 1px solid var(--yao-api-border);
}

.meta-divider {
  margin: var(--yao-api-space-lg) 0;
}
.meta-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.meta-row {
  display: flex;
  align-items: baseline;
  gap: 16px;
  font-size: 13px;
}
.meta-label {
  flex: none;
  width: 100px;
  color: var(--yao-api-muted);
}
.meta-value {
  color: var(--yao-api-text);
  word-break: break-all;
}
.meta-value :deep(a) {
  color: var(--el-color-primary);
  text-decoration: none;
}
.meta-value :deep(a:hover) {
  text-decoration: underline;
}

.stats-grid {
  display: flex;
  align-items: center;
  gap: var(--yao-api-space-lg);
  flex-wrap: wrap;
}
.stat-total {
  min-width: 120px;
  text-align: center;
  padding: 14px 20px;
  background: var(--yao-api-bg);
  border-radius: var(--yao-api-radius);
}
.stat-total-num {
  font-size: 32px;
  font-weight: 700;
  color: var(--yao-api-primary);
  line-height: 1.2;
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.stat-total-label {
  font-size: 12px;
  color: var(--yao-api-muted);
  margin-top: 4px;
}
.stat-methods {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  flex: 1;
}
.stat-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: #fff;
  border: 1px solid var(--yao-api-border);
  border-radius: var(--yao-api-radius);
  padding: 8px 14px;
}
.stat-chip-num {
  font-size: 16px;
  font-weight: 700;
  color: var(--yao-api-text);
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.stat-empty {
  margin: 0;
  padding: 0;
}

.group-table :deep(.el-table__header th) {
  background: var(--yao-api-bg);
  color: var(--yao-api-text);
  font-weight: 600;
}

.markdown-body :deep(pre) {
  background: var(--yao-api-bg);
  padding: 12px;
  border-radius: var(--yao-api-radius-sm);
  overflow: auto;
}
.markdown-body :deep(code) {
  font-family: 'SFMono-Regular', Consolas, monospace;
  background: var(--yao-api-bg);
  padding: 2px 6px;
  border-radius: var(--yao-api-radius-sm);
}
.markdown-body :deep(a) {
  color: var(--el-color-primary);
  text-decoration: none;
}
.markdown-body :deep(a:hover) {
  text-decoration: underline;
}
</style>
