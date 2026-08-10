// 复刻 frontend/src/utils/openapi-normalize.ts 的排序逻辑，对真实 openapi.json 验证顺序。
import { readFileSync } from 'node:fs'

const spec = JSON.parse(readFileSync(new URL('./openapi_live.json', import.meta.url), 'utf8'))

const METHOD_ORDER = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace']
const UNGROUPED = '(未分组)'

function readOrder(obj) {
  const o = obj
  const v = o['x-yao-order'] ?? o['x-order']
  return typeof v === 'number' ? v : undefined
}

function normalizeSpec(spec, config = {}) {
  const tagOrder = config.group_order ?? []
  const tagMeta = new Map()
  ;(spec.tags ?? []).forEach((t, i) => {
    tagMeta.set(t.name, { description: t.description, order: readOrder(t) ?? i })
  })
  const groupsMap = new Map()
  const ensureGroup = (name) => {
    let group = groupsMap.get(name)
    if (!group) {
      const meta = tagMeta.get(name)
      group = { name, description: meta?.description, order: meta?.order ?? Number.MAX_SAFE_INTEGER, endpoints: [] }
      groupsMap.set(name, group)
    }
    return group
  }
  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    for (const method of METHOD_ORDER) {
      const op = pathItem[method]
      if (!op) continue
      const tags = op.tags && op.tags.length ? op.tags : [UNGROUPED]
      for (const tag of tags) {
        ensureGroup(tag).endpoints.push({
          method, path,
          summary: op.summary ?? '',
          order: readOrder(op) ?? Number.MAX_SAFE_INTEGER,
        })
      }
    }
  }
  const groups = Array.from(groupsMap.values())
  groups.forEach((g) => g.endpoints.sort((a, b) => a.order - b.order || a.path.localeCompare(b.path)))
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

const groups = normalizeSpec(spec, { group_order: ['订单', '支付', '用户'] })
for (const g of groups) {
  console.log(`\n[分组] ${g.name} (order=${g.order})`)
  for (const e of g.endpoints) {
    console.log(`   ${e.order}\t${e.method.toUpperCase()}\t${e.path}\t${e.summary}`)
  }
}
