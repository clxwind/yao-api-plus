// YaoDoc 界面国际化（i18n）入口。
//
// - 唯一的语言状态来源是 vue-i18n 全局 composer 的 locale（i18n.global.locale）；
//   组件经 useI18n() 读取同一个全局作用域，Pinia 中不再保存语言状态，避免双向同步不一致。
// - 语言识别规则见 locale.ts；自动识别结果不写入存储，只有用户手动切换（setLocale）才持久化，
//   复用文档实例级存储（store/instanceStorage.ts，键 ui-locale），同源多实例互不干扰。
// - 消息资源随主包打包（无运行时请求），离线可用；vue-i18n 11 使用 JIT 消息编译，
//   不依赖 new Function / eval，现有 CSP（无 unsafe-eval）无需放宽。
// - 消息键由 MessageSchema 的对象结构推导（MessageKey）：写错键在 vue-tsc 阶段报错。
import { computed, watch, type App, type ComputedRef } from 'vue'
import { createI18n } from 'vue-i18n'
import { readLocal, writeLocal } from '@/store/instanceStorage'
import { messages, type MessageSchema } from './messages'
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  isLocaleCode,
  resolveInitialLocale,
  type LocaleCode
} from './locale'

export const LOCALE_STORAGE_KEY = 'ui-locale'

/** 实例级存储中的语言偏好：读取时不信任内容，非法值视为未保存 */
export function readSavedLocale(): string | null {
  const stored = readLocal(LOCALE_STORAGE_KEY)
  return isLocaleCode(stored) ? stored : null
}

function browserLanguages(): readonly string[] {
  return typeof navigator === 'undefined' ? [] : (navigator.languages ?? [])
}

function browserLanguage(): string | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.language
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: resolveInitialLocale({
    stored: readSavedLocale(),
    languages: browserLanguages(),
    language: browserLanguage()
  }),
  fallbackLocale: FALLBACK_LOCALE,
  messages
})

/** 由消息结构推导的键路径（如 'layout.exportAll'） */
type MessagePaths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : MessagePaths<T[K], `${Prefix}${K}.`>
}[keyof T & string]

export type MessageKey = MessagePaths<MessageSchema>

/** 翻译函数：键受限为 MessageKey，在响应式上下文（模板 / computed）中调用会随语言切换重新求值 */
export type Translate = (key: MessageKey, params?: Record<string, unknown>) => string

export interface MessageDescriptor {
  key: MessageKey
  params?: Record<string, unknown>
}

/** 非 Vue 模块（store / api / utils）使用的翻译函数：与组件共享同一全局实例 */
export const translate: Translate = (key, params) => (params ? i18n.global.t(key, params) : i18n.global.t(key))

/**
 * 固定语言的翻译函数：供导出等一次性生成流程在启动时锁定语言，
 * 避免异步生成过程中用户切换语言造成同一文档中英混排。
 */
export function translatorFor(locale: LocaleCode): Translate {
  return (key, params) => i18n.global.t(key, params ?? {}, { locale })
}

/** 把描述符翻译为文本（用于延迟到渲染时翻译的状态，如登录错误、加载失败原因） */
export function formatMessage(descriptor: MessageDescriptor | null | undefined): string {
  return descriptor ? translate(descriptor.key, descriptor.params) : ''
}

/** 当前语言（唯一的语言状态来源） */
export function currentLocale(): LocaleCode {
  const value = i18n.global.locale.value
  return isLocaleCode(value) ? value : DEFAULT_LOCALE
}

/** 同步 <html lang>，供辅助技术与字体选择使用 */
export function applyDocumentLocale(locale: LocaleCode): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}

/**
 * 切换语言：立即生效（无页面刷新），并持久化到当前文档实例。
 * persist=false 仅用于测试或临时切换，不写入存储。
 */
export function setLocale(locale: LocaleCode, options: { persist?: boolean } = {}): void {
  i18n.global.locale.value = locale
  applyDocumentLocale(locale)
  if (options.persist !== false) writeLocal(LOCALE_STORAGE_KEY, locale)
}

/** 应用启动时安装：注册插件、同步 html lang，并跟随任何 locale 变化 */
export function installI18n(app: App): void {
  app.use(i18n)
  applyDocumentLocale(currentLocale())
  watch(i18n.global.locale, (locale) => applyDocumentLocale(isLocaleCode(locale) ? locale : DEFAULT_LOCALE))
}

/** 组件内使用：全局作用域的翻译函数与只读语言状态 */
export function useI18n(): { t: Translate; locale: ComputedRef<LocaleCode> } {
  return { t: translate, locale: computed(currentLocale) }
}

export type { LocaleCode }
export { LOCALES, SUPPORTED_LOCALES, isLocaleCode } from './locale'
// 渲染时翻译的显示辅助（labels.ts 仅在函数体内使用 translate，循环引用安全）
export {
  baseUrlSourceLabel,
  constraintLabel,
  constraintMessageKey,
  constraintTag,
  descriptorTag,
  groupDisplayName,
  tagText,
  type Tag
} from './labels'
