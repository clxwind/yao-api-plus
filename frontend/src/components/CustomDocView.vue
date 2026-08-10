<script setup lang="ts">
import { computed } from 'vue'
import MarkdownIt from 'markdown-it'
import type { CustomDoc } from '@/types/openapi'

const props = defineProps<{ doc: CustomDoc }>()

const md = new MarkdownIt({ html: true, linkify: true, breaks: false })

const html = computed(() => md.render(props.doc.markdown ?? ''))
</script>

<template>
  <div class="custom-doc-view">
    <div class="cd-head">
      <h2 class="cd-title">{{ doc.name }}</h2>
    </div>
    <article class="cd-body markdown-body" v-html="html" />
  </div>
</template>

<style scoped>
.custom-doc-view {
  max-width: 960px;
  margin: 0 auto;
}
.cd-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 16px;
}
.cd-title {
  font-size: 22px;
  font-weight: 600;
  color: var(--yao-api-text);
  margin: 0;
}
.cd-body {
  font-size: 14px;
  line-height: 1.75;
  color: var(--yao-api-text);
}
.cd-body :deep(h1),
.cd-body :deep(h2),
.cd-body :deep(h3) {
  color: var(--yao-api-text);
  margin-top: 24px;
  margin-bottom: 10px;
  line-height: 1.4;
}
.cd-body :deep(h2) {
  border-bottom: 1px solid var(--yao-api-border);
  padding-bottom: 6px;
}
.cd-body :deep(code) {
  background: var(--yao-api-bg);
  border: 1px solid var(--yao-api-border);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12.5px;
  font-family: 'SFMono-Regular', Consolas, monospace;
}
.cd-body :deep(pre) {
  background: var(--yao-api-bg);
  border: 1px solid var(--yao-api-border);
  border-radius: 8px;
  padding: 14px 16px;
  overflow-x: auto;
}
.cd-body :deep(pre code) {
  background: none;
  border: none;
  padding: 0;
}
.cd-body :deep(table) {
  border-collapse: collapse;
  width: 100%;
  margin: 12px 0;
  font-size: 13px;
}
.cd-body :deep(th),
.cd-body :deep(td) {
  border: 1px solid var(--yao-api-border);
  padding: 8px 12px;
  text-align: left;
}
.cd-body :deep(th) {
  background: var(--yao-api-panel);
}
.cd-body :deep(blockquote) {
  color: var(--yao-api-muted);
  border-left: 4px solid var(--yao-api-border);
  margin: 12px 0;
  padding: 4px 12px;
}
.cd-body :deep(a) {
  color: var(--yao-api-primary);
}
.cd-body :deep(img) {
  max-width: 100%;
}
</style>
