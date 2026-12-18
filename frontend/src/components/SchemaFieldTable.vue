<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight, Warning } from '@element-plus/icons-vue'
import type { FieldNode } from '@/utils/schema-parse'
import {
  fieldConstraintItems,
  fieldDefaultText,
  fieldTypeLabel,
  isFileField,
  shortRefName
} from '@/utils/schema-parse'
import { constraintTag, tagText, useI18n, type MessageKey, type Tag } from '@/i18n'

/**
 * 通用 Schema 字段树（请求体 / 响应体 / 字典 / 数组 / 组合 Schema 共用）。
 *
 * - 输入为解析层 FieldNode，本组件只负责展示，不做任何 schema 解析；
 * - 以「扁平化行 + 受控展开集合」渲染，避免深层嵌套组件与不必要的 DOM；
 * - **展开必须提供额外信息**：基础类型数组（integer[]、string[]、any[] 等）直接展示类型，
 *   不出现展开按钮与 [item] 行；仅当元素具备独立描述/枚举/默认值/约束，或为对象/字典/组合/
 *   递归/未解析时才可展开。对象数组展开时直接显示元素字段（省略 [item]），元素自身的
 *   描述与约束仍以标签形式保留在数组行上；
 * - 简单可空联合（如 string | null）直接显示类型文本；复杂 anyOf / oneOf / allOf 以分组展示，
 *   **每个分支渲染为完整行**（类型/可空/默认值/描述/约束均可查看），不扁平化；
 * - 递归 / 未解析引用明确标记并停止展开；含无法表达的高级关键字时提示查看原始定义；
 * - readOnly / writeOnly 结合请求 / 响应上下文提示，不误导必填性。
 * - 全部文案在渲染时按当前语言翻译；FieldNode 为纯数据，语言切换不会改变节点身份，
 *   因此展开集合（按节点 path 记录）得以保留。
 */
const props = withDefaults(
  defineProps<{
    node: FieldNode
    /** request：readOnly 字段标记为「仅响应」；response：writeOnly 字段标记为「仅请求」 */
    mode?: 'request' | 'response'
    /** 默认展开层级：depth < defaultExpandDepth 的节点默认展开（根为 0） */
    defaultExpandDepth?: number
    /** 紧凑两行布局：用于窄侧栏（如调试区 Schema 参考），不显示六列表头 */
    compact?: boolean
  }>(),
  { mode: 'request', defaultExpandDepth: 1, compact: false }
)

type CombinatorKey = 'allOf' | 'anyOf' | 'oneOf'

interface Row {
  key: string
  node?: FieldNode
  /** 覆盖显示名（组合分支行使用） */
  displayName?: string
  level: number
  expandable: boolean
  expanded: boolean
  /** 组合分组标题行 */
  group?: { label: string; hint: string }
}

const { t } = useI18n()

const COMBINATOR_HINT: Record<CombinatorKey, MessageKey> = {
  allOf: 'schema.combinator.allOfHint',
  anyOf: 'schema.combinator.anyOfHint',
  oneOf: 'schema.combinator.oneOfHint'
}

/** 当前解析层未建模、无法在表格中准确表达的高级关键字（提示查看 Open 原始定义） */
const ADVANCED_KEYWORDS = ['prefixItems', 'not', 'if', 'then', 'else', 'contains', 'propertyNames', 'dependentRequired', 'dependentSchemas', '$anchor', 'unevaluatedProperties', 'unevaluatedItems']

const expanded = ref<Set<string>>(new Set())

/** 节点自身除类型之外是否有独立信息（描述/枚举/默认/约束/废弃/读写限制/文件/高级关键字） */
function hasOwnInfo(node: FieldNode): boolean {
  return !!(
    node.description ||
    (node.enumValues && node.enumValues.length) ||
    node.constValue !== undefined ||
    node.default.has ||
    node.constraints.length ||
    node.deprecated ||
    node.readOnly ||
    node.writeOnly ||
    isFileField(node) ||
    advancedKeywords(node).length
  )
}

function advancedKeywords(node: FieldNode): string[] {
  const s = node.schema
  if (!s || typeof s !== 'object') return []
  const out = ADVANCED_KEYWORDS.filter((k) => (s as Record<string, unknown>)[k] !== undefined)
  // OpenAPI 3.1 元组写法：items 为数组（等价于 prefixItems），当前仅取首元素展示
  if (Array.isArray((s as { items?: unknown }).items)) out.push('tuple items')
  return out
}

/** 沿数组元素链向下，返回最内层的非数组元素（Tag[][][] → Tag）；无元素时 undefined */
function arrayLeafItem(node: FieldNode): FieldNode | undefined {
  let cur: FieldNode | undefined = node
  let guard = 0
  while (cur && cur.kind === 'array' && guard++ < 16) cur = cur.children?.[0]
  return cur
}

/** 数组链上任一层级的元素自身带有独立信息（描述 / 约束 / 默认 / 枚举…） */
function arrayChainHasOwnInfo(node: FieldNode): boolean {
  let cur: FieldNode | undefined = node.children?.[0]
  let guard = 0
  while (cur && guard++ < 16) {
    if (hasOwnInfo(cur)) return true
    cur = cur.children?.[0]
  }
  return false
}

function isStructuredElement(item: FieldNode | undefined): boolean {
  if (!item) return false
  // 简单可空联合（string | null）[] 视为基础类型数组：类型标签已完整表达，无需展开
  return (
    ['object', 'dictionary', 'recursive', 'unresolvable'].includes(item.kind) ||
    (item.kind === 'combinator' && !item.simpleNullableUnion)
  )
}

function hasExpandableContent(node: FieldNode): boolean {
  if (node.simpleNullableUnion) return !!(node.children && node.children.length)
  if (node.children && node.children.length) {
    // 数组：仅当（最内层）元素为对象/字典/组合，或数组链上任一元素自身带信息，或为递归/未解析时才可展开；
    // 基础类型数组（含 integer[][] 等多维基础数组）直接展示类型
    if (node.kind === 'array') {
      const item = node.children[0]
      if (item.kind === 'array') {
        if (isStructuredElement(arrayLeafItem(node))) return true
        return arrayChainHasOwnInfo(node)
      }
      if (isStructuredElement(item)) return true
      return hasOwnInfo(item)
    }
    return true
  }
  return !!(node.candidates && Object.keys(node.candidates).length && !node.simpleNullableUnion)
}

function findNode(node: FieldNode, path: string): FieldNode | undefined {
  if (node.path === path) return node
  for (const c of node.children ?? []) {
    const r = findNode(c, path)
    if (r) return r
  }
  for (const list of Object.values(node.candidates ?? {})) {
    for (const b of list) {
      const r = findNode(b, path)
      if (r) return r
    }
  }
  return undefined
}

function toggle(path: string): void {
  const next = new Set(expanded.value)
  if (next.has(path)) {
    next.delete(path)
  } else {
    next.add(path)
    // 多维数组：展开外层时自动展开中间的 [item] 数组层，一次点击即可看到最内层 DTO 字段
    const target = findNode(props.node, path)
    if (target?.kind === 'array') {
      let cur = target.children?.[0]
      let guard = 0
      while (cur && cur.kind === 'array' && guard++ < 16) {
        next.add(cur.path)
        cur = cur.children?.[0]
      }
    }
  }
  expanded.value = next
}

function collectDefaultExpanded(node: FieldNode, limit: number, out: Set<string>): void {
  if (node.depth < limit && hasExpandableContent(node)) out.add(node.path)
  for (const c of node.children ?? []) collectDefaultExpanded(c, limit, out)
  for (const list of Object.values(node.candidates ?? {})) {
    for (const b of list) collectDefaultExpanded(b, limit, out)
  }
}

function resetExpanded(): void {
  const out = new Set<string>()
  collectDefaultExpanded(props.node, props.defaultExpandDepth, out)
  expanded.value = out
}

watch(() => [props.node, props.defaultExpandDepth], resetExpanded, { immediate: true })

/** 把节点内容（children / candidates）按层级展开到 rows */
function flattenContents(node: FieldNode, level: number, out: Row[]): void {
  for (const child of node.children ?? []) flattenNode(child, level, out)
  // 简单可空联合已由类型文本表达，不渲染候选分支
  if (node.simpleNullableUnion) return
  for (const key of Object.keys(node.candidates ?? {}) as CombinatorKey[]) {
    const branches = node.candidates![key] ?? []
    out.push({
      key: `${node.path}.${key}`,
      level,
      expandable: false,
      expanded: false,
      group: { label: key, hint: t(COMBINATOR_HINT[key]) }
    })
    branches.forEach((b, i) => {
      // 分支渲染为完整行：自身描述 / 默认值 / 枚举 / 约束均可查看
      const expandable = hasExpandableContent(b)
      out.push({
        key: b.path,
        node: b,
        displayName: t('schema.branch', { n: i + 1 }),
        level: level + 1,
        expandable,
        expanded: expandable && expanded.value.has(b.path)
      })
      if (expandable && expanded.value.has(b.path)) flattenContents(b, level + 2, out)
    })
  }
}

function flattenNode(node: FieldNode, level: number, out: Row[]): void {
  const expandable = hasExpandableContent(node)
  out.push({ key: node.path, node, level, expandable, expanded: expandable && expanded.value.has(node.path) })
  if (!expandable || !expanded.value.has(node.path)) return
  // 对象数组：省略 [item] 行，直接展开元素字段（元素自身信息以标签保留在数组行上）
  const item = node.kind === 'array' ? node.children?.[0] : undefined
  if (item && ['object', 'dictionary', 'combinator'].includes(item.kind)) {
    flattenContents(item, level + 1, out)
  } else {
    flattenContents(node, level + 1, out)
  }
}

const rows = computed<Row[]>(() => {
  const out: Row[] = []
  const root = props.node
  if (root.kind === 'object' || root.kind === 'dictionary' || root.kind === 'combinator') {
    if (root.kind === 'combinator') flattenNode(root, 0, out)
    else flattenContents(root, 0, out)
  } else {
    flattenNode(root, 0, out)
  }
  return out
})

// ---- 列文本（全部在渲染时按当前语言翻译） ----
function requiredText(node: FieldNode): string {
  if (props.mode === 'request' && node.readOnly) return '—'
  if (props.mode === 'response' && node.writeOnly) return '—'
  if (node.required === undefined) return '—'
  return node.required ? t('common.yes') : t('common.no')
}

function nullableText(node: FieldNode): string {
  if (node.nullable === undefined) return t('common.unknown')
  return node.nullable ? t('common.yes') : t('common.no')
}

function defaultText(node: FieldNode): string {
  const text = fieldDefaultText(node)
  return text === '' ? '—' : text
}

/** 说明列标签：约束 / 语义标签均携带消息键，渲染时翻译；raw 作为 title 供查看原始关键字 */
function tagItems(node: FieldNode): Tag[] {
  const out: Tag[] = []
  if (node.kind === 'recursive') {
    out.push({ key: 'schema.recursiveRef', params: { name: shortRefName(node.ref) }, tone: 'warn' })
  }
  if (node.kind === 'unresolvable') {
    const reasonKey: MessageKey =
      node.unresolvableReason === 'external'
        ? 'schema.unresolvable.external'
        : node.unresolvableReason === 'unsupported'
          ? 'schema.unresolvable.unsupported'
          : node.unresolvableReason === 'wrong-kind'
            ? 'schema.unresolvable.wrongKind'
            : 'schema.unresolvable.missing'
    out.push({
      key: 'schema.unresolvedRefDetail',
      params: { reason: t(reasonKey), name: shortRefName(node.ref) },
      tone: 'warn'
    })
  }
  if (node.kind === 'any') out.push({ key: 'schema.anyType', tone: 'info' })
  if (node.kind === 'never') out.push({ key: 'schema.neverType', tone: 'warn' })
  if (isFileField(node)) {
    out.push(node.contentMediaType ? { key: 'schema.file', params: { type: node.contentMediaType }, tone: 'info' } : { key: 'schema.fileBinary', tone: 'info' })
  }
  if (props.mode === 'request' && node.readOnly) out.push({ key: 'schema.readOnly', tone: 'info' })
  if (props.mode === 'response' && node.writeOnly) out.push({ key: 'schema.writeOnly', tone: 'info' })
  if (node.deprecated) out.push({ key: 'schema.deprecated', tone: 'warn' })
  if (node.discriminator) {
    const mapped = node.discriminator.mapping ? Object.keys(node.discriminator.mapping).join(' / ') : ''
    out.push({
      key: 'schema.discriminator',
      params: { property: node.discriminator.propertyName, mapping: mapped ? t('schema.discriminatorMapping', { mapping: mapped }) : '' },
      raw: node.discriminator.mapping ? JSON.stringify(node.discriminator.mapping) : undefined,
      tone: 'info'
    })
  }
  for (const c of fieldConstraintItems(node)) out.push(constraintTag(c))
  // 对象数组元素自身信息：以标签形式保留在数组行上
  const item = node.kind === 'array' ? node.children?.[0] : undefined
  if (item && hasOwnInfo(item)) {
    if (item.description) out.push({ key: 'schema.element', params: { description: item.description } })
    for (const c of fieldConstraintItems(item)) {
      const tag = constraintTag(c)
      out.push({ key: 'schema.elementConstraint', params: { label: tagText(tag) }, raw: c.raw })
    }
    if (item.default.has) out.push({ key: 'schema.elementDefault', params: { value: fieldDefaultText(item) } })
    if (item.deprecated) out.push({ key: 'schema.elementDeprecated', tone: 'warn' })
  }
  const adv = advancedKeywords(node)
  if (adv.length) out.push({ key: 'schema.advancedKeywords', params: { keywords: adv.join(', ') }, raw: adv.join(', '), tone: 'info' })
  return out
}

function typeText(node: FieldNode): string {
  if (node.kind === 'unresolvable') return shortRefName(node.ref) || 'unknown'
  return fieldTypeLabel(node)
}

const isEmpty = computed(() => rows.value.length === 0)
</script>

<template>
  <div class="sft" :class="{ 'sft--compact': compact }">
    <div v-if="isEmpty" class="sft-empty">{{ t('schema.empty') }}</div>
    <template v-else>
      <div class="sft-head">
        <span>{{ t('endpoint.columns.name') }}</span>
        <span>{{ t('endpoint.columns.type') }}</span>
        <span>{{ t('endpoint.columns.required') }}</span>
        <span>{{ t('endpoint.columns.nullable') }}</span>
        <span>{{ t('endpoint.columns.default') }}</span>
        <span>{{ t('endpoint.columns.description') }}</span>
      </div>
      <template v-for="row in rows" :key="row.key">
        <div v-if="row.group" class="sft-group" :style="{ paddingLeft: `${row.level * 16 + 8}px` }">
          <span class="sft-group-label">{{ row.group.label }}</span>
          <span v-if="row.group.hint" class="sft-group-hint">{{ row.group.hint }}</span>
        </div>
        <div
          v-else-if="row.node"
          class="sft-row"
          :class="{ 'is-muted': row.node.kind === 'recursive' || row.node.kind === 'unresolvable', 'is-branch': !!row.displayName }"
          :style="{ paddingLeft: `${row.level * 16 + 8}px` }"
        >
          <span class="sft-cell sft-name">
            <span v-if="row.expandable" class="sft-toggle" :class="{ open: row.expanded }" @click="toggle(row.node.path)">
              <el-icon><ArrowRight /></el-icon>
            </span>
            <span v-else class="sft-toggle-placeholder" />
            <span class="sft-name-text" :title="row.displayName ? `${row.displayName} · ${row.node.name}` : row.node.name">
              {{ row.displayName ? `${row.displayName} · ${typeText(row.node)}` : row.node.name }}
            </span>
          </span>
          <span class="sft-cell sft-type">
            <code :class="{ 'is-warn': row.node.kind === 'recursive' || row.node.kind === 'unresolvable' }" :title="typeText(row.node)">{{ typeText(row.node) }}</code>
          </span>
          <span class="sft-cell sft-req" :class="{ on: row.node.required === true }">
            <span v-if="compact" class="sft-k">{{ t('endpoint.columns.required') }}</span>{{ requiredText(row.node) }}
          </span>
          <span class="sft-cell sft-null" :class="{ on: row.node.nullable === true }">
            <span v-if="compact" class="sft-k">{{ t('endpoint.columns.nullable') }}</span>{{ nullableText(row.node) }}
          </span>
          <span class="sft-cell sft-default">
            <span v-if="compact" class="sft-k">{{ t('endpoint.columns.default') }}</span>
            <code v-if="row.node.default.has" :title="defaultText(row.node)">{{ defaultText(row.node) }}</code>
            <template v-else>—</template>
          </span>
          <span class="sft-cell sft-desc">
            <span v-if="row.node.description" class="sft-desc-text" :title="row.node.description">{{ row.node.description }}</span>
            <span v-for="(tag, i) in tagItems(row.node)" :key="i" class="sft-tag" :class="tag.tone" :title="tag.raw || tagText(tag)">
              <el-icon v-if="tag.tone === 'warn' && (row.node.kind === 'recursive' || row.node.kind === 'unresolvable')" class="sft-tag-icon"><Warning /></el-icon>{{ tagText(tag) }}
            </span>
          </span>
        </div>
      </template>
    </template>
  </div>
</template>
