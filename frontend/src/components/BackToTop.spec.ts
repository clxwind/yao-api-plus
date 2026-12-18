// @vitest-environment happy-dom
/**
 * 主内容区通用悬浮返回顶部：
 * - 只在共享目标容器 scrollTop 达到阈值后显示，回到顶部自动隐藏；
 * - 只滚动传入的当前主内容容器，不操作 window.scrollTo；
 * - 支持平滑 / prefers-reduced-motion、键盘可聚焦按钮、中英文 aria-label；
 * - 目标容器切换时解绑旧监听、绑定新监听；组件卸载清理监听。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import BackToTop from './BackToTop.vue'
import { appPlugins, useLocale } from '@/test/helpers'

function scrollEvent(el: HTMLElement, top: number): void {
  el.scrollTop = top
  el.dispatchEvent(new Event('scroll'))
}

describe('BackToTop · 当前主内容区悬浮返回顶部', () => {
  const originalMatchMedia = window.matchMedia
  let target: HTMLElement
  let winScrollSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    useLocale('zh-CN')
    target = document.createElement('div')
    document.body.appendChild(target)
    winScrollSpy = vi.spyOn(window, 'scrollTo')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useLocale('zh-CN')
    window.matchMedia = originalMatchMedia
    target.remove()
  })

  it('阈值 400：达到后显示、回到顶部隐藏；点击平滑滚动目标容器而非 window', async () => {
    const scrollTo = vi.fn()
    target.scrollTo = scrollTo
    const w = mount(BackToTop, { props: { target }, global: appPlugins() })
    expect(w.find('.backtop-btn').exists()).toBe(false)
    scrollEvent(target, 399)
    await nextTick()
    expect(w.find('.backtop-btn').exists()).toBe(false)
    scrollEvent(target, 400)
    await nextTick()
    const button = w.find('.backtop-btn')
    expect(button.exists()).toBe(true)
    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('type')).toBe('button')
    expect(button.attributes('aria-label')).toBe('返回顶部')
    // 回归：Tooltip 不再把 Enter / Space 当作自己的 triggerKeys 拦截，按键交还原生 button
    const tooltip = w.findComponent({ name: 'ElTooltip' })
    expect(tooltip.exists()).toBe(true)
    expect(tooltip.props('triggerKeys')).toEqual([])
    expect(tooltip.props('triggerKeys')).not.toContain('Enter')
    expect(tooltip.props('triggerKeys')).not.toContain(' ')
    expect(tooltip.props('content')).toBe('返回顶部')
    expect(tooltip.props('trigger')).toEqual(['hover', 'focus'])
    await button.trigger('click')
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    expect(winScrollSpy).not.toHaveBeenCalled()
    // 真实滚动到容器顶部后隐藏
    scrollEvent(target, 0)
    await nextTick()
    expect(w.find('.backtop-btn').exists()).toBe(false)
    w.unmount()
  })

  it('英文 Tooltip / aria-label 与 prefers-reduced-motion：即时滚动', async () => {
    useLocale('en-US')
    window.matchMedia = vi.fn().mockReturnValue({ matches: true, media: '(prefers-reduced-motion: reduce)' })
    const scrollTo = vi.fn()
    target.scrollTo = scrollTo
    const w = mount(BackToTop, { props: { target }, global: appPlugins() })
    scrollEvent(target, 700)
    await nextTick()
    const button = w.find('.backtop-btn')
    expect(button.attributes('aria-label')).toBe('Back to top')
    await button.trigger('click')
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' })
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    expect(winScrollSpy).not.toHaveBeenCalled()
    w.unmount()
  })

  it('目标容器切换与卸载：只保留当前容器的监听并同步可见状态', async () => {
    const oldTarget = target
    const newTarget = document.createElement('div')
    document.body.appendChild(newTarget)
    const oldAdd = vi.spyOn(oldTarget, 'addEventListener')
    const oldRemove = vi.spyOn(oldTarget, 'removeEventListener')
    const newAdd = vi.spyOn(newTarget, 'addEventListener')
    const newRemove = vi.spyOn(newTarget, 'removeEventListener')
    oldTarget.scrollTo = vi.fn()
    newTarget.scrollTo = vi.fn()
    const w = mount(BackToTop, { props: { target: oldTarget }, global: appPlugins() })
    expect(oldAdd.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(1)
    scrollEvent(oldTarget, 500)
    await nextTick()
    expect(w.find('.backtop-btn').exists()).toBe(true)
    await w.setProps({ target: newTarget })
    await nextTick()
    // 新容器在顶部：立即隐藏；旧容器不再控制按钮
    expect(w.find('.backtop-btn').exists()).toBe(false)
    expect(oldRemove.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(1)
    expect(newAdd.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(1)
    scrollEvent(oldTarget, 900)
    await nextTick()
    expect(w.find('.backtop-btn').exists()).toBe(false)
    scrollEvent(newTarget, 500)
    await nextTick()
    expect(w.find('.backtop-btn').exists()).toBe(true)
    scrollEvent(newTarget, 0)
    await nextTick()
    expect(w.find('.backtop-btn').exists()).toBe(false)
    w.unmount()
    expect(newRemove.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(1)
    newTarget.remove()
  })
})
