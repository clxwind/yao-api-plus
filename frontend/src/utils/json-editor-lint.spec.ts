// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { json } from '@codemirror/lang-json'
import { forceParsing } from '@codemirror/language'
import { JSON_DIAGNOSTIC_LIMIT, jsonSyntaxDiagnostics } from './json-editor-lint'

/** Produce a state whose language context has parsed the entire document. */
function completeState(text: string): EditorState {
  const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [json()] }) })
  expect(forceParsing(view, text.length, 5000)).toBe(true)
  const state = view.state
  view.destroy()
  return state
}

function diagnostics(text: string, limit?: number) {
  return jsonSyntaxDiagnostics(completeState(text), 'JSON syntax error', limit)
}

describe('json-editor-lint · lossless complete-tree JSON syntax diagnostics', () => {
  it('never draws a conclusion from a not-yet-complete large parse tree', () => {
    // A fresh EditorState with a large document has not yet completed its
    // incremental parse. The checker must report "unknown", not "valid"/"invalid".
    const huge = '[\n' + Array.from({ length: 12000 }, (_, i) => `  ${i}`).join(',\n') + '\n]'
    const state = EditorState.create({ doc: huge, extensions: [json()] })
    const pending = jsonSyntaxDiagnostics(state, 'JSON syntax error')
    expect(pending.complete).toBe(false)
    expect(pending.diagnostics).toEqual([])
    expect(pending.truncated).toBe(false)
  })

  it('accepts valid JSON including big integers, duplicate keys, -0, exponents and escapes', () => {
    const text =
      '{"big":9007199254740993,"dup":1,"dup":2,"neg":-0,"exp":1E+2,"frac":1.50,"s":"\\\\u0041\\\\n"}'
    expect(diagnostics(text)).toEqual({ diagnostics: [], truncated: false, complete: true })
  })

  it('reports trailing-comma and incomplete-document syntax errors with bounded ranges', () => {
    for (const text of ['{"a":1,}', '[1,2,]', '{"a":', '{bad}']) {
      const out = diagnostics(text)
      expect(out.complete, text).toBe(true)
      expect(out.diagnostics.length, text).toBeGreaterThan(0)
      for (const d of out.diagnostics) {
        expect(d.message).toBe('JSON syntax error')
        expect(d.severity).toBe('error')
        expect(d.from).toBeGreaterThanOrEqual(0)
        expect(d.to).toBeGreaterThan(d.from)
        expect(d.to).toBeLessThanOrEqual(text.length)
      }
    }
  })

  it('treats empty and whitespace-only completed content as empty (no diagnostic noise)', () => {
    expect(diagnostics('')).toEqual({ diagnostics: [], truncated: false, complete: true })
    expect(diagnostics('   \n\t  ')).toEqual({ diagnostics: [], truncated: false, complete: true })
  })

  it('caps huge runs of invalid tokens, reports truncation and keeps exactly the bounded count', () => {
    const out = diagnostics('@ '.repeat(500))
    expect(out.complete).toBe(true)
    expect(out.truncated).toBe(true)
    expect(out.diagnostics).toHaveLength(JSON_DIAGNOSTIC_LIMIT)
    for (const d of out.diagnostics) {
      expect(d.from).toBeGreaterThanOrEqual(0)
      expect(d.to).toBeGreaterThan(d.from)
      expect(d.to).toBeLessThanOrEqual(1000)
    }
  })

  it('detects a real trailing error after a large valid prefix only on the complete tree', () => {
    const valid = '[\n' + Array.from({ length: 20000 }, (_, i) => `  ${i}`).join(',\n') + '\n]'
    const invalid = valid.slice(0, -1) + ',]'
    expect(diagnostics(valid)).toMatchObject({ complete: true, truncated: false })
    expect(diagnostics(valid).diagnostics).toEqual([])
    const bad = diagnostics(invalid)
    expect(bad.complete).toBe(true)
    expect(bad.diagnostics.length).toBeGreaterThan(0)
    expect(bad.diagnostics.some((d) => d.from >= invalid.length - 16)).toBe(true)
  })
})
