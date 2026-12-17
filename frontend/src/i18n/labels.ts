// 渲染时翻译的显示辅助：只翻译 YaoDoc 自身生成的标识 / 结构化描述，业务内容原样返回。
// 这些函数在模板或 computed 中调用时会随语言切换重新求值；不要在模块加载或解析阶段调用并缓存结果。
import type { ConstraintItem, ConstraintKind } from '@/utils/schema-parse'
import type { BaseUrlSource } from '@/utils/baseUrl'
import type { TagGroup } from '@/types/openapi'
import { translate, type MessageDescriptor, type MessageKey } from './index'

/** 分组显示名：只翻译工具自动生成的未分组（synthetic），业务分组名（即便恰好叫「(未分组)」）原样显示 */
export function groupDisplayName(group: Pick<TagGroup, 'name' | 'synthetic'>): string {
  return group.synthetic ? translate('group.ungrouped') : group.name
}

/** Base URL 来源名称（手动设置 / 接口级 servers / … ） */
export function baseUrlSourceLabel(source: BaseUrlSource): string {
  return translate(`baseUrl.source.${source}`)
}

/** 约束项文本：按 constraint.{kind} 翻译（数值范围 / 排他边界 / 原始关键字在中英文中为相同的符号文本） */
export function constraintLabel(item: ConstraintItem): string {
  return translate(`constraint.${item.kind}`, item.params)
}

/** 约束项对应的消息键（供测试校验每种约束类型都有翻译资源） */
export function constraintMessageKey(kind: ConstraintKind): MessageKey {
  return `constraint.${kind}`
}

/** 展示标签（说明列中的约束 / 文件 / 废弃 / 引用状态等），key 为消息键，params 为插值参数 */
export interface Tag {
  key: MessageKey
  params?: Record<string, unknown>
  /** tooltip 中展示的原始定义 */
  raw?: string
  tone?: 'plain' | 'info' | 'warn'
}

export function tagText(tag: Tag): string {
  return translate(tag.key, tag.params)
}

export function constraintTag(item: ConstraintItem): Tag {
  return { key: constraintMessageKey(item.kind), params: item.params, raw: item.raw }
}

/** 把描述符转为标签（供统一渲染） */
export function descriptorTag(descriptor: MessageDescriptor, tone: Tag['tone'] = 'plain', raw?: string): Tag {
  return { key: descriptor.key, params: descriptor.params, tone, raw }
}
