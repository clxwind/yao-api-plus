// @vitest-environment happy-dom
/**
 * ResponseBody 超长字段保护（P2）：
 * - 接近 2 MiB 的根字符串、百万位数字、超长对象键名只显示有限预览与明确标记；
 * - 不将完整超长内容放入 title；完整字段复制提供「原始 token」与「解码文本」两种明确语义；
 * - 当前窗口累计字符预算限制大量临界长度字段，翻页后重新分配窗口预算；
 * - 预览裁剪不改变节点身份 / 重复键识别；超长恶意 HTML 仅以文本展示；
 * - 普通短字段外观与 title 行为保持不变。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ResponseBody from './ResponseBody.vue'
import { appPlugins, useLocale } from '@/test/helpers'
import type { TryResponse } from '@/api/request'
import { FIELD_DISPLAY_LIMITS } from '@/utils/json-display'

vi.mock('@/utils/json-tree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/json-tree')>()
  return {
    ...actual,
    VIEWER_LIMITS: { ...actual.VIEWER_LIMITS, maxRenderedRows: 200 }
  }
})
vi.mock('@/utils/json-display', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/json-display')>()
  return { ...actual, TEXT_SEGMENT_CHARS: 1000 }
})

function responseOf(
  rawText: string,
  headers: Record<string, string> = { 'content-type': 'application/json' }
): TryResponse {
  return { status: 200, statusText: 'OK', headers, rawText, durationMs: 1, mock: false }
}

function mountBody(response: TryResponse) {
  return mount(ResponseBody, { props: { response, modePreference: null }, global: appPlugins() })
}

function fieldButton(wrapper: ReturnType<typeof mountBody>, text: string) {
  const btn = wrapper.findAll('.rb-field-actions .el-button').find((b) => b.text() === text)
  if (!btn) throw new Error(`field action button not found: ${text}`)
  return btn
}

/** 当前窗口实际显示出来的 token 文本字符数（不含 UI 标记文本） */
function displayedTokenChars(wrapper: ReturnType<typeof mountBody>): number {
  let total = 0
  for (const el of wrapper.findAll('.tok')) {
    if (el.element.tagName === 'BUTTON') continue
    // 普通 token 或在截断按钮内部的纯文本 token（不含预览标记）
    if (el.classes('jv-trunc') || el.classes('jv-ellipsis') || el.classes('tok-punct')) continue
    total += (el.element.textContent ?? '').length
  }
  for (const btn of wrapper.findAll('.jv-trunc')) {
    const text = btn.find('.jv-trunc-text')
    if (text.exists()) total += (text.element.textContent ?? '').length
  }
  return total
}

describe('ResponseBody · 超长字段显示保护', () => {
  let writeText: ReturnType<typeof vi.fn>
  beforeEach(() => {
    localStorage.clear()
    useLocale('zh-CN')
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useLocale('zh-CN')
  })

  it('普通短字段外观不变：完整显示、title 为完整解码值、无预览标记与分页控件', () => {
    const raw = '{"short":"abc\\ndef","n":9007199254740993}'
    const w = mountBody(responseOf(raw))
    expect(w.find('.jv-trunc').exists()).toBe(false)
    expect(w.find('.rb-pager').exists()).toBe(false)
    expect(w.find('.rb-field').exists()).toBe(false)
    const str = w.findAll('.jv-value').find((v) => v.text().startsWith('"abc'))!
    expect(str.text()).toBe('"abc\\ndef"')
    expect(str.attributes('title')).toBe('abc\ndef')
    // Key / Value 是独立的 flex 项：普通 Key 使用单行样式类，Value 单独承担换行
    const key = w.find('.jv-key .tok-key')
    expect(key.classes()).toContain('jv-key-single')
    expect(str.classes()).toContain('jv-value')
    expect(str.classes()).not.toContain('jv-key-single')
    expect(w.find('.jv-key').element.nextElementSibling?.classList.contains('jv-value')).toBe(true)
    expect(w.find('.jv-key').text()).toMatch(/:$/)
    expect(w.findAll('.tok-num').at(-1)!.text()).toBe('9007199254740993')
    w.unmount()
  })

  it('接近 2 MiB 的根字符串：只渲染有限预览；title 不含完整内容；字段与响应复制均完整', async () => {
    const content = 'a'.repeat(2_000_000)
    const raw = `"${content}"` // 2,000,002 字符，接近解析上限 2 MiB
    const w = mountBody(responseOf(raw))
    const truncated = w.find('.jv-value.jv-trunc')
    expect(truncated.exists()).toBe(true)
    const shown = truncated.find('.jv-trunc-text').text()
    expect(shown.length).toBe(FIELD_DISPLAY_LIMITS.perFieldChars)
    expect(shown).toBe(raw.slice(0, FIELD_DISPLAY_LIMITS.perFieldChars))
    expect(w.find('.jv-trunc-badge').text()).toContain('预览 160/2,000,002 字符')
    // DOM 中没有完整 2 MB 字段文本
    expect((w.find('.jv').element.textContent ?? '').length).toBeLessThan(1000)
    // title 是受保护的截断预览，不是完整解码内容
    const title = truncated.attributes('title') ?? ''
    expect(title.length).toBeLessThan(260)
    expect(title).toContain('已截断')
    expect(title).not.toContain(content)
    expect(w.element.innerHTML).not.toContain(content)

    // 点击超长字段 → 明确展示复制语义与完整长度
    await truncated.trigger('click')
    expect(w.find('.rb-field').text()).toContain('字段值')
    expect(w.find('.rb-field').text()).toContain('原始 token 2,000,002 字符')
    expect(w.find('.rb-field').text()).toContain('解码文本 2,000,000 字符')
    expect(w.find('.rb-field').text()).toContain('原始 token 含引号与转义')
    expect(fieldButton(w, '复制原始 token').attributes('title')).toContain('完整原始 JSON token')
    expect(fieldButton(w, '复制解码文本').attributes('title')).toContain('完整 JSON 解码后的文本')
    await fieldButton(w, '复制原始 token').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(raw)
    await fieldButton(w, '复制解码文本').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(content)

    // 响应体级复制仍取得完整原始文本（含外层引号）
    const copyBody = w.findAll('.rb-actions .el-button').find((b) => b.text() === '复制')!
    await copyBody.trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(raw)
    w.unmount()
  })

  it('百万位数字：原始 token 预览受控，只有原始 token 复制入口，完整内容不被截断', async () => {
    const raw = '9'.repeat(1_000_000)
    const w = mountBody(responseOf(raw))
    const truncated = w.find('.jv-value.jv-trunc')
    expect(truncated.exists()).toBe(true)
    expect(truncated.find('.jv-trunc-text').text()).toBe('9'.repeat(160))
    expect(w.find('.jv-trunc-badge').text()).toContain('预览 160/1,000,000 字符')
    expect(truncated.attributes('title')).toBeUndefined()
    expect((w.find('.jv').element.textContent ?? '').length).toBeLessThan(1000)
    await truncated.trigger('click')
    expect(w.find('.rb-field').text()).toContain('原始 token 1,000,000 字符')
    // 数字 token 没有独立的解码文本差异：不提供解码文本复制，避免语义混淆
    expect(w.findAll('.rb-field-actions .el-button').map((b) => b.text())).toEqual(['查看字段', '复制原始 token'])
    await fieldButton(w, '复制原始 token').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(raw)
    w.unmount()
  })

  it('超长对象键名：键只显示预览；可分别复制完整原始键 token 与解码键名；节点身份不变', async () => {
    const key = 'k'.repeat(1_000_000)
    const raw = `{"${key}":1}`
    const w = mountBody(responseOf(raw))
    const keyButton = w.find('.tok-key.jv-trunc')
    expect(keyButton.exists()).toBe(true)
    // 键名按钮单行省略，不参与 Value 的自动换行布局
    expect(keyButton.classes()).toContain('jv-key-single')
    expect(w.find('.jv-key').text()).toMatch(/:$/)
    expect(keyButton.find('.jv-trunc-text').text()).toBe('"k'.padEnd(160, 'k'))
    expect(w.find('.jv-trunc-badge').text()).toContain('1,000,002')
    const title = keyButton.attributes('title') ?? ''
    expect(title.length).toBeLessThan(260)
    expect(title).not.toContain(key)
    // 值仍是普通字段，完整显示
    expect(w.find('.jv-value').text()).toBe('1')
    expect(w.element.innerHTML).not.toContain(key)

    await keyButton.trigger('click')
    expect(w.find('.rb-field').text()).toContain('键名')
    await fieldButton(w, '复制原始 token').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(`"${key}"`)
    await fieldButton(w, '复制解码文本').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(key)
    w.unmount()
  })

  it('双预算动态分页：超长字段按 token 成本提前结束页面，所有预览均非空且不突破字符预算', async () => {
    const value = 'v'.repeat(300)
    const raw = `[${Array.from({ length: 210 }, () => `"${value}"`).join(',')}]`
    const w = mountBody(responseOf(raw))
    expect(w.find('.rb-pager').exists()).toBe(true)
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(200)
    // 每个值预览 160 字符；单页 token 预算 24,000 → 首页最多 150 个值（root open 成本 0）
    expect(displayedTokenChars(w)).toBeLessThanOrEqual(FIELD_DISPLAY_LIMITS.windowChars)
    expect(displayedTokenChars(w)).toBe(FIELD_DISPLAY_LIMITS.windowChars)
    expect(w.findAll('.jv-value.jv-trunc').length).toBe(150)
    // 不再有预算耗尽导致的空预览：每个长字段都有非空、有意义的 160 字符预览
    for (const val of w.findAll('.jv-value.jv-trunc')) {
      expect(val.find('.jv-trunc-text').text().length).toBe(160)
    }
    expect(w.find('.rb-pager').text()).toContain('显示第 1–151 行，共 212 行逻辑行')
    expect(w.find('.rb-pager').text()).toContain('第 1 / 2 页')
    // UI 标记 + 预览文本的整棵树文本也保持在可控范围（不是 150 × 302 的完整原文）
    const treeText = w.find('.jv').element.textContent ?? ''
    expect(treeText.length).toBeLessThan(FIELD_DISPLAY_LIMITS.windowChars + 10_000)
    expect(treeText.length).toBeLessThan(150 * 300)
    // title 属性不含完整 300 字符值
    for (const el of w.findAll('.jv-value')) {
      const t = el.attributes('title') ?? ''
      expect(t.length).toBeLessThan(260)
      expect(t).not.toContain(value)
    }
    // 末页：使用新的单页预算，所有字段同样是非空预览；最后一个值可见
    const next = w.findAll('.rb-pager-row .el-button').find((b) => b.text() === '末页')!
    await next.trigger('click')
    expect(w.find('.rb-pager').text()).toContain('第 2 / 2 页')
    expect(w.find('.rb-pager').text()).toContain('显示第 152–212 行')
    expect(displayedTokenChars(w)).toBeLessThanOrEqual(FIELD_DISPLAY_LIMITS.windowChars)
    expect(w.findAll('.jv-value.jv-trunc').length).toBe(60)
    expect(displayedTokenChars(w)).toBe(60 * FIELD_DISPLAY_LIMITS.perFieldChars)
    for (const val of w.findAll('.jv-value.jv-trunc')) {
      expect(val.find('.jv-trunc-text').text().length).toBe(160)
    }
    // 全部展开仍不突破行预算 / 字符预算
    await w.findAll('.rb-actions .el-button').find((b) => b.text() === '全部展开')!.trigger('click')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(200)
    expect(displayedTokenChars(w)).toBeLessThanOrEqual(FIELD_DISPLAY_LIMITS.windowChars)
    w.unmount()
  })

  it('5,000 × 150 字符的临界长度字段：按字符预算分页，全部完整显示（不会产生空预览）', async () => {
    const value = 'v'.repeat(150)
    const raw = `[${Array.from({ length: 5000 }, () => JSON.stringify(value)).join(',')}]`
    const w = mountBody(responseOf(raw))
    expect(w.find('.rb-pager').exists()).toBe(true)
    // 单字段 raw token 152 字符 ≤ 单字段上限 160：没有字段被截断；字符预算提前结束页面
    expect(w.findAll('.jv-value.jv-trunc')).toHaveLength(0)
    expect(w.find('.rb-pager').text()).toContain('共 5,002 行逻辑行')
    expect(w.find('.rb-pager').text()).toContain('第 1 / 32 页')
    expect(w.find('.rb-pager').text()).toContain('显示第 1–158 行')
    expect(w.findAll('.jv-row').length).toBeLessThanOrEqual(200)
    expect(displayedTokenChars(w)).toBe(157 * 152)
    expect(displayedTokenChars(w)).toBeLessThanOrEqual(FIELD_DISPLAY_LIMITS.windowChars)
    expect(w.findAll('.jv-value').length).toBe(157)
    const next = w.findAll('.rb-pager-row .el-button').find((b) => b.text() === '末页')!
    await next.trigger('click')
    expect(w.find('.rb-pager').text()).toContain('第 32 / 32 页')
    expect(w.find('.rb-pager').text()).toContain('显示第 4,869–5,002 行')
    expect(w.findAll('.jv-value.jv-trunc')).toHaveLength(0)
    expect(w.findAll('.jv-value').length).toBe(133)
    expect(w.findAll('.jv-value').at(-1)!.text()).toBe(`"${value}"`)
    expect(displayedTokenChars(w)).toBe(133 * 152)
    w.unmount()
  })

  it('超长恶意 HTML / 脚本字符串仍只渲染为文本，预览与完整解码复制安全', async () => {
    const payload = '<img src=x onerror=alert(1)><script>alert(2)</script>' + 'x'.repeat(300)
    const raw = `{"html":${JSON.stringify(payload)}}`
    const w = mountBody(responseOf(raw))
    expect(w.element.querySelector('img')).toBeNull()
    expect(w.element.querySelector('script')).toBeNull()
    const truncated = w.find('.jv-value.jv-trunc')
    expect(truncated.find('.jv-trunc-text').text().startsWith('"<img src=x')).toBe(true)
    expect((w.find('.jv').element.textContent ?? '').length).toBeLessThan(600)
    await truncated.trigger('click')
    await fieldButton(w, '复制解码文本').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(payload)
    expect(w.element.querySelector('img')).toBeNull()
    expect(w.element.querySelector('script')).toBeNull()
    // 长字段查看对话框内同样只以文本渲染恶意 HTML
    await fieldButton(w, '查看字段').trigger('click')
    await w.vm.$nextTick()
    expect(w.find('.fv-text').element.textContent?.startsWith('"<img src=x')).toBe(true)
    expect(w.element.querySelector('img')).toBeNull()
    expect(w.element.querySelector('script')).toBeNull()
    w.unmount()
  })

  it('含转义的长字符串：原始 token 复制保留引号与转义，解码文本复制为完整解码值', async () => {
    const decoded = 'line\n"quoted"\\tail' + 'x'.repeat(300)
    const raw = `{"s":${JSON.stringify(decoded)}}`
    const w = mountBody(responseOf(raw))
    const truncated = w.find('.jv-value.jv-trunc')
    expect(truncated.exists()).toBe(true)
    // 预览仍是原始 token 的前缀（包含反斜杠转义写法）
    expect(truncated.find('.jv-trunc-text').text()).toBe(JSON.stringify(decoded).slice(0, 160))
    await truncated.trigger('click')
    await fieldButton(w, '复制原始 token').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(JSON.stringify(decoded))
    await fieldButton(w, '复制解码文本').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(decoded)
    expect(decoded).toContain('\n')
    expect(decoded).toContain('"quoted"')
    expect(decoded).toContain('\\tail')
    w.unmount()
  })

  it('长字段查看对话框：路径 / 类型 / 长度、原始与解码切换、受控分段阅读、完整复制与关闭清理', async () => {
    const decoded = 'line\n"quoted"\\tail' + 'a'.repeat(2600)
    const token = JSON.stringify(decoded)
    const raw = `{"note":${token}}`
    const w = mountBody(responseOf(raw))
    await w.find('.jv-value.jv-trunc').trigger('click')
    await fieldButton(w, '查看字段').trigger('click')
    await w.vm.$nextTick()
    const dialog = w.find('.el-dialog')
    expect(dialog.exists()).toBe(true)
    expect(dialog.find('.fv-head').text()).toContain('字段值')
    expect(dialog.find('.fv-path').text()).toBe('$.note')
    expect(dialog.find('.fv-meta').text()).toContain(`原始 token ${token.length.toLocaleString('zh-CN')} 字符`)
    expect(dialog.find('.fv-meta').text()).toContain(`解码文本 ${decoded.length.toLocaleString('zh-CN')} 字符`)
    // 默认显示原始 token 第 1 段（1000 字符），完整内容不会一次性渲染
    const segmentCount = Math.ceil(token.length / 1000)
    expect(dialog.find('.txt-pager-count').text()).toContain(`第 1 / ${segmentCount} 段`)
    expect(dialog.find('.fv-text').element.textContent).toBe(token.slice(0, 1000))
    expect(dialog.find('.fv-text').element.textContent?.length).toBe(1000)
    // 在对话框内滚动长文本后切到末段：只重置对话框文本区滚动，不依赖主内容区
    dialog.find('.fv-text').element.scrollTop = 500
    await dialog.findAll('.txt-pager-row .el-button').find((b) => b.text() === '末段')!.trigger('click')
    expect(dialog.find('.fv-text').element.textContent).toBe(token.slice((segmentCount - 1) * 1000))
    await w.vm.$nextTick()
    expect(dialog.find('.fv-text').element.scrollTop).toBe(0)
    // 切换到解码文本：从第 1 段开始，按相同字符上限分段
    dialog.find('.fv-text').element.scrollTop = 300
    dialog.find('.fv-toolbar').findComponent({ name: 'ElRadioGroup' }).vm.$emit('update:modelValue', 'decoded')
    await w.vm.$nextTick()
    expect(dialog.find('.fv-text').element.textContent).toBe(decoded.slice(0, 1000))
    expect(dialog.find('.fv-text').element.scrollTop).toBe(0)
    expect(dialog.find('.fv-text').element.textContent).not.toContain('需要一次性渲染完整')
    expect(dialog.find('.fv-text').element.textContent?.length).toBe(1000)
    // 对话框内复制均取得完整字段，而非当前分段
    const dialogButton = (text: string) => dialog.findAll('.fv-actions .el-button').find((b) => b.text() === text)!
    await dialogButton('复制原始 token').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(token)
    await dialogButton('复制解码文本').trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(decoded)
    // 关闭对话框：清理选中字段与查看状态，字段工具栏消失
    await dialog.find('.el-dialog__footer .el-button').trigger('click')
    await w.vm.$nextTick()
    expect(w.find('.fv-text').exists()).toBe(false)
    expect(w.find('.rb-field').exists()).toBe(false)
    expect(w.find('.jv-trunc.is-selected').exists()).toBe(false)
    w.unmount()
  })

  it('长键名与百万位数字同样支持长文本查看：键可原始 / 解码切换，数字仅原始 token 分段', async () => {
    const key = 'k'.repeat(2500)
    const number = '9'.repeat(2500)
    const raw = `{"${key}":${number}}`
    const w = mountBody(responseOf(raw))
    // 键名
    await w.find('.tok-key.jv-trunc').trigger('click')
    await fieldButton(w, '查看字段').trigger('click')
    await w.vm.$nextTick()
    let dialog = w.find('.el-dialog')
    expect(dialog.find('.fv-head').text()).toContain('键名')
    expect(dialog.findAll('.fv-toolbar .el-radio-button').length).toBe(2)
    expect(dialog.find('.fv-text').element.textContent).toBe(`"${'k'.repeat(999)}`)
    expect(dialog.find('.fv-text').element.textContent?.length).toBe(1000)
    await dialog.find('.el-dialog__footer .el-button').trigger('click')
    await w.vm.$nextTick()
    // 数字：没有解码文本切换，只显示原始 token 分段并支持复制
    await w.find('.jv-value.jv-trunc').trigger('click')
    await fieldButton(w, '查看字段').trigger('click')
    await w.vm.$nextTick()
    dialog = w.find('.el-dialog')
    expect(dialog.find('.fv-head').text()).toContain('字段值')
    expect(dialog.findAll('.fv-toolbar .el-radio-button').length).toBe(0)
    expect(dialog.find('.fv-text').element.textContent).toBe('9'.repeat(1000))
    await dialog.findAll('.txt-pager-row .el-button').find((b) => b.text() === '末段')!.trigger('click')
    expect(dialog.find('.fv-text').element.textContent).toBe('9'.repeat(500))
    await dialog.findAll('.fv-actions .el-button').find((b) => b.text() === '复制原始 token')!.trigger('click')
    expect(writeText).toHaveBeenLastCalledWith(number)
    w.unmount()
  })

  it('新响应到达时关闭长字段查看对话框并清理旧字段引用', async () => {
    const decoded = '\n'.repeat(2200)
    const w = mountBody(responseOf(`{"s":${JSON.stringify(decoded)}}`))
    await w.find('.jv-value.jv-trunc').trigger('click')
    await fieldButton(w, '查看字段').trigger('click')
    await w.vm.$nextTick()
    expect(w.find('.fv-text').exists()).toBe(true)
    await w.setProps({ response: responseOf('{"ok":true}') })
    await w.vm.$nextTick()
    expect(w.find('.fv-text').exists()).toBe(false)
    expect(w.find('.rb-field').exists()).toBe(false)
    expect(w.find('.fv-head').exists()).toBe(false)
    w.unmount()
  })

  it('重复键识别不因预览预算改变：长重复键仍分别标记并拥有独立节点', async () => {
    const key = 'r'.repeat(400)
    const raw = `{"${key}":1,"${key}":2}`
    const w = mountBody(responseOf(raw))
    expect(w.findAll('.jv-dup')).toHaveLength(1)
    expect(w.findAll('.tok-key.jv-trunc')).toHaveLength(2)
    expect(w.find('.jv-dup').text()).toBe('重复')
    w.unmount()
  })
})
