// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import DocTabs from './DocTabs.vue'
import { HOME_TAB_ID, useDocStore } from '@/store/doc'
import { normalizeSpec } from '@/utils/openapi-normalize'
import { tabDomId, tabPanelDomId } from '@/utils/tab-a11y'
import { setLocale } from '@/i18n'
import { appPlugins, useLocale } from '@/test/helpers'
import type { OpenAPISpec } from '@/types/openapi'
import demoJson from '@/utils/__fixtures__/demo-openapi.json'

const demo = demoJson as unknown as OpenAPISpec
const A = 'GET /schema-tests/params/echo'
const B = 'POST /schema-tests/media/json'

function mountTabs() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useDocStore()
  store.spec = demo
  store.groups = normalizeSpec(demo, {})
  store.openEndpoint(A)
  store.openEndpoint(B)
  const wrapper = mount(DocTabs, { global: appPlugins(pinia), attachTo: document.body })
  return { wrapper, store }
}

async function settle(): Promise<void> {
  await nextTick()
  await nextTick()
}

function focusedTabId(): string | undefined {
  return (document.activeElement as HTMLElement | null)?.dataset?.tabId
}

describe('DocTabs · accessible tabs, roving focus and close controls', () => {
  beforeEach(() => {
    useLocale('zh-CN')
    localStorage.clear()
  })
  afterEach(() => {
    useLocale('zh-CN')
    document.body.innerHTML = ''
  })

  it('uses a tablist, roving tabindex, aria-selected/controls, and real sibling close buttons', async () => {
    const { wrapper } = mountTabs()
    await settle()
    expect(wrapper.attributes('role')).toBe('tablist')
    expect(wrapper.attributes('aria-label')).toBe('接口标签')
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs).toHaveLength(3) // Home + two endpoints
    expect(tabs.every((tab) => tab.element.tagName === 'BUTTON' && tab.attributes('type') === 'button')).toBe(true)
    // Roving tabindex: only the active tab is in the Tab sequence.
    expect(tabs.map((tab) => tab.attributes('tabindex'))).toEqual(['-1', '-1', '0'])
    expect(tabs[0].attributes('id')).toBe(tabDomId(HOME_TAB_ID))
    expect(tabs[0].attributes('aria-controls')).toBe(tabPanelDomId(HOME_TAB_ID))
    expect(tabs[2].attributes('id')).toBe(tabDomId(B))
    expect(tabs[2].attributes('aria-controls')).toBe(tabPanelDomId(B))
    expect(tabs[0].attributes('aria-selected')).toBe('false')
    expect(tabs[2].attributes('aria-selected')).toBe('true')
    // Visual active class remains on the themed wrapper, not only on the text.
    expect(wrapper.findAll('.tab-item')[2].classes()).toContain('active')
    expect(wrapper.findAll('.tab-item')[1].classes()).not.toContain('active')
    expect(tabs[2].find('.tab-title').text()).toBe('application/json 请求体')
    // Close is a native button sibling of the tab button, never nested inside it.
    const closes = wrapper.findAll('button.tab-close')
    expect(closes).toHaveLength(2) // Home is not closable.
    expect(tabs.every((tab) => !tab.find('.tab-close').exists())).toBe(true)
    expect(closes[0].element.tagName).toBe('BUTTON')
    expect(closes[0].attributes('aria-label')).toContain('关闭')
    expect(closes[0].attributes('aria-label')).toContain('GET')
    expect(closes[0].attributes('aria-label')).toContain('/schema-tests/params/echo')
    expect(closes[1].attributes('aria-label')).toContain('application/json 请求体')
    expect(wrapper.find('.home-tab .tab-close').exists()).toBe(false)
    wrapper.unmount()
  })

  it('moves and activates with real ArrowLeft/ArrowRight/Home/End key events; Enter/Space remain activation keys', async () => {
    const { wrapper, store } = mountTabs()
    await settle()
    const tabButton = (id: string) => wrapper.findAll('[role="tab"]').find((t) => t.attributes('data-tab-id') === id)!
    ;(tabButton(HOME_TAB_ID).element as HTMLButtonElement).focus()
    await tabButton(HOME_TAB_ID).trigger('keydown', { key: 'ArrowRight' })
    await settle()
    expect(store.activeTabId).toBe(A)
    expect(focusedTabId()).toBe(A)
    expect(tabButton(A).attributes('tabindex')).toBe('0')
    expect(tabButton(HOME_TAB_ID).attributes('tabindex')).toBe('-1')

    await tabButton(A).trigger('keydown', { key: 'End' })
    await settle()
    expect(store.activeTabId).toBe(B)
    expect(focusedTabId()).toBe(B)
    await tabButton(B).trigger('keydown', { key: 'ArrowRight' }) // wraps to Home
    await settle()
    expect(store.activeTabId).toBe(HOME_TAB_ID)
    expect(focusedTabId()).toBe(HOME_TAB_ID)
    await tabButton(HOME_TAB_ID).trigger('keydown', { key: 'ArrowLeft' }) // wraps to last
    await settle()
    expect(store.activeTabId).toBe(B)
    expect(focusedTabId()).toBe(B)
    await tabButton(B).trigger('keydown', { key: 'Home' })
    await settle()
    expect(store.activeTabId).toBe(HOME_TAB_ID)
    expect(focusedTabId()).toBe(HOME_TAB_ID)

    // Focus an inactive tab programmatically (as a screen-reader / pointer focus may)
    // and activate with Enter/Space.
    ;(tabButton(A).element as HTMLButtonElement).focus()
    await tabButton(A).trigger('keydown', { key: 'Enter' })
    await settle()
    expect(store.activeTabId).toBe(A)
    expect(tabButton(A).attributes('aria-selected')).toBe('true')
    ;(tabButton(B).element as HTMLButtonElement).focus()
    await tabButton(B).trigger('keydown', { key: ' ' })
    await settle()
    expect(store.activeTabId).toBe(B)
    expect(tabButton(B).attributes('aria-selected')).toBe('true')
    wrapper.unmount()
  })

  it('Delete closes a focused endpoint, keeps Home non-closable, and moves focus to the reasonable active tab', async () => {
    const { wrapper, store } = mountTabs()
    await settle()
    const tabButton = (id: string) => wrapper.findAll('[role="tab"]').find((t) => t.attributes('data-tab-id') === id)!
    // Close active A -> store picks B; focus follows it.
    await tabButton(A).trigger('click')
    await settle()
    expect(store.activeTabId).toBe(A)
    ;(tabButton(A).element as HTMLButtonElement).focus()
    await tabButton(A).trigger('keydown', { key: 'Delete' })
    await settle()
    expect(store.openTabs.map((t) => t.id)).toEqual([B])
    expect(store.activeTabId).toBe(B)
    expect(focusedTabId()).toBe(B)
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(2) // Home + B
    // Close last endpoint -> Home; focus lands on Home and Delete there is a no-op.
    ;(tabButton(B).element as HTMLButtonElement).focus()
    await tabButton(B).trigger('keydown', { key: 'Delete' })
    await settle()
    expect(store.openTabs).toHaveLength(0)
    expect(store.activeTabId).toBe(HOME_TAB_ID)
    expect(focusedTabId()).toBe(HOME_TAB_ID)
    await tabButton(HOME_TAB_ID).trigger('keydown', { key: 'Delete' })
    await settle()
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(1)
    expect(store.activeTabId).toBe(HOME_TAB_ID)
    wrapper.unmount()
  })

  it('clicking a close button never activates that non-active endpoint; focus returns to the active tab', async () => {
    const { wrapper, store } = mountTabs()
    await settle()
    // B is active initially. Close non-active A via its native button.
    await wrapper.findAll('button.tab-close')[0].trigger('click')
    await settle()
    expect(store.openTabs.map((t) => t.id)).toEqual([B])
    expect(store.activeTabId).toBe(B)
    expect(focusedTabId()).toBe(B)
    // Delete on a focused close button also closes without activating the other tab.
    store.openEndpoint(A)
    await settle()
    expect(store.activeTabId).toBe(A)
    const closeB = wrapper.findAll('button.tab-close').find((b) => b.attributes('aria-label')?.includes('application/json 请求体'))!
    ;(closeB.element as HTMLButtonElement).focus()
    await closeB.trigger('keydown', { key: 'Delete' })
    await settle()
    expect(store.openTabs.map((t) => t.id)).toEqual([A])
    expect(store.activeTabId).toBe(A)
    expect(focusedTabId()).toBe(A)
    wrapper.unmount()
  })

  it('keeps roving/selected states and localizes tablist and close names after a language switch', async () => {
    const { wrapper, store } = mountTabs()
    await settle()
    setLocale('en-US')
    await settle()
    expect(wrapper.attributes('aria-label')).toBe('Endpoint tabs')
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((tab) => tab.attributes('tabindex'))).toEqual(['-1', '-1', '0'])
    expect(tabs[2].attributes('aria-selected')).toBe('true')
    expect(tabs[0].text()).toContain('Home')
    expect(wrapper.findAll('button.tab-close')[0].attributes('aria-label')).toMatch(/^Close .*GET/)
    expect(store.activeTabId).toBe(B)
    wrapper.unmount()
  })
})
