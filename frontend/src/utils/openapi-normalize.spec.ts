/**
 * 分组身份（TagGroup.id）与显示名分离：
 * - 工具自动生成的未分组（接口未声明 tags）与用户显式声明的同名业务分组 `(未分组)` 互不合并、互不碰撞；
 * - 只有自动分组在显示 / 导出时翻译，业务分组名原样保留；
 * - group_order 按名称匹配的既有兼容语义不变，同名歧义时条目只对显式声明的业务分组生效。
 */
import { describe, expect, it } from 'vitest'
import { AUTO_GROUP_ID, UNGROUPED, normalizeSpec, tagGroupId } from './openapi-normalize'
import { groupDisplayName, setLocale } from '@/i18n'
import { buildFullMarkdown } from './export-md'
import { translatorFor } from '@/i18n'
import type { OpenAPISpec } from '@/types/openapi'

function specOf(paths: Record<string, Record<string, { tags?: string[]; summary?: string }>>, tags?: { name: string; description?: string }[]): OpenAPISpec {
  const out: OpenAPISpec = { openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {} }
  for (const [path, methods] of Object.entries(paths)) {
    const pathItem: Record<string, unknown> = {}
    out.paths[path] = pathItem as unknown as OpenAPISpec['paths'][string]
    for (const [method, op] of Object.entries(methods)) {
      pathItem[method] = { summary: op.summary, ...(op.tags ? { tags: op.tags } : {}) }
    }
  }
  if (tags) out.tags = tags
  return out
}

const explicitUngroupedSpec = specOf(
  {
    '/explicit': { get: { tags: [UNGROUPED], summary: '显式同名分组' } },
    '/auto': { get: { summary: '未声明 tags' } }
  },
  [{ name: UNGROUPED, description: '业务方声明的分组描述' }]
)

describe('normalizeSpec · 分组稳定标识', () => {
  it('仅存在无 tags 的接口：生成自动分组，id 为 AUTO_GROUP_ID，名称沿用历史默认值', () => {
    const groups = normalizeSpec(specOf({ '/a': { get: { summary: 'A' } } }), {})
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ id: AUTO_GROUP_ID, name: UNGROUPED, synthetic: true })
    expect(groups[0].endpoints.map((e) => e.path)).toEqual(['/a'])
  })

  it('仅存在显式声明的同名业务分组 `(未分组)`：不标记 synthetic、不翻译、继承 spec.tags 的描述', () => {
    const groups = normalizeSpec(specOf({ '/explicit': { get: { tags: [UNGROUPED] } } }, [{ name: UNGROUPED, description: '业务方声明的分组描述' }]), {})
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ id: tagGroupId(UNGROUPED), name: UNGROUPED, description: '业务方声明的分组描述' })
    expect(groups[0].synthetic).toBeUndefined()
    setLocale('en-US', { persist: false })
    expect(groupDisplayName(groups[0])).toBe('(未分组)') // 业务分组名原样，不翻译
    setLocale('zh-CN', { persist: false })
  })

  it('两种分组同时存在：id 不同、接口不合并；仅自动分组翻译', () => {
    const groups = normalizeSpec(explicitUngroupedSpec, {})
    expect(groups).toHaveLength(2)
    const auto = groups.find((g) => g.synthetic)!
    const explicit = groups.find((g) => !g.synthetic)!
    expect(auto.id).not.toBe(explicit.id)
    expect(auto.endpoints.map((e) => e.path)).toEqual(['/auto'])
    expect(explicit.endpoints.map((e) => e.path)).toEqual(['/explicit'])
    expect(explicit.description).toBe('业务方声明的分组描述')
    expect(auto.description).toBeUndefined() // 自动分组不继承同名业务 tag 的描述
    setLocale('zh-CN', { persist: false })
    expect(groups.map(groupDisplayName)).toEqual(['(未分组)', '(未分组)'])
    setLocale('en-US', { persist: false })
    expect(groups.map(groupDisplayName)).toEqual(['(未分组)', '(Ungrouped)']) // 业务名原样，自动分组翻译
    setLocale('zh-CN', { persist: false })
  })

  it('group_order 兼容：条目按名称匹配；仅无同名业务分组时作用于自动分组，同名歧义时只对显式分组生效', () => {
    // 仅自动分组：沿用历史行为，`(未分组)` 可用于排序
    const autoOnly = normalizeSpec(specOf({ '/a': { get: {} }, '/b': { get: { tags: ['订单'] } }, '/c': { get: { tags: ['用户'] } } }), { group_order: [UNGROUPED, '用户', '订单'] })
    expect(autoOnly.map((g) => g.name)).toEqual([UNGROUPED, '用户', '订单'])
    // 同名歧义：条目只对显式声明的业务分组生效，自动分组回落到默认顺序（在最后）
    const both = normalizeSpec(explicitUngroupedSpec, { group_order: [UNGROUPED] })
    expect(both.map((g) => g.id)).toEqual([tagGroupId(UNGROUPED), AUTO_GROUP_ID])
    // 既有语义：普通业务分组排序不变
    const plain = normalizeSpec(specOf({ '/b': { get: { tags: ['订单'] } }, '/c': { get: { tags: ['用户'] } } }), { group_order: ['订单', '用户'] })
    expect(plain.map((g) => g.name)).toEqual(['订单', '用户'])
  })

  it('导出内容：自动分组标题按导出语言翻译，显式同名业务分组名原样', () => {
    const groups = normalizeSpec(explicitUngroupedSpec, {})
    const en = buildFullMarkdown(groups, explicitUngroupedSpec, {}, translatorFor('en-US'))
    const zh = buildFullMarkdown(groups, explicitUngroupedSpec, {}, translatorFor('zh-CN'))
    expect(en).toContain('## (Ungrouped)')
    expect(en.match(/^## \(未分组\)$/m)).not.toBeNull() // 业务分组名未被翻译
    expect(zh.match(/^## \(未分组\)$/gm)).toHaveLength(2)
    expect(zh).not.toContain('## (Ungrouped)')
  })
})
