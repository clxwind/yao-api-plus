import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALES,
  SUPPORTED_LOCALES,
  detectLocale,
  isLocaleCode,
  matchLocale,
  resolveInitialLocale
} from './locale'

describe('语言识别 · matchLocale', () => {
  it('zh 系列映射为 zh-CN（大小写与分隔符不敏感）', () => {
    expect(matchLocale('zh')).toBe('zh-CN')
    expect(matchLocale('zh-CN')).toBe('zh-CN')
    expect(matchLocale('zh-cn')).toBe('zh-CN')
    expect(matchLocale('zh-TW')).toBe('zh-CN')
    expect(matchLocale('zh-Hant-HK')).toBe('zh-CN')
    expect(matchLocale('zh_Hans_CN')).toBe('zh-CN')
  })

  it('en 系列映射为 en-US', () => {
    expect(matchLocale('en')).toBe('en-US')
    expect(matchLocale('en-US')).toBe('en-US')
    expect(matchLocale('en-GB')).toBe('en-US')
    expect(matchLocale('en_US')).toBe('en-US')
  })

  it('其它语言与非法输入不匹配', () => {
    expect(matchLocale('fr')).toBeNull()
    expect(matchLocale('ja-JP')).toBeNull()
    expect(matchLocale('')).toBeNull()
    expect(matchLocale('   ')).toBeNull()
    expect(matchLocale('zhx')).toBeNull()
  })

  it('仅接受受支持的语言代码', () => {
    expect(isLocaleCode('zh-CN')).toBe(true)
    expect(isLocaleCode('en-US')).toBe(true)
    expect(isLocaleCode('zh')).toBe(false)
    expect(isLocaleCode('en')).toBe(false)
    expect(isLocaleCode(null)).toBe(false)
    expect(isLocaleCode(undefined)).toBe(false)
    expect(isLocaleCode('EN-US')).toBe(false)
  })
})

describe('语言识别 · detectLocale', () => {
  it('按顺序返回首个可映射的语言', () => {
    expect(detectLocale(['fr-FR', 'zh-CN', 'en-US'])).toBe('zh-CN')
    expect(detectLocale(['fr-FR', 'en-GB'])).toBe('en-US')
    expect(detectLocale(['de-DE', 'de', 'en'])).toBe('en-US')
  })

  it('无匹配或空列表时回退 en-US', () => {
    expect(detectLocale([])).toBe(DEFAULT_LOCALE)
    expect(detectLocale(['fr-FR', 'ja-JP'])).toBe('en-US')
    expect(DEFAULT_LOCALE).toBe('en-US')
    expect(FALLBACK_LOCALE).toBe('en-US')
  })
})

describe('语言识别 · resolveInitialLocale（启动规则）', () => {
  it('已保存的合法偏好优先于浏览器语言', () => {
    expect(resolveInitialLocale({ stored: 'en-US', languages: ['zh-CN'], language: 'zh-CN' })).toBe('en-US')
    expect(resolveInitialLocale({ stored: 'zh-CN', languages: ['en-US'], language: 'en-US' })).toBe('zh-CN')
  })

  it('非法存储值视为未保存，按浏览器语言识别', () => {
    for (const stored of ['zh', 'en', 'fr-FR', 'EN-US', '', 'zh-CN ', 'xx', 'null']) {
      expect(resolveInitialLocale({ stored, languages: ['zh-TW'], language: 'zh-TW' })).toBe('zh-CN')
    }
    expect(resolveInitialLocale({ stored: 'fr-FR', languages: ['en-GB'], language: 'en-GB' })).toBe('en-US')
  })

  it('无存储：遍历 navigator.languages，再回退 navigator.language，最后 en-US', () => {
    expect(resolveInitialLocale({ stored: null, languages: ['fr-FR', 'zh-HK'], language: 'fr-FR' })).toBe('zh-CN')
    expect(resolveInitialLocale({ stored: null, languages: [], language: 'en-AU' })).toBe('en-US')
    expect(resolveInitialLocale({ stored: null, languages: [], language: undefined })).toBe('en-US')
    expect(resolveInitialLocale({ stored: null, languages: ['ko-KR'], language: 'ko-KR' })).toBe('en-US')
  })

  it('受支持语言与切换入口选项一致，选项使用语言自身名称', () => {
    expect(SUPPORTED_LOCALES).toEqual(['zh-CN', 'en-US'])
    expect(LOCALES.map((l) => l.code)).toEqual([...SUPPORTED_LOCALES])
    expect(LOCALES.map((l) => l.nativeName)).toEqual(['简体中文', 'English'])
  })
})
