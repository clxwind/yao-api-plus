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
 * 未标记 tags 的接口所归入的分组名。
 * 作为稳定的内部标识保留（expandedTags、树节点 key、group_order 匹配、导出标题均以其为准），
 * 界面显示时由 i18n 翻译（见 isUngrouped），不要把翻译后的文案写入分组名。
 */
export const UNGROUPED = '(未分组)'

export function isUngrouped(name: string | undefined): boolean {
  return name === UNGROUPED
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

  const ensureGroup = (name: string): TagGroup => {
    let group = groupsMap.get(name)
    if (!group) {
      const meta = tagMeta.get(name)
      group = {
        name,
        description: meta?.description,
        order: meta?.order ?? Number.MAX_SAFE_INTEGER,
        endpoints: []
      }
      groupsMap.set(name, group)
    }
    return group
  }

  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    const item = pathItem as PathItemObject
    for (const method of METHOD_ORDER) {
      const op = item[method] as OperationObject | undefined
      if (!op) continue

      const tags = op.tags && op.tags.length ? op.tags : [UNGROUPED]
      for (const tag of tags) {
        ensureGroup(tag).endpoints.push({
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

  // 组排序：group_order 配置优先，其次 tag 元信息 order，最后按名称
  groups.sort((a, b) => {
    const ia = tagOrder.indexOf(a.name)
    const ib = tagOrder.indexOf(b.name)
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? Number.MAX_SAFE_INTEGER : ia) - (ib === -1 ? Number.MAX_SAFE_INTEGER : ib)
    }
    return a.order - b.order || a.name.localeCompare(b.name)
  })

  return groups
}
