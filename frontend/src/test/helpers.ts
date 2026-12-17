// 组件测试公共辅助：统一安装 Element Plus + Pinia + i18n（全局单例），并把语言固定为 zh-CN，
// 使既有中文文案断言保持有效；需要英文场景的用例再显式切换到 en-US。
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import { i18n, setLocale, type LocaleCode } from '@/i18n'

export function appPlugins(pinia = createPinia()) {
  return { plugins: [ElementPlus, pinia, i18n] }
}

/** 固定测试语言（不写入存储，避免影响实例级存储断言） */
export function useLocale(locale: LocaleCode = 'zh-CN'): void {
  setLocale(locale, { persist: false })
}
