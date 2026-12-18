// @vitest-environment happy-dom
/**
 * JSON request-body editor (CodeMirror 6):
 * - controlled raw-text v-model; no lossy conversion;
 * - line numbers, syntax colors, fold gutter, matching brackets, indentation,
 *   undo/redo and lossless syntax diagnostics;
 * - localized diagnostics update on language change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { EditorView } from '@codemirror/view'
import { foldCode, foldable, foldedRanges, highlightingFor, matchBrackets } from '@codemirror/language'
import { insertNewlineAndIndent, redo, undo } from '@codemirror/commands'
import { tags } from '@lezer/highlight'
import JsonBodyEditor from './JsonBodyEditor.vue'
import { appPlugins, useLocale } from '@/test/helpers'
import { setLocale } from '@/i18n'

type ExposedEditor = { getView: () => EditorView | null; applyFormat: (next: string) => void }

function mountEditor(modelValue: string, extra: Record<string, string> = {}) {
  const wrapper = mount(JsonBodyEditor, {
    props: { modelValue, ...extra },
    global: appPlugins(),
    attachTo: document.body
  })
  const view = (wrapper.vm as unknown as ExposedEditor).getView()
  if (!view) throw new Error('editor view missing')
  return { wrapper, view }
}

describe('JsonBodyEditor · CodeMirror JSON editor', () => {
  beforeEach(() => {
    useLocale('zh-CN')
    localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    useLocale('zh-CN')
    document.body.innerHTML = ''
  })

  it('renders line numbers, fold gutter and distinct JSON syntax highlight classes', async () => {
    const raw = '{\n  "name": "YaoDoc",\n  "count": 3,\n  "active": true,\n  "nothing": null\n}'
    const { wrapper, view } = mountEditor(raw, { ariaLabel: 'JSON editor' })
    expect(view.state.doc.toString()).toBe(raw)
    expect(wrapper.find('.cm-editor').exists()).toBe(true)
    expect(wrapper.find('.cm-lineNumbers').exists()).toBe(true)
    expect(wrapper.find('.cm-foldGutter').exists()).toBe(true)
    expect(wrapper.find('.cm-content').attributes('aria-label')).toBe('JSON editor')
    expect(view.contentDOM.querySelectorAll('.cm-line').length).toBeGreaterThanOrEqual(6)
    const classes = [tags.propertyName, tags.string, tags.number, tags.bool, tags.null, tags.punctuation].map((tag) =>
      highlightingFor(view.state, [tag])
    )
    expect(classes.every(Boolean)).toBe(true)
    expect(new Set(classes).size).toBe(6)
    wrapper.unmount()
  })

  it('controlled v-model bridges raw text both ways without echoing external updates', async () => {
    const { wrapper, view } = mountEditor('{"a":1}')
    const external = '{\n  "big": 9007199254740993,\n  "big": 1E+2,\n  "neg": -0\n}'
    await wrapper.setProps({ modelValue: external })
    expect(view.state.doc.toString()).toBe(external)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } })
    await nextTick()
    const emitted = wrapper.emitted('update:modelValue') ?? []
    expect(emitted.at(-1)).toEqual([external + ' '])
    // The original raw number spellings, duplicate keys and escapes are still exact.
    expect(view.state.doc.toString()).toBe(external + ' ')
    wrapper.unmount()
  })

  it('normalizes CRLF/CR line endings to LF per the editor document model without rewriting tokens', async () => {
    const { wrapper, view } = mountEditor('{"a":1}')
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: '{\r\n  "big": 9007199254740993,\r  "dup": 1,\n  "neg": -0\r\n}'
      }
    })
    expect(view.state.doc.toString()).toBe('{\n  "big": 9007199254740993,\n  "dup": 1,\n  "neg": -0\n}')
    wrapper.unmount()
  })

  it('supports undo/redo and automatic JSON indentation after Enter', async () => {
    const { wrapper, view } = mountEditor('{"a":1}')
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\n' } })
    expect(view.state.doc.toString()).toBe('{"a":1}\n')
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('{"a":1}')
    expect(redo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('{"a":1}\n')

    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: '{\n  "a": 1\n}' },
      selection: { anchor: 1 }
    })
    expect(insertNewlineAndIndent(view)).toBe(true)
    const text = view.state.doc.toString()
    expect(text).toContain('{\n  \n')
    expect(text).toContain('  "a": 1')
    wrapper.unmount()
  })

  it('matches brackets and folds/unfolds JSON objects through the language services', async () => {
    const raw = '{\n  "a": [1, 2]\n}'
    const { wrapper, view } = mountEditor(raw)
    const bracket = matchBrackets(view.state, raw.indexOf('['), 1)
    expect(bracket?.matched).toBe(true)
    const line = view.state.doc.line(1)
    expect(foldable(view.state, line.from, line.to)).not.toBeNull()
    expect(foldCode(view)).toBe(true)
    expect(foldedRanges(view.state).size).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('shows visual syntax diagnostics for invalid JSON, preserves input and localizes the message', async () => {
    const invalid = '{\n  "a": 1,\n}'
    const { wrapper, view } = mountEditor(invalid)
    await vi.waitFor(() => expect(wrapper.find('.jbe-error').exists()).toBe(true), { timeout: 3000 })
    expect(view.state.doc.toString()).toBe(invalid)
    expect(wrapper.find('.jbe-error').text()).toContain('JSON 语法错误')
    expect(wrapper.find('.jbe-host').attributes('data-json-invalid')).toBe('true')
    await vi.waitFor(() => expect(view.contentDOM.querySelector('.cm-lintRange-error')).not.toBeNull(), { timeout: 3000 })
    expect(view.contentDOM.querySelector('.cm-lintRange-error')).not.toBeNull()

    setLocale('en-US')
    await nextTick()
    await vi.waitFor(() => expect(wrapper.find('.jbe-error').text()).toContain('JSON syntax error'), { timeout: 3000 })
    expect(wrapper.find('.cm-content').attributes('aria-label')).toBe('JSON request body editor')

    // Correcting the JSON clears the diagnostics without any reformatting.
    const valid = '{"a":1}'
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: valid } })
    await nextTick()
    expect(wrapper.find('.jbe').attributes('data-json-status')).toBe('checking')
    await vi.waitFor(() => expect(wrapper.find('.jbe').attributes('data-json-status')).toBe('valid'), { timeout: 3000 })
    expect(wrapper.find('.jbe-error').exists()).toBe(false)
    expect(view.state.doc.toString()).toBe(valid)
    wrapper.unmount()
  })

  it('shows a checking state and discards a stale result when a large document is replaced', async () => {
    const large = '[\n' + Array.from({ length: 6000 }, (_, i) => `  ${i}`).join(',\n') + '\n]'
    const { wrapper, view } = mountEditor(large)
    await nextTick()
    expect(wrapper.find('.jbe').attributes('data-json-status')).toBe('checking')
    expect(wrapper.find('.jbe-status').text()).toContain('正在检查')
    const small = '{"ok":true}'
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: small } })
    await nextTick()
    expect(wrapper.find('.jbe').attributes('data-json-status')).toBe('checking')
    await vi.waitFor(() => expect(wrapper.find('.jbe').attributes('data-json-status')).toBe('valid'), { timeout: 5000 })
    expect(wrapper.find('.jbe-error').exists()).toBe(false)
    expect(view.state.doc.toString()).toBe(small)
    wrapper.unmount()
  })

  it('isolates Format as its own undo boundary; subsequent input is not merged into it', async () => {
    const { wrapper, view } = mountEditor('{}')
    const raw = '{"z":1}'
    const formatted = '{\n  "z": 1\n}'
    const api = wrapper.vm as unknown as ExposedEditor
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: raw } })
    api.applyFormat(formatted)
    expect(view.state.doc.toString()).toBe(formatted)
    // Further typing after Format must be a separate history event.
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' ' } })
    expect(view.state.doc.toString()).toBe(formatted + ' ')
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(formatted)
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(raw)
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('{}')
    expect(redo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(raw)
    expect(redo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(formatted)
    expect(redo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(formatted + ' ')
    wrapper.unmount()
  })

  it('cleans pending checks on unmount while a large document is still being checked', async () => {
    const large = '[\n' + Array.from({ length: 12000 }, (_, i) => `  ${i}`).join(',\n') + '\n]'
    const { wrapper } = mountEditor(large)
    await nextTick()
    expect(wrapper.find('.jbe').attributes('data-json-status')).toBe('checking')
    wrapper.unmount()
    await new Promise((resolve) => setTimeout(resolve, 220))
    expect(document.body.querySelector('.jbe')).toBeNull()
  })
})
