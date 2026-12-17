// 语言识别（纯函数，不触碰浏览器全局，便于单测）。
//
// 规则：
// 1. 已保存的合法偏好优先（由 resolveInitialLocale 的 stored 入参表达）；
// 2. 否则按顺序遍历候选语言标签（navigator.languages，最后回退 navigator.language），
//    取首个可映射的语言；
// 3. zh 系列（含 zh-TW / zh-HK 等）统一映射为 zh-CN，en 系列映射为 en-US；
// 4. 无匹配时使用 en-US。
// 自动识别结果不写入存储，用户手动切换时才持久化（见 index.ts 的 setLocale）。

export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]

/** 无匹配时的默认语言 */
export const DEFAULT_LOCALE: LocaleCode = 'en-US'

/** 运行时缺键回退语言（消息键由类型保证一致，不得依赖回退掩盖缺失翻译） */
export const FALLBACK_LOCALE: LocaleCode = 'en-US'

/** 语言切换入口的选项：固定使用语言自身名称，不参与翻译 */
export const LOCALES: ReadonlyArray<{ code: LocaleCode; nativeName: string }> = [
  { code: 'zh-CN', nativeName: '简体中文' },
  { code: 'en-US', nativeName: 'English' }
]

export function isLocaleCode(value: unknown): value is LocaleCode {
  return value === 'zh-CN' || value === 'en-US'
}

/** 单个 BCP 47 语言标签 → 受支持的语言；无法映射返回 null（大小写与 `-` / `_` 分隔符不敏感） */
export function matchLocale(tag: string): LocaleCode | null {
  const base = tag.trim().toLowerCase().split(/[-_]/)[0]
  if (base === 'zh') return 'zh-CN'
  if (base === 'en') return 'en-US'
  return null
}

/** 按顺序遍历候选标签，返回首个可映射的语言；全部不匹配时回退默认语言 */
export function detectLocale(candidates: readonly string[]): LocaleCode {
  for (const tag of candidates) {
    const matched = matchLocale(tag)
    if (matched) return matched
  }
  return DEFAULT_LOCALE
}

export interface LocaleDetectionInput {
  /** 实例级存储中保存的语言偏好（可能为 null 或非法值） */
  stored: string | null
  /** 浏览器偏好语言列表（navigator.languages） */
  languages: readonly string[]
  /** 浏览器首选语言（navigator.language），作为列表为空时的兜底 */
  language?: string
}

/** 启动时决定初始语言：合法的已保存偏好优先，否则按浏览器语言自动识别 */
export function resolveInitialLocale(input: LocaleDetectionInput): LocaleCode {
  if (isLocaleCode(input.stored)) return input.stored
  return detectLocale([...input.languages, ...(input.language ? [input.language] : [])])
}
