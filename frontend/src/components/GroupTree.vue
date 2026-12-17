<script setup lang="ts">
import { ref, computed } from 'vue'
import { ArrowRight, Setting, Document } from '@element-plus/icons-vue'
import { useDocStore } from '@/store/doc'
import { groupDisplayName, useI18n } from '@/i18n'
import MethodBadge from './MethodBadge.vue'

const store = useDocStore()
const { t } = useI18n()
// 「文档管理」默认收起（与接口分组一致）；点击标题 / 箭头切换，状态随组件实例保留（切换标签页不重置）
const docMgmtOpen = ref(false)

// 自定义文档页入口（来自 config.custom_docs）
const customDocs = computed(() => store.customDocs)

interface TreeNode {
  /** 稳定的分组标识（TagGroup.id）：展开态与 store 操作以此为准，不随语言变化 */
  id: string
  name: string
  /** 显示文案：仅工具自动生成的未分组按当前语言翻译，业务分组名原样显示 */
  label: string
  isGroup: boolean
  isEndpoint: boolean
  endpointId?: string
  count?: number
  method?: string
  summary?: string
  path?: string
  children?: TreeNode[]
}

// 把分组 → 接口 的扁平结构转成 el-tree 的层级数据（节点 key 即分组稳定标识）
const treeData = computed<TreeNode[]>(() =>
  store.filteredGroups.map((g) => ({
    key: g.id,
    id: g.id,
    name: g.name,
    label: groupDisplayName(g),
    isGroup: true,
    isEndpoint: false,
    count: g.endpoints.length,
    children: g.endpoints.map((ep) => ({
      key: ep.id,
      id: ep.id,
      name: ep.id,
      label: ep.summary || ep.path,
      isGroup: false,
      isEndpoint: true,
      endpointId: ep.id,
      method: ep.method,
      summary: ep.summary,
      path: ep.path
    }))
  }))
)

// 展开态以 store.expandedTags（分组稳定标识）为准；搜索时强制全展开。
// el-tree 的 default-expanded-keys 只会「展开」不会「收起」，离开搜索时若不重建，
// 因搜索而展开的分组会残留；因此按搜索态切换 key 让树在进出搜索时重新挂载一次，
// 回到「仅用户手动展开的分组展开」的状态（当前接口高亮由 current-node-key 自动恢复）。
const treeKey = computed(() => (store.isSearching ? 'search' : 'browse'))
const expandedKeys = computed<string[]>(() =>
  store.isSearching ? store.filteredGroups.map((g) => g.id) : Array.from(store.expandedTags)
)

function onNodeClick(data: any): void {
  const n = data as TreeNode
  // 分组的展开/收起由 el-tree 的 expand-on-click-node 原生处理（点击标题或箭头均可），
  // 这里只负责接口节点：打开或切换对应接口标签页
  if (n.isEndpoint && n.endpointId) store.openEndpoint(n.endpointId)
}
function onExpand(data: any): void {
  const n = data as TreeNode
  if (n.isGroup && !store.isSearching && !store.expandedTags.has(n.id)) {
    store.toggleGroup(n.id)
  }
}
function onCollapse(data: any): void {
  const n = data as TreeNode
  if (n.isGroup && !store.isSearching && store.expandedTags.has(n.id)) {
    store.toggleGroup(n.id)
  }
}
</script>

<template>
  <div class="group-tree">
    <div class="tree-title">{{ t('group.title') }}</div>

    <!-- 文档管理：全局参数等集中入口 -->
    <div class="tree-mgmt">
      <div class="group-head" @click="docMgmtOpen = !docMgmtOpen">
        <el-icon class="caret" :class="{ open: docMgmtOpen }">
          <ArrowRight />
        </el-icon>
        <span class="group-name">{{ t('group.management') }}</span>
      </div>
      <div v-show="docMgmtOpen" class="group-children">
        <div
          class="mgmt-node"
          :class="{ active: store.isGlobalParamsActive }"
          @click="store.openGlobalParams()"
        >
          <el-icon class="mgmt-icon"><Setting /></el-icon>
          <span class="mgmt-label">{{ t('group.globalParams') }}</span>
        </div>
        <div
          v-for="(cd, i) in customDocs"
          :key="`custom-${i}`"
          class="mgmt-node"
          :class="{ active: store.activeTabId === `__custom__${i}` }"
          :title="cd.name"
          @click="store.openCustomDoc(i)"
        >
          <el-icon class="mgmt-icon"><Document /></el-icon>
          <span class="mgmt-label">{{ cd.name }}</span>
        </div>
      </div>
    </div>

    <el-tree
      :key="treeKey"
      class="ep-tree"
      :data="treeData"
      node-key="key"
      :expand-on-click-node="true"
      :highlight-current="true"
      :current-node-key="store.activeEndpoint?.id"
      :default-expanded-keys="expandedKeys"
      @node-click="onNodeClick"
      @node-expand="onExpand"
      @node-collapse="onCollapse"
    >
      <template #default="{ data }">
        <div
          class="tree-node"
          :class="{ 'is-group': data.isGroup, 'is-endpoint': data.isEndpoint }"
        >
          <template v-if="data.isGroup">
            <span class="group-label" :title="data.label">{{ data.label }}</span>
            <span class="group-count">{{ data.count }}</span>
          </template>
          <template v-else>
            <MethodBadge :method="data.method" class="node-badge" />
            <div class="node-text">
              <div class="node-summary">{{ data.summary || data.path }}</div>
              <div class="node-path">{{ data.path }}</div>
            </div>
          </template>
        </div>
      </template>
    </el-tree>

    <el-empty v-if="!store.filteredGroups.length" :description="t('group.noMatch')" :image-size="60" />
  </div>
</template>

<style scoped>
.group-tree {
  padding: 12px 8px;
}
.tree-title {
  font-size: 12px;
  color: var(--yaodoc-muted);
  padding: 4px 12px 8px;
  letter-spacing: 1px;
}
.tree-mgmt {
  margin-bottom: 4px;
}
.group-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 9px 10px;
  border-radius: var(--yaodoc-radius-sm);
  cursor: pointer;
  color: var(--yaodoc-text);
  font-weight: 600;
  transition: background 0.15s;
}
.group-head:hover {
  background: var(--yaodoc-primary-soft2);
}
.caret {
  flex: none;
  color: var(--yaodoc-muted);
  transition: transform 0.18s ease, color 0.15s ease;
}
.caret.open {
  transform: rotate(90deg);
  color: var(--el-color-primary);
}
.group-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.group-children {
  padding-left: 4px;
}
.mgmt-node {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px 8px 16px;
  border-radius: var(--yaodoc-radius-sm);
  cursor: pointer;
  color: var(--yaodoc-subtext);
  transition: background 0.15s, color 0.15s;
}
.mgmt-node:hover {
  background: var(--yaodoc-primary-soft2);
}
.mgmt-node.active {
  background: var(--yaodoc-primary-soft);
  color: var(--el-color-primary);
}
.mgmt-icon {
  flex: none;
  font-size: 15px;
}
.mgmt-label {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* el-tree 节点内容样式（覆盖默认 hover / 选中色，统一到主题令牌） */
.ep-tree {
  --el-tree-node-hover-bg-color: var(--yaodoc-primary-soft2);
  background: transparent;
}
.ep-tree :deep(.el-tree-node__content) {
  height: auto;
  padding: 6px 8px;
  border-radius: var(--yaodoc-radius-sm);
}
.ep-tree :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--yaodoc-primary-soft);
}
.tree-node {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.group-label {
  flex: 1;
  font-weight: 600;
  color: var(--yaodoc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.group-count {
  flex: none;
  margin-left: 8px;
  font-size: 12px;
  color: var(--yaodoc-muted);
  background: var(--yaodoc-bg);
  border-radius: 10px;
  padding: 0 8px;
  min-width: 22px;
  text-align: center;
}
.node-badge {
  flex: none;
}
.node-text {
  flex: 1;
  min-width: 0;
}
.node-summary {
  font-size: 13px;
  line-height: 1.4;
  color: var(--yaodoc-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.node-path {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 11.5px;
  color: var(--yaodoc-muted);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ep-tree :deep(.el-tree-node.is-current) .node-summary {
  color: var(--el-color-primary);
}
.ep-tree :deep(.el-tree-node.is-current) .node-path {
  color: var(--el-color-primary);
  opacity: 0.85;
}
</style>
