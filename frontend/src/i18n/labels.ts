// 渲染时翻译的显示名辅助：只翻译 YaoDoc 自身生成的标识，业务内容原样返回。
import { isUngrouped } from '@/utils/openapi-normalize'
import { translate } from './index'

/** 分组显示名：工具生成的「(未分组)」按当前语言显示，业务分组名保持原样 */
export function groupDisplayName(name: string): string {
  return isUngrouped(name) ? translate('group.ungrouped') : name
}
