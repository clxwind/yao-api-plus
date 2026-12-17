// @vitest-environment happy-dom
/**
 * LoginView：登录页文案随语言切换；切换不重置已输入内容、不刷新页面；
 * 登录失败原因保存为消息描述符，按当前语言渲染。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import LoginView from './LoginView.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'
import { useDocStore } from '@/store/doc'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'

function mountLogin() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const doc = useDocStore()
  doc.authRequired = true
  doc.authed = false
  const wrapper = mount(LoginView, { attachTo: document.body, global: appPlugins(pinia) })
  return { wrapper, doc }
}

describe('LoginView · 界面语言', () => {
  beforeEach(() => {
    localStorage.clear()
    useLocale('zh-CN')
  })

  it('默认中文文案；登录页提供语言切换入口', () => {
    const { wrapper } = mountLogin()
    expect(wrapper.find('.login-brand-text').text()).toBe('API 文档')
    expect(wrapper.find('.login-sub').text()).toBe('请输入用户名和密码以访问接口文档')
    expect((wrapper.find('[data-testid="login-username"]').element as HTMLInputElement).placeholder).toBe('用户名')
    expect((wrapper.find('[data-testid="login-password"]').element as HTMLInputElement).placeholder).toBe('密码')
    expect(wrapper.find('.login-btn').text()).toBe('登 录')
    expect(wrapper.find('.login-foot').text()).toBe('YaoDoc · REST API 文档中心')
    expect(wrapper.findComponent(LanguageSwitcher).exists()).toBe(true)
    wrapper.unmount()
  })

  it('切换到 English 后文案更新，已输入的用户名 / 密码与页面不重置', async () => {
    const { wrapper } = mountLogin()
    const reloadSpy = vi.spyOn(location, 'reload').mockImplementation(() => undefined as never)
    await wrapper.find('[data-testid="login-username"]').setValue('alice')
    await wrapper.find('[data-testid="login-password"]').setValue('secret')

    setLocale('en-US')
    await nextTick()

    expect(reloadSpy).not.toHaveBeenCalled()
    expect(wrapper.find('.login-brand-text').text()).toBe('API Docs')
    expect(wrapper.find('.login-sub').text()).toBe('Enter your username and password to access the API docs')
    expect((wrapper.find('[data-testid="login-username"]').element as HTMLInputElement).placeholder).toBe('Username')
    expect(wrapper.find('.login-btn').text()).toBe('Sign in')
    expect((wrapper.find('[data-testid="login-username"]').element as HTMLInputElement).value).toBe('alice')
    expect((wrapper.find('[data-testid="login-password"]').element as HTMLInputElement).value).toBe('secret')
    expect(document.documentElement.lang).toBe('en-US')
    reloadSpy.mockRestore()
    wrapper.unmount()
  })

  it('登录失败原因按语言渲染，切换语言后提示随之更新', async () => {
    const { wrapper, doc } = mountLogin()
    doc.authError = { key: 'errors.rateLimited' }
    await nextTick()
    expect(wrapper.find('.login-err').text()).toContain('登录尝试过于频繁')
    setLocale('en-US')
    await flushPromises()
    expect(wrapper.find('.login-err').text()).toContain('Too many sign-in attempts')
    doc.authError = null
    await nextTick()
    expect(wrapper.find('.login-err').exists()).toBe(false)
    wrapper.unmount()
  })
})
