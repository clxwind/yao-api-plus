// @vitest-environment happy-dom
/**
 * Element Plus 内置文案跟随应用语言：
 * - 声明式组件（如 el-table 空文本）通过根级 <el-config-provider :locale> 切换；
 * - 命令式 API（ElMessageBox）回退到首个 ConfigProvider 的全局配置，同样随语言切换。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h, nextTick } from 'vue'
import { ElConfigProvider, ElMessageBox, ElTable, ElTableColumn } from 'element-plus'
import { useEpLocale } from './element-plus'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'

const Host = {
  setup() {
    const epLocale = useEpLocale()
    return () =>
      h(ElConfigProvider, { locale: epLocale.value }, {
        default: () =>
          h(ElTable, { data: [] }, { default: () => h(ElTableColumn, { label: 'name', prop: 'name' }) })
      })
  }
}

async function messageBoxButtonTexts(): Promise<{ confirm: string; cancel: string }> {
  ElMessageBox.confirm('body').catch(() => undefined)
  await flushPromises()
  const btns = document.body.querySelectorAll('.el-message-box__btns .el-button')
  const [cancel, confirm] = Array.from(btns).map((b) => b.textContent?.trim() ?? '')
  ElMessageBox.close()
  await flushPromises()
  return { confirm, cancel }
}

describe('Element Plus 语言同步', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    useLocale('zh-CN')
  })

  it('el-table 空文本与 MessageBox 默认按钮随语言切换', async () => {
    const wrapper = mount(Host, { attachTo: document.body, global: appPlugins() })
    await flushPromises()
    expect(document.querySelector('.el-table__empty-text')?.textContent?.trim()).toBe('暂无数据')
    expect(await messageBoxButtonTexts()).toEqual({ confirm: '确定', cancel: '取消' })

    setLocale('en-US')
    await nextTick()
    await flushPromises()
    expect(document.querySelector('.el-table__empty-text')?.textContent?.trim()).toBe('No Data')
    expect(await messageBoxButtonTexts()).toEqual({ confirm: 'OK', cancel: 'Cancel' })

    setLocale('zh-CN')
    await nextTick()
    await flushPromises()
    expect(document.querySelector('.el-table__empty-text')?.textContent?.trim()).toBe('暂无数据')
    wrapper.unmount()
  })
})
