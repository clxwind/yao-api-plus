import { describe, expect, it } from 'vitest'
import {
  detectBodyMedia,
  isJsonMediaType,
  jsonMediaPriority,
  mediaTypeEssence,
  pickPreferredBodyMedia,
  selectDeclaredMediaType
} from './body-media'

describe('body-media · normalized media-type detection and deterministic selection', () => {
  it('normalizes trim, case and parameters for detection while recognizing canonical/vendor JSON', () => {
    expect(mediaTypeEssence('  Application/JSON ; Charset=UTF-8 ')).toBe('application/json')
    expect(detectBodyMedia('application/json')).toEqual({ mode: 'raw', rawType: 'json' })
    expect(detectBodyMedia('application/json; charset=utf-8')).toEqual({ mode: 'raw', rawType: 'json' })
    expect(detectBodyMedia(' Application/vnd.api+json ; profile="x" ')).toEqual({ mode: 'raw', rawType: 'json' })
    expect(detectBodyMedia('multipart/form-data; boundary=abc')).toEqual({ mode: 'form-data', rawType: 'json' })
    expect(detectBodyMedia('Application/XML; charset=utf-8')).toEqual({ mode: 'raw', rawType: 'xml' })
    expect(detectBodyMedia('text/plain; charset=utf-8')).toEqual({ mode: 'raw', rawType: 'text' })
    expect(isJsonMediaType('text/plain')).toBe(false)
    expect(isJsonMediaType('application/xml')).toBe(false)
  })

  it('uses canonical application/json > parameterized application/json > vendor +json priority', () => {
    expect(jsonMediaPriority('application/json')).toBe(0)
    expect(jsonMediaPriority('Application/JSON; charset=utf-8')).toBe(1)
    expect(jsonMediaPriority('application/problem+json')).toBe(2)
    expect(jsonMediaPriority('application/xml')).toBe(Number.POSITIVE_INFINITY)
    const types = [
      'text/plain',
      'application/problem+json',
      'application/json; charset=utf-8',
      'application/json',
      'application/vnd.api+json'
    ]
    expect(selectDeclaredMediaType(types, 'raw', 'json')).toBe('application/json')
    expect(pickPreferredBodyMedia(types)).toBe('application/json')
    expect(selectDeclaredMediaType(types.filter((x) => x !== 'application/json'), 'raw', 'json')).toBe('application/json; charset=utf-8')
    expect(selectDeclaredMediaType(types.slice(0, 2), 'raw', 'json')).toBe('application/problem+json')
    // Declaration order is the stable tie-breaker among equal-priority vendor types.
    expect(selectDeclaredMediaType(['application/vnd.b+json', 'application/vnd.a+json'], 'raw', 'json')).toBe('application/vnd.b+json')
  })

  it('initial selection prefers JSON over text/form regardless of declaration order, and preserves original strings', () => {
    expect(pickPreferredBodyMedia(['text/plain', 'application/vnd.demo+json'])).toBe('application/vnd.demo+json')
    expect(pickPreferredBodyMedia(['text/plain; charset=utf-8', 'application/xml'])).toBe('text/plain; charset=utf-8')
    expect(pickPreferredBodyMedia(['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x'])).toBe('multipart/form-data; boundary=x')
    expect(selectDeclaredMediaType(['application/json; charset=utf-8'], 'raw', 'json')).toBe('application/json; charset=utf-8')
  })

  it('never falls back to unrelated XML/multipart/text media for a JSON selection', () => {
    expect(selectDeclaredMediaType(['application/xml'], 'raw', 'json')).toBeUndefined()
    expect(selectDeclaredMediaType(['multipart/form-data'], 'raw', 'json')).toBeUndefined()
    expect(selectDeclaredMediaType(['text/plain'], 'raw', 'json')).toBeUndefined()
    expect(selectDeclaredMediaType(['text/plain', 'application/xml', 'image/png'], 'raw', 'json')).toBeUndefined()
  })

  it('selects matching declared media for non-JSON raw modes and form modes without cross-mode leakage', () => {
    const types = ['text/plain; charset=utf-8', 'application/xml; charset=utf-8', 'multipart/form-data; boundary=x', 'application/x-www-form-urlencoded; charset=utf-8']
    expect(selectDeclaredMediaType(types, 'raw', 'text')).toBe('text/plain; charset=utf-8')
    expect(selectDeclaredMediaType(types, 'raw', 'xml')).toBe('application/xml; charset=utf-8')
    expect(selectDeclaredMediaType(types, 'raw', 'html')).toBeUndefined()
    expect(selectDeclaredMediaType(types, 'form-data', 'json')).toBe('multipart/form-data; boundary=x')
    expect(selectDeclaredMediaType(types, 'x-www-form-urlencoded', 'json')).toBe('application/x-www-form-urlencoded; charset=utf-8')
  })
})
