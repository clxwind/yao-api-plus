<script setup lang="ts">
/**
 * Request-body Schema reference shown next to the JSON editor.
 *
 * This component is presentation-only: the caller selects the actual OpenAPI
 * media type/schema for the current endpoint and passes its resolved FieldNode.
 * Field rows, expandable nesting, enum/default/constraint tags and combinator
 * rendering are reused from SchemaFieldTable.
 */
import { Document } from '@element-plus/icons-vue'
import type { FieldNode } from '@/utils/schema-parse'
import { useI18n } from '@/i18n'
import SchemaFieldTable from './SchemaFieldTable.vue'

defineProps<{
  field: FieldNode
  mediaType: string
}>()
const { t } = useI18n()
</script>

<template>
  <section class="rsp" :aria-label="t('try.bodySchemaPanelTitle')">
    <header class="rsp-head">
      <div class="rsp-heading">
        <el-icon class="rsp-icon"><Document /></el-icon>
        <span class="rsp-title">{{ t('try.bodySchemaPanelTitle') }}</span>
      </div>
      <code class="rsp-media">{{ mediaType }}</code>
    </header>
    <div v-if="field.modelName || field.description" class="rsp-summary">
      <div v-if="field.modelName" class="rsp-model">
        <span>{{ t('schema.model') }}</span>
        <code>{{ field.modelName }}</code>
      </div>
      <div v-if="field.description" class="rsp-desc">{{ field.description }}</div>
    </div>
    <div class="rsp-body">
      <SchemaFieldTable :node="field" mode="request" :default-expand-depth="1" compact />
    </div>
    <div class="rsp-note">{{ t('try.bodySchemaPanelNote') }}</div>
  </section>
</template>

<style scoped>
.rsp {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--yaodoc-border);
  border-radius: 8px;
  background: var(--yaodoc-panel);
  overflow: hidden;
}
.rsp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding: 8px 10px;
  background: var(--yaodoc-bg);
  border-bottom: 1px solid var(--yaodoc-border);
}
.rsp-heading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--yaodoc-text);
  font-size: 12.5px;
  font-weight: 600;
}
.rsp-icon {
  color: var(--yaodoc-primary);
}
.rsp-media {
  max-width: 100%;
  padding: 1px 7px;
  border-radius: 10px;
  background: var(--yaodoc-primary-soft2);
  border: 1px solid var(--yaodoc-primary-soft);
  color: var(--yaodoc-primary);
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 11.5px;
  overflow-wrap: anywhere;
}
.rsp-summary {
  padding: 7px 10px;
  border-bottom: 1px solid var(--yaodoc-border);
  color: var(--yaodoc-subtext);
  font-size: 12px;
  line-height: 1.55;
}
.rsp-model {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: baseline;
  margin-bottom: 3px;
}
.rsp-model code {
  color: var(--yaodoc-text);
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.rsp-desc {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.rsp-body {
  min-height: 0;
  max-height: 430px;
  overflow: auto;
  padding: 8px;
}
.rsp-body :deep(.sft) {
  min-width: 0;
  border: none;
  border-radius: 0;
  overflow: visible;
}
.rsp-body :deep(.sft-head) {
  border-radius: 4px 4px 0 0;
}
.rsp-note {
  padding: 6px 10px;
  border-top: 1px solid var(--yaodoc-border);
  color: var(--yaodoc-muted);
  font-size: 11.5px;
  line-height: 1.45;
}
</style>
