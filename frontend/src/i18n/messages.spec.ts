/**
 * 翻译资源一致性：
 * - 中英文每个键的命名占位符集合一致，所有键在两种语言下均可渲染且不残留占位符；
 * - 解析层用到的键族（constraint.* / baseUrl.source.* / endpoint.paramGroups.* /
 *   schema.unresolvable.* / example.unavailable.*）覆盖全部枚举值，并在两种语言下渲染正确；
 * - 解析层输出的是语言无关的结构化描述符（不随语言变化）。
 */
import { describe, expect, it } from 'vitest'
import { messages } from './messages'
import { formatMessage, setLocale, translate } from './index'
import { constraintLabel } from './labels'
import type { MessageKey } from './index'
import { formatConstraints, type ConstraintKind } from '@/utils/schema-parse'
import { exampleUnavailable } from '@/utils/schema'
import { resolveAutomaticBaseUrl, resolveManualBaseUrl, resolveServerUrl, substituteServerVariables, type BaseUrlSource } from '@/utils/baseUrl'
import { RedirectBlockedError, RequestError, validateRequestUrl } from '@/api/request'
import type { ParameterLocation } from '@/types/openapi'

type Tree = { [key: string]: string | Tree }
const zh = messages['zh-CN'] as Tree
const en = messages['en-US'] as Tree

function leaves(obj: Tree, prefix = ''): { key: string; text: string }[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k
    return typeof v === 'string' ? [{ key: path, text: v }] : leaves(v, path)
  })
}
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('消息资源 · 占位符与可渲染性', () => {
  it.each([
    ['zh-CN', zh],
    ['en-US', en]
  ] as const)('%s：全部键可渲染，命名占位符均被插值', (locale, tree) => {
    setLocale(locale, { persist: false })
    for (const { key, text } of leaves(tree)) {
      const params = Object.fromEntries(placeholders(text).map((p) => [p, `<${p}>`]))
      const out = translate(key as MessageKey, params)
      expect(out, key).not.toBe(key)
      expect(out, key).not.toMatch(/\{\w+\}/)
      expect(out.trim().length, key).toBeGreaterThan(0)
    }
  })

  it('中英文每个键的占位符集合完全一致', () => {
    const zhLeaves = new Map(leaves(zh).map((l) => [l.key, l.text]))
    const enLeaves = new Map(leaves(en).map((l) => [l.key, l.text]))
    expect([...enLeaves.keys()].sort()).toEqual([...zhLeaves.keys()].sort())
    for (const [key, text] of zhLeaves) {
      expect(placeholders(enLeaves.get(key) ?? ''), key).toEqual(placeholders(text))
    }
  })
})

describe('消息资源 · 解析层键族覆盖', () => {
  const CONSTRAINT_KINDS: ConstraintKind[] = [
    'range', 'gt', 'gte', 'lt', 'lte', 'extra',
    'multipleOf', 'minLength', 'maxLength', 'charsRange', 'pattern',
    'minItems', 'maxItems', 'itemsRange', 'uniqueItems',
    'minProperties', 'maxProperties', 'propsRange', 'noExtraProperties',
    'enum', 'const'
  ]

  it('constraint.* 覆盖全部约束类型，且每种约束在中英文下都能正确插值', () => {
    expect(Object.keys((zh.constraint as Tree))).toEqual(CONSTRAINT_KINDS)
    const samples: Record<ConstraintKind, Parameters<typeof formatConstraints>[0]> = {
      range: { minimum: 1, maximum: 10 },
      gt: { exclusiveMinimum: 0 },
      gte: { minimum: 3 },
      lt: { exclusiveMaximum: 100 },
      lte: { maximum: 50 },
      extra: {}, // extra 项由 buildConstraints 产出，formatConstraints 不涉及
      multipleOf: { multipleOf: 5 },
      minLength: { minLength: 3 },
      maxLength: { maxLength: 32 },
      charsRange: { minLength: 3, maxLength: 32 },
      pattern: { pattern: '^[a-z]+$' },
      minItems: { minItems: 1 },
      maxItems: { maxItems: 10 },
      itemsRange: { minItems: 1, maxItems: 10 },
      uniqueItems: { uniqueItems: true },
      minProperties: { minProperties: 1 },
      maxProperties: { maxProperties: 5 },
      propsRange: { minProperties: 1, maxProperties: 5 },
      noExtraProperties: { additionalProperties: false },
      enum: {},
      const: {}
    }
    for (const kind of CONSTRAINT_KINDS) {
      const items = kind === 'enum' || kind === 'const' ? [] : formatConstraints(samples[kind])
      if (items.length) expect(items[0].kind, kind).toBe(kind)
      setLocale('zh-CN', { persist: false })
      expect(translate(`constraint.${kind}`), kind).not.toBe(`constraint.${kind}`)
      setLocale('en-US', { persist: false })
      expect(translate(`constraint.${kind}`), kind).not.toBe(`constraint.${kind}`)
    }
  })

  it('约束文本：结构化项按语言渲染，原始关键字保持不变', () => {
    const items = formatConstraints({ minLength: 3, maxLength: 32, pattern: '^[a-z]+$', multipleOf: 5 })
    setLocale('zh-CN', { persist: false })
    expect(items.map(constraintLabel)).toEqual(['必须为 5 的倍数', '3 ~ 32 个字符', '正则约束']) // 数值约束在前
    setLocale('en-US', { persist: false })
    expect(items.map(constraintLabel)).toEqual(['Must be a multiple of 5', '3 ~ 32 characters', 'Regex pattern'])
    // 原始关键字与语言无关
    expect(items[1].raw).toBe('minLength: 3, maxLength: 32')
    expect(items[2]).toEqual({ kind: 'pattern', params: {}, raw: 'pattern: "^[a-z]+$"' })
  })

  it('baseUrl.source.* 覆盖全部来源；解析错误在两种语言下渲染', () => {
    const sources: BaseUrlSource[] = ['manual', 'operation', 'path-item', 'spec', 'root-path', 'origin']
    for (const s of sources) {
      setLocale('zh-CN', { persist: false })
      expect(translate(`baseUrl.source.${s}`)).not.toBe(`baseUrl.source.${s}`)
      setLocale('en-US', { persist: false })
      expect(translate(`baseUrl.source.${s}`)).not.toBe(`baseUrl.source.${s}`)
    }
    const noDefault = substituteServerVariables({ url: 'https://{env}.example.com' })
    expect(noDefault.error).toEqual({ key: 'baseUrl.error.variableMissingDefault', params: { names: 'env' } })
    const noDefaultDeclared = substituteServerVariables({ url: 'https://{env}.example.com', variables: { env: { enum: ['a'] } } })
    expect(noDefaultDeclared.error?.key).toBe('baseUrl.error.variableNoDefault')
    expect(resolveServerUrl('http://', 'https://example.com/openapi.json').error?.key).toBe('baseUrl.error.unresolvable')
    expect(resolveServerUrl('/v1?x=1', 'https://example.com/openapi.json').error?.key).toBe('baseUrl.error.notHttpBase')
    const aggregated = resolveAutomaticBaseUrl({
      spec: null,
      pathItem: { 'x-yao-api-source': { name: '用户服务', url: 'http://svc/openapi.json' } } as never,
      operation: null,
      pageOrigin: 'https://docs.example.com',
      rootPath: '',
      openapiUrl: '/openapi.json'
    })
    expect(aggregated.error).toEqual({ key: 'baseUrl.error.aggregatedNoServers', params: { name: '用户服务' } })
    expect(resolveManualBaseUrl('javascript:alert(1)', 'https://docs.example.com')?.error?.key).toBe('baseUrl.error.manualNonHttp')
    expect(resolveManualBaseUrl('localhost:9000/custom', 'https://docs.example.com')?.error?.key).toBe('baseUrl.error.manualInvalid')
    // 渲染随语言切换，参数（变量名 / 服务名）保持原样
    setLocale('zh-CN', { persist: false })
    expect(formatMessage(noDefault.error)).toBe('服务器地址变量未定义默认值：env')
    expect(formatMessage(aggregated.error)).toContain('「用户服务」')
    setLocale('en-US', { persist: false })
    expect(formatMessage(noDefault.error)).toBe('Server URL variable has no default value: env')
    expect(formatMessage(aggregated.error)).toContain('"用户服务"')
  })

  it('endpoint.paramGroups.* 覆盖全部参数位置', () => {
    const locations: ParameterLocation[] = ['path', 'query', 'header', 'cookie']
    setLocale('en-US', { persist: false })
    expect(locations.map((l) => translate(`endpoint.paramGroups.${l}`))).toEqual(['Path Params', 'Query Params', 'Header Params', 'Cookie Params'])
    setLocale('zh-CN', { persist: false })
    expect(locations.map((l) => translate(`endpoint.paramGroups.${l}`))).toEqual(['Path 参数', 'Query 参数', 'Header 参数', 'Cookie 参数'])
  })

  it('schema.unresolvable.* / example.unavailable.* 覆盖全部原因并随语言切换', () => {
    // 解析层原因 'wrong-kind' / 'not-found' / 'cyclic-self' 分别映射到 wrongKind / missing 键（见 SchemaFieldTable）
    const reasons = ['external', 'unsupported', 'wrongKind', 'missing'] as const
    const unavailable = ['no-schema', 'untyped', 'unresolved-ref', 'never', 'no-branch'] as const
    for (const r of reasons) {
      setLocale('zh-CN', { persist: false })
      expect(translate(`schema.unresolvable.${r}`)).not.toBe(`schema.unresolvable.${r}`)
      setLocale('en-US', { persist: false })
      expect(translate(`schema.unresolvable.${r}`)).not.toBe(`schema.unresolvable.${r}`)
    }
    const d = exampleUnavailable('untyped')
    expect(d).toEqual({ key: 'example.unavailable.untyped' })
    setLocale('zh-CN', { persist: false })
    expect(formatMessage(d)).toBe('Schema 无类型约束（any），无可靠示例')
    setLocale('en-US', { persist: false })
    expect(formatMessage(d)).toBe('Schema has no type constraint (any); no reliable example')
    for (const r of unavailable) {
      const descriptor = exampleUnavailable(r)
      expect(descriptor).toEqual({ key: `example.unavailable.${r}` })
      setLocale('zh-CN', { persist: false })
      expect(translate(descriptor.key)).not.toBe(descriptor.key)
      setLocale('en-US', { persist: false })
      expect(translate(descriptor.key)).not.toBe(descriptor.key)
    }
  })

  it('请求层错误以描述符抛出，不透出底层消息，并随语言切换', () => {
    const redirect = new RedirectBlockedError('https://a.test/x')
    expect(isDescriptor(redirect.descriptor)).toBe(true)
    expect(redirect.message).toBe('request.error.redirectBlocked')
    expect(redirect).toBeInstanceOf(RequestError)
    const invalid = validateRequestUrl('javascript:alert(1)')
    expect(invalid).toEqual({ key: 'request.error.invalidUrl', params: { url: 'javascript:alert(1)' } })
    setLocale('zh-CN', { persist: false })
    expect(formatMessage(redirect.descriptor)).toContain('已阻止自动跟随')
    expect(formatMessage(invalid)).toContain('仅支持 http / https')
    expect(formatMessage({ key: 'request.error.bodyOnGetHead' })).toContain('GET / HEAD 请求携带请求体')
    expect(formatMessage({ key: 'request.error.network', params: { url: 'https://a.test' } })).toContain('CSP 白名单')
    setLocale('en-US', { persist: false })
    expect(formatMessage(redirect.descriptor)).toContain('automatic following is blocked')
    expect(formatMessage(invalid)).toContain('only http / https')
    expect(formatMessage({ key: 'request.error.bodyOnGetHead' })).toContain('GET / HEAD')
    expect(formatMessage({ key: 'request.error.network', params: { url: 'https://a.test' } })).toContain('CSP allow-list')
    setLocale('zh-CN', { persist: false })
  })
})

function isDescriptor(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'key' in value
}
