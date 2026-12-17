// @vitest-environment happy-dom
/**
 * LanguageSwitcher：入口显示语言自身名称（简体中文 / English，不翻译），
 * 选择后立即切换并持久化；主布局与登录页共用。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import { appPlugins, useLocale } from '@/test/helpers'
import { LOCALE_STORAGE_KEY, currentLocale } from '@/i18n'
import { instanceStorageKey } from '@/store/instanceStorage'

function mountSwitcher() {
  return mount(LanguageSwitcher, { attachTo: document.body, global: appPlugins() })
}

describe('LanguageSwitcher', () => {
  beforeEach(() => {
    localStorage.clear()
    useLocale('zh-CN')
  })

  it('显示当前语言自身名称，选项固定为 简体中文 / English', () => {
    const w = mountSwitcher()
    expect(w.find('.locale-name').text()).toBe('简体中文')
    expect(w.find('[data-testid="locale-trigger"]').attributes('title')).toBe('语言')
    const items = w.findAllComponents({ name: 'ElDropdownItem' })
    expect(items.map((i) => i.text())).toEqual(['简体中文', 'English'])
    w.unmount()
  })

  it('选择 English：立即切换并写入实例级存储；选择当前语言不重复写入', async () => {
    const w = mountSwitcher()
    await w.find('[data-testid="locale-trigger"]').trigger('click')
    await flushPromises()
    const option = document.body.querySelector('[data-testid="locale-option-en-US"]') as HTMLElement | null
    expect(option, '下拉菜单应已渲染').not.toBeNull()
    option!.click()
    await flushPromises()
    expect(currentLocale()).toBe('en-US')
    expect(localStorage.getItem(instanceStorageKey(LOCALE_STORAGE_KEY))).toBe('en-US')
    expect(w.find('.locale-name').text()).toBe('English')
    expect(document.documentElement.lang).toBe('en-US')

    localStorage.removeItem(instanceStorageKey(LOCALE_STORAGE_KEY))
    await w.find('[data-testid="locale-trigger"]').trigger('click')
    await flushPromises()
    const same = document.body.querySelector('[data-testid="locale-option-en-US"]') as HTMLElement | null
    same!.click()
    await nextTick()
    expect(localStorage.getItem(instanceStorageKey(LOCALE_STORAGE_KEY))).toBeNull()
    w.unmount()
  })
})
