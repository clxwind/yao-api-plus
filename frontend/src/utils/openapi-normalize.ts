import type {
  OpenAPISpec,
  DocConfig,
  TagGroup,
  HttpMethod,
  OperationObject,
  PathItemObject,
  TagObject
} from '@/types/openapi'

// 将原始 OpenAPI spec 规整为「分组 → 接口」的视图模型。
// 职责单一、纯函数、易测试，与 UI 解耦。

const METHOD_ORDER: HttpMethod[] = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'trace'
]

/**
 * 分组身份（TagGroup.id）与显示名（TagGroup.name）分离：
 * - 业务分组（接口显式声明的 tags）：id = `tag:{name}`，name 原样保留，永不翻译；
 * - 工具自动生成的「未分组」（接口未声明 tags）：id 固定为 AUTO_GROUP_ID，name 沿用历史默认值 `(未分组)`。
 * 两者前缀不同，即使用户显式声明了名为 `(未分组)` 的 tag，也不会合并、碰撞或被误翻译。
 * 展开态（expandedTags）、树节点 key、表格 row-key 均以 id 为准；只有自动分组在显示 / 导出时翻译。
 */
export const UNGROUPED = '(未分组)'

/** 自动分组的稳定标识 */
export const AUTO_GROUP_ID = 'auto:ungrouped'

/** 业务分组的稳定标识 */
export function tagGroupId(name: string): string {
  return `tag:${name}`
}

// 读取接口的扩展排序键：优先 x-yao-api-order（YaoDoc 保留的既有扩展键），兼容标准 x-order。
function readOrder(obj: unknown): number | undefined {
  const o = obj as unknown as Record<string, unknown>
  const v = o['x-yao-api-order'] ?? o['x-order']
  return typeof v === 'number' ? v : undefined
}

export function normalizeSpec(spec: OpenAPISpec, config: DocConfig = {}): TagGroup[] {
  const tagOrder = config.group_order ?? []

  // 收集 tag 元信息（描述 / 排序），来自 spec.tags。
  // 优先 x-yao-api-order（YaoDoc 保留的既有扩展键），兼容标准 x-order。
  const tagMeta = new Map<string, { description?: string; order: number }>()
  ;(spec.tags ?? []).forEach((t: TagObject, i: number) => {
    tagMeta.set(t.name, { description: t.description, order: readOrder(t) ?? i })
  })

  const groupsMap = new Map<string, TagGroup>()

  const ensureGroup = (name: string, synthetic: boolean): TagGroup => {
    const id = synthetic ? AUTO_GROUP_ID : tagGroupId(name)
    let group = groupsMap.get(id)
    if (!group) {
      // 自动分组不继承 spec.tags 中同名 tag 的描述 / 排序（那是业务分组的信息）
      const meta = synthetic ? undefined : tagMeta.get(name)
      group = {
        id,
        name,
        synthetic: synthetic || undefined,
        description: meta?.description,
        order: meta?.order ?? Number.MAX_SAFE_INTEGER,
        endpoints: []
      }
      groupsMap.set(id, group)
    }
    return group
  }

  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    const item = pathItem as PathItemObject
    for (const method of METHOD_ORDER) {
      const op = item[method] as OperationObject | undefined
      if (!op) continue

      const declared = op.tags && op.tags.length ? op.tags : null
      const tags = declared ?? [UNGROUPED]
      for (const tag of tags) {
        ensureGroup(tag, !declared).endpoints.push({
          id: `${method.toUpperCase()} ${path}`,
          method,
          path,
          summary: op.summary ?? '',
          description: op.description,
          operation: op,
          tag,
          deprecated: op.deprecated,
          // 优先 x-yao-api-order（YaoDoc 保留的既有扩展键），兼容标准 x-order
          order: readOrder(op) ?? Number.MAX_SAFE_INTEGER
        })
      }
    }
  }

  const groups = Array.from(groupsMap.values())

  // 组内接口排序：x-order 优先，其次按路径
  groups.forEach((g) =>
    g.endpoints.sort((a, b) => a.order - b.order || a.path.localeCompare(b.path))
  )

  // 组排序：group_order 配置优先，其次 tag 元信息 order，最后按名称。
  // group_order 兼容规则：条目按名称匹配业务分组；仅当不存在同名业务分组时才作用于自动分组
  //（同时存在显式声明的 `(未分组)` tag 时，条目只对该业务分组生效，自动分组回落到默认顺序）。
  const explicitNames = new Set(groups.filter((g) => !g.synthetic).map((g) => g.name))
  const orderIndexOf = (g: TagGroup): number =>
    g.synthetic && explicitNames.has(g.name) ? -1 : tagOrder.indexOf(g.name)
  groups.sort((a, b) => {
    const ia = orderIndexOf(a)
    const ib = orderIndexOf(b)
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? Number.MAX_SAFE_INTEGER : ia) - (ib === -1 ? Number.MAX_SAFE_INTEGER : ib)
    }
    return a.order - b.order || a.name.localeCompare(b.name)
  })

  return groups
}
