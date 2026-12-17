// Element Plus 内置文案（空表、无数据、MessageBox 按钮等）与应用语言同步。
//
// - 仅按需深路径导入 zh-cn / en 两个语言包（不引入 element-plus/es/locale 索引，避免打入 70+ 语言）；
// - 通过根级单个 <el-config-provider :locale> 提供语言：命令式 API（ElMessageBox / ElMessage）
//   回退到首个挂载的 ConfigProvider 的全局配置，因此 provider 必须位于应用根且只有一个。
import { computed, type ComputedRef } from 'vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import en from 'element-plus/es/locale/lang/en'
import { useI18n, type LocaleCode } from './index'

type Language = typeof zhCn

const EP_LOCALES: Record<LocaleCode, Language> = { 'zh-CN': zhCn, 'en-US': en }

/** 跟随应用语言的 Element Plus 语言包 */
export function useEpLocale(): ComputedRef<Language> {
  const { locale } = useI18n()
  return computed(() => EP_LOCALES[locale.value])
}
