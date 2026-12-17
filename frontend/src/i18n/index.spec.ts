// @vitest-environment happy-dom
/**
 * i18n 基础设施：
 * - 语言偏好经实例级 localStorage（ui-locale）持久化，同源多实例隔离；手动切换才写入；
 * - <html lang> 跟随语言；消息资源两套语言键完全一致、均可翻译且消息语法可编译。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import {
  LOCALE_STORAGE_KEY,
  currentLocale,
  i18n,
  installI18n,
  readSavedLocale,
  setLocale,
  translate,
  useI18n,
  type MessageKey
} from './index'
import { messages } from './messages'
import { LOCALES } from './locale'
import { instanceStorageKey } from '@/store/instanceStorage'

const A = 'http://h:8000/api-reference/'
const B = 'http://h:8000/internal/tools/docs/'

function use(url: string): void {
  ;(window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(url)
}

/** 收集全部叶子键（点路径）及其消息文本 */
function leaves(obj: Record<string, unknown>, prefix = ''): { key: string; text: string }[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k
    return typeof v === 'string' ? [{ key: path, text: v }] : leaves(v as Record<string, unknown>, path)
  })
}

function leafKeys(obj: Record<string, unknown>): string[] {
  return leaves(obj).map((l) => l.key)
}

describe('语言偏好持久化与实例隔离', () => {
  beforeEach(() => {
    localStorage.clear()
    use(A)
    setLocale('zh-CN', { persist: false })
  })

  it('手动切换写入当前实例的 ui-locale，可读回；persist=false 不写入', () => {
    expect(readSavedLocale()).toBeNull()
    setLocale('en-US')
    expect(instanceStorageKey(LOCALE_STORAGE_KEY)).toBe('yaodoc:http://h:8000/api-reference/:ui-locale')
    expect(localStorage.getItem(instanceStorageKey(LOCALE_STORAGE_KEY))).toBe('en-US')
    expect(readSavedLocale()).toBe('en-US')
    setLocale('zh-CN', { persist: false })
    expect(currentLocale()).toBe('zh-CN')
    expect(readSavedLocale()).toBe('en-US') // 存储未被临时切换覆盖
  })

  it('存储中的非法值视为未保存', () => {
    localStorage.setItem(instanceStorageKey(LOCALE_STORAGE_KEY), 'fr-FR')
    expect(readSavedLocale()).toBeNull()
    localStorage.setItem(instanceStorageKey(LOCALE_STORAGE_KEY), 'zh')
    expect(readSavedLocale()).toBeNull()
  })

  it('多实例隔离：实例 A 保存 English，实例 B 不受影响', () => {
    use(A)
    setLocale('en-US')
    use(B)
    expect(readSavedLocale()).toBeNull()
    setLocale('zh-CN')
    expect(localStorage.getItem(instanceStorageKey(LOCALE_STORAGE_KEY))).toBe('zh-CN')
    use(A)
    expect(readSavedLocale()).toBe('en-US')
    // 两个实例的键互不覆盖
    const keys = Object.keys(localStorage).filter((k) => k.endsWith(':ui-locale'))
    expect(keys).toHaveLength(2)
  })

  it('语言状态唯一来源为 vue-i18n：useI18n().locale 与 currentLocale 同步', async () => {
    const { locale } = useI18n()
    expect(locale.value).toBe('zh-CN')
    i18n.global.locale.value = 'en-US'
    await nextTick()
    expect(locale.value).toBe('en-US')
    expect(currentLocale()).toBe('en-US')
  })
})

describe('<html lang> 同步', () => {
  beforeEach(() => {
    use(A)
    setLocale('zh-CN', { persist: false })
  })

  it('setLocale 立即同步 document.documentElement.lang', () => {
    expect(document.documentElement.lang).toBe('zh-CN')
    setLocale('en-US', { persist: false })
    expect(document.documentElement.lang).toBe('en-US')
  })

  it('installI18n 安装插件并跟随任何 locale 变化（包括直接修改 i18n.global.locale）', async () => {
    const app = createApp(defineComponent({ render: () => h('div') }))
    installI18n(app)
    expect(document.documentElement.lang).toBe('zh-CN')
    i18n.global.locale.value = 'en-US'
    await nextTick()
    expect(document.documentElement.lang).toBe('en-US')
    setLocale('zh-CN', { persist: false })
    expect(document.documentElement.lang).toBe('zh-CN')
  })
})

describe('消息资源', () => {
  beforeEach(() => {
    use(A)
    setLocale('zh-CN', { persist: false })
  })

  it('两套语言的键完全一致（不依赖运行时 fallback 掩盖缺失）', () => {
    const zh = leafKeys(messages['zh-CN']).sort()
    const en = leafKeys(messages['en-US']).sort()
    expect(zh.length).toBeGreaterThan(0)
    expect(en).toEqual(zh)
    expect(new Set(zh).size).toBe(zh.length) // 无重复键
  })

  it.each(LOCALES.map((l) => [l.code, l] as const))('%s：全部键均可翻译，命名占位符齐全，且消息语法可编译', (code) => {
    setLocale(code, { persist: false })
    for (const { key, text } of leaves(messages[code])) {
      // 按消息中的 {name} 占位符提供同名参数，验证插值完整
      const params = Object.fromEntries([...text.matchAll(/\{(\w+)\}/g)].map((m) => [m[1], `<${m[1]}>`]))
      const result = translate(key as MessageKey, params)
      expect(result, key).not.toBe(key)
      expect(result.trim().length, key).toBeGreaterThan(0)
      expect(result, key).not.toMatch(/\{\w+\}/)
    }
  })

  it('命名参数插值按语言生效', () => {
    expect(translate('layout.exportAll', { format: 'PDF' })).toBe('导出全部文档 (PDF)')
    setLocale('en-US', { persist: false })
    expect(translate('layout.exportAll', { format: 'PDF' })).toBe('Export all docs (PDF)')
    expect(translate('errors.http', { status: 503 })).toBe('Request failed (HTTP 503)')
  })

  it('语言切换后 computed 内的翻译重新求值', async () => {
    let locale = ''
    const Comp = defineComponent({
      setup() {
        const { t, locale: l } = useI18n()
        locale = l.value
        return () => h('span', t('common.home'))
      }
    })
    const el = document.createElement('div')
    const app = createApp(Comp)
    installI18n(app)
    app.mount(el)
    expect(el.textContent).toBe('主页')
    setLocale('en-US', { persist: false })
    await nextTick()
    expect(el.textContent).toBe('Home')
    expect(locale).toBe('zh-CN')
    app.unmount()
  })
})
