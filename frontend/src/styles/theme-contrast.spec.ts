// @vitest-environment happy-dom
/**
 * Lightweight WCAG contrast regression for the Editor-Final-Fix color tokens.
 *
 * Guards the tab active foreground/border and the JSON editor syntax colors
 * against every background they are actually painted on, including the
 * translucent active-line overlay composited over panel and selection colors.
 * No extra dependencies: this is a small self-contained relative-luminance
 * calculation run against the tokens read from the real stylesheet.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(__dirname, 'main.css'), 'utf8')

function block(selector: string): string {
  // Match the selector literally (including its line breaks), then capture up
  // to the first closing brace that starts a line.
  const escaped = selector
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  const match = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm').exec(css)
  if (!match) throw new Error(`theme block not found: ${selector}`)
  return match[1]
}

function token(source: string, name: string): string {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(source)
  if (!match) throw new Error(`token not found: --${name}`)
  return match[1].trim()
}

function rgb(value: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const fn = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value)
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])]
  throw new Error(`unsupported color: ${value}`)
}

function alpha(value: string): number {
  const fn = /^rgba?\([^)]*,\s*([\d.]+)\s*\)$/i.exec(value)
  return fn ? Number(fn[1]) : 1
}

function luminance([r, g, b]: [number, number, number]): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

function contrast(a: string, b: string): number {
  const la = luminance(rgb(a))
  const lb = luminance(rgb(b))
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Composite a translucent overlay color over an opaque background. */
function composite(overlay: string, background: string): string {
  const o = rgb(overlay)
  const a = alpha(overlay)
  const bg = rgb(background)
  const out = o.map((c, i) => Math.round(c * a + bg[i] * (1 - a))) as [number, number, number]
  return `rgb(${out[0]}, ${out[1]}, ${out[2]})`
}

const THEMES = [
  { name: 'blue', selector: ":root,\n:root[data-theme='blue']", panel: '--yaodoc-panel' },
  { name: 'green', selector: ":root[data-theme='green']", panel: '--yaodoc-panel' },
  { name: 'rose', selector: ":root[data-theme='rose']", panel: '--yaodoc-panel' },
  { name: 'dark', selector: ':root.dark', panel: '--yaodoc-panel' }
]

describe('theme contrast tokens · WCAG AA for tab active state and JSON editor', () => {
  for (const theme of THEMES) {
    const source = block(theme.selector)
    const get = (name: string) => token(source, name)

    it(`${theme.name}: active tab title/close foreground >= 4.5:1 and border >= 3:1 on the selected background`, () => {
      const bg = get('yaodoc-tab-active-bg')
      expect(contrast(get('yaodoc-tab-active-fg'), bg)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('yaodoc-tab-active-border'), bg)).toBeGreaterThanOrEqual(3)
      // Active, inactive and hover states must remain visually distinguishable.
      const active = bg
      const inactive = get('yaodoc-bg')
      const hover = get('yaodoc-primary-soft2')
      const encode = (c: string) => rgb(c).join(',')
      expect(new Set([active, inactive, hover].map(encode)).size).toBe(3)
    })

    it(`${theme.name}: JSON syntax tokens >= 4.5:1 on normal, active-line, selection and active-selection backgrounds`, () => {
      const panel = get('yaodoc-panel')
      const activeLineOverlay = get('yaodoc-editor-active-line-bg')
      const selection = get('yaodoc-editor-selection-bg')
      const backgrounds: Array<[string, string]> = [
        ['normal line', panel],
        ['active line', composite(activeLineOverlay, panel)],
        ['selection line', selection],
        ['active selection line', composite(activeLineOverlay, selection)]
      ]
      const tokens = [
        ['key', get('yaodoc-json-key')],
        ['string', get('yaodoc-json-str')],
        ['number', get('yaodoc-json-num')],
        ['bool', get('yaodoc-json-bool')],
        ['null', get('yaodoc-json-null')],
        ['punctuation', get('yaodoc-json-punct')]
      ]
      for (const [tokenName, color] of tokens) {
        for (const [bgName, bg] of backgrounds) {
          expect(contrast(color, bg), `${theme.name} ${tokenName} on ${bgName} (${bg})`).toBeGreaterThanOrEqual(4.5)
        }
      }
      // Keep semantic distinction: key/string/number/bool/null must stay pairwise different.
      const semantic = tokens.slice(0, 5).map(([, color]) => rgb(color).join(','))
      expect(new Set(semantic).size).toBe(semantic.length)
    })
  }
})
