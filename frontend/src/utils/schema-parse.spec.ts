/**
 * 统一 OpenAPI / Schema 解析层测试基线。
 *
 * 数据来源：
 * - demo-openapi.json：丰富版演示应用经 YaoDoc 端点实际返回的 OpenAPI 快照（真实案例）；
 * - schema-features.openapi.json：演示应用无法自然生成的特性夹具（循环引用、allOf/oneOf、
 *   3.1 type 数组、外部引用、PathItem 参数覆盖、多 Content-Type 等）；
 * - openapi-30.openapi.json / openapi-31.openapi.json：合法的 3.0.3 与 3.1.0 版本语义夹具
 *   （nullable 生效条件、$ref 同级字段规则、JSON Pointer 范围、$anchor 不支持标记等）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { OpenAPISpec, OperationObject } from '@/types/openapi'
import {
  buildRootFieldNode,
  detectSpecVersion,
  displayTypeText,
  evaluateNullable,
  inspectSchema,
  isDocumentRef,
  isExternalRef,
  isInternalRef,
  isUnsupportedRef,
  preferredContentType,
  resolveJsonPointer,
  resolveOperationParameters,
  resolveRequestBody,
  resolveResponses,
  resolveSchema
} from './schema-parse'
import { exampleUnavailable, generateExample, generateExampleResult, schemaTypeName } from './schema'
import { constraintLabel, formatMessage } from '@/i18n'
import { useLocale } from '@/test/helpers'
import demoSpecJson from './__fixtures__/demo-openapi.json'
import featuresJson from './__fixtures__/schema-features.openapi.json'
import v30Json from './__fixtures__/openapi-30.openapi.json'
import v31Json from './__fixtures__/openapi-31.openapi.json'

const demo = demoSpecJson as unknown as OpenAPISpec
const fx = featuresJson as unknown as OpenAPISpec
const v30 = v30Json as unknown as OpenAPISpec
const v31 = v31Json as unknown as OpenAPISpec

const S = (name: string) => ({ $ref: `#/components/schemas/${name}` }) as unknown as JSONSchemaType
type JSONSchemaType = NonNullable<Parameters<typeof inspectSchema>[0]>

// 约束文本断言经 constraintLabel 按当前语言渲染：固定为简体中文
beforeEach(() => {
  useLocale('zh-CN')
})

// ---------------------------------------------------------------------------
// 基础判定
// ---------------------------------------------------------------------------
describe('引用判定', () => {
  it('区分文档内（JSON Pointer / 空片段）/ 外部 / 暂不支持的引用形式', () => {
    expect(isInternalRef('#/components/schemas/A')).toBe(true)
    expect(isDocumentRef('#')).toBe(true)
    expect(isInternalRef('#')).toBe(true)
    expect(isExternalRef('#/components/schemas/A')).toBe(false)
    expect(isExternalRef('#')).toBe(false)
    expect(isExternalRef('https://example.com/s.json#/A')).toBe(true)
    expect(isExternalRef('./other.json#/A')).toBe(true)
    expect(isExternalRef('/abs/other.json#/A')).toBe(true)
    expect(isExternalRef('other.json')).toBe(true)
    // 3.1 $anchor：文档内但暂不支持，不应误标为外部
    expect(isUnsupportedRef('#Foo')).toBe(true)
    expect(isExternalRef('#Foo')).toBe(false)
    expect(isDocumentRef('#Foo')).toBe(false)
    expect(isInternalRef(undefined)).toBe(false)
  })

  it('resolveJsonPointer 支持 ~0 / ~1 转义、RFC 6901 百分号解码、空片段指向整个文档', () => {
    const spec = { components: { schemas: { 'a/b': { type: 'string' }, 'c~d': { type: 'number' }, 'By Name': { type: 'boolean' } } } } as unknown as OpenAPISpec
    expect(resolveJsonPointer(spec, '#/components/schemas/a~1b')).toEqual({ type: 'string' })
    expect(resolveJsonPointer(spec, '#/components/schemas/c~0d')).toEqual({ type: 'number' })
    expect(resolveJsonPointer(spec, '#/components/schemas/By%20Name')).toEqual({ type: 'boolean' })
    expect(resolveJsonPointer(spec, '#')).toBe(spec)
    expect(resolveJsonPointer(spec, '#/nope')).toBeUndefined()
    expect(resolveJsonPointer(spec, 'https://x#/a')).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// $ref 解析
// ---------------------------------------------------------------------------
describe('resolveSchema', () => {
  it('解析 schema 引用链并记录 refChain', () => {
    // Tree.left -> Node（单层）
    const r = resolveSchema(S('Node'), fx)
    expect(r.unresolvable).toBe(false)
    expect(r.refName).toBe('Node')
    expect(r.refChain).toEqual(['#/components/schemas/Node'])
  })

  it('不存在的引用 → unresolvable + not-found，不伪造类型', () => {
    const r = resolveSchema(S('NotFound'), fx)
    expect(r.unresolvable).toBe(true)
    expect(r.reason).toBe('not-found')
    expect(r.schema).toBeUndefined()
  })

  it('外部引用 → unresolvable + external（不自动联网）', () => {
    const r = resolveSchema({ $ref: 'https://example.com/schema.json#/Foo' } as JSONSchemaType, fx)
    expect(r.unresolvable).toBe(true)
    expect(r.reason).toBe('external')
  })

  it('对象引用按形状校验：schema 节点不能当 parameter 解析（wrong-kind，而非按路径前缀拒绝）', () => {
    const r = resolveSchema({ $ref: '#/components/schemas/Node' } as unknown as JSONSchemaType, fx, 'parameter')
    expect(r.unresolvable).toBe(true)
    expect(r.reason).toBe('wrong-kind')
  })

  it('文档内 JSON Pointer 不限于 components：跨位置引用 parameter 可解析', () => {
    const r = resolveSchema({ $ref: '#/paths/~1x/get/parameters/0' } as unknown as JSONSchemaType, v30, 'parameter')
    expect(r.unresolvable).toBe(false)
    expect((r.schema as unknown as { name: string }).name).toBe('shared')
    // 百分号编码的 components 键
    const r2 = resolveSchema({ $ref: '#/components/parameters/By%20Name' } as unknown as JSONSchemaType, v30, 'parameter')
    expect(r2.unresolvable).toBe(false)
    expect(r2.refName).toBe('By Name')
    expect((r2.schema as unknown as { name: string }).name).toBe('encoded')
  })

  it('3.1 $anchor 引用 → unsupported（文档内但暂不支持，不伪造、不误标 external）', () => {
    const r = resolveSchema(S('RefToAnchor'), v31)
    expect(r.unresolvable).toBe(true)
    expect(r.reason).toBe('unsupported')
    expect(r.ref).toBe('#Foo')
  })

  it('空片段 `#` 指向整个文档（可解析，作为 schema 时等价于无约束对象）', () => {
    const r = resolveSchema(S('RefToWholeDoc'), v31)
    expect(r.unresolvable).toBe(false)
    expect(r.schema).toBe(v31)
  })

  it('引用链自环 A→B→A 被识别为 cyclic-self', () => {
    const spec = {
      components: { schemas: { A: { $ref: '#/components/schemas/B' }, B: { $ref: '#/components/schemas/A' } } }
    } as unknown as OpenAPISpec
    const r = resolveSchema(S('A'), spec)
    expect(r.unresolvable).toBe(true)
    expect(r.reason).toBe('cyclic-self')
  })
})

// ---------------------------------------------------------------------------
// 可空性三态
// ---------------------------------------------------------------------------
describe('evaluateNullable（三态）', () => {
  it('3.1 type 数组含 null → true', () => {
    const s = fx.components!.schemas!['LegacyNullable'] as any
    expect(evaluateNullable(s.properties.type_array_nullable, fx)).toBe(true)
  })

  it('3.1 type 数组（必填字段）含 null → true', () => {
    const s = fx.components!.schemas!['LegacyNullable'] as any
    expect(evaluateNullable(s.properties.required_nullable, fx)).toBe(true)
  })

  it('明确类型且不含 null → false', () => {
    const s = fx.components!.schemas!['LegacyNullable'] as any
    expect(evaluateNullable(s.properties.legacy_optional_not_null, fx)).toBe(false)
  })

  it('anyOf 含 null 分支 → true；全部非 null → false', () => {
    expect(evaluateNullable({ anyOf: [{ type: 'boolean' }, { type: 'null' }] }, fx)).toBe(true)
    expect(evaluateNullable({ anyOf: [{ type: 'boolean' }, { type: 'string' }] }, fx)).toBe(false)
  })

  it('allOf：任一分支禁止 null → false', () => {
    expect(evaluateNullable({ allOf: [{ type: 'string' }, { nullable: true }] }, fx)).toBe(false)
  })

  it('无类型约束（空 schema / 仅注解 / true）→ true（允许任意值包括 null）', () => {
    expect(evaluateNullable({}, fx)).toBe(true)
    expect(evaluateNullable({ title: 'Value', description: 'x' }, fx)).toBe(true)
    expect(evaluateNullable(true, fx)).toBe(true)
    expect(evaluateNullable(false, fx)).toBe(false)
  })

  it('enum / const 决定可空', () => {
    expect(evaluateNullable({ enum: ['a', null] }, fx)).toBe(true)
    expect(evaluateNullable({ enum: ['a'] }, fx)).toBe(false)
    expect(evaluateNullable({ const: null }, fx)).toBe(true)
    expect(evaluateNullable({ const: 'x' }, fx)).toBe(false)
  })

  it('通过 $ref 判定可空', () => {
    expect(evaluateNullable(S('NotFound'), fx)).toBeUndefined()
    const spec = { components: { schemas: { N: { type: ['string', 'null'] } } } } as unknown as OpenAPISpec
    expect(evaluateNullable(S('N'), spec)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 类型文本
// ---------------------------------------------------------------------------
describe('schemaTypeText / displayTypeText', () => {
  it('保留 type 数组联合；3.0 nullable 生效，3.1 忽略已移除的 nullable', () => {
    expect(displayTypeText({ type: ['integer', 'null'] }, fx)).toBe('integer | null')
    expect(displayTypeText({ type: 'string', nullable: true }, v30)).toBe('string | null')
    expect(displayTypeText({ type: 'string', nullable: true }, v31)).toBe('string')
    // 3.0 中 nullable 无同级 type 时不生效 → any
    expect(displayTypeText({ nullable: true }, v30)).toBe('any')
  })

  it('组合关键字按原语义显示，不扁平化', () => {
    expect(displayTypeText({ allOf: [{ type: 'string' }, { minLength: 1 }] }, fx)).toBe('allOf')
    expect(displayTypeText({ anyOf: [{ type: 'string' }, { type: 'null' }] }, fx)).toBe('anyOf')
    expect(displayTypeText({ oneOf: [{ type: 'string' }, { type: 'integer' }] }, fx)).toBe('oneOf')
  })

  it('any / never / enum / const / unresolved', () => {
    expect(displayTypeText({}, fx)).toBe('any')
    expect(displayTypeText(true, fx)).toBe('any')
    expect(displayTypeText(false, fx)).toBe('never')
    expect(displayTypeText({ enum: ['a', 'b'] }, fx)).toBe('enum(string)')
    expect(displayTypeText({ const: 1 }, fx)).toBe('const(number)')
    expect(displayTypeText(S('NotFound'), fx)).toBe('#/components/schemas/NotFound (unresolved)')
  })

  it('旧 schemaTypeName 不再对 anyOf / 字典 / 空值返回 "-"', () => {
    expect(schemaTypeName({ anyOf: [{ type: 'boolean' }, { type: 'null' }] }, fx)).toBe('anyOf')
    expect(schemaTypeName({ type: 'object', additionalProperties: true }, fx)).toBe('object')
    expect(schemaTypeName({}, fx)).toBe('any')
    expect(schemaTypeName(undefined)).toBe('-')
  })
})

// ---------------------------------------------------------------------------
// OpenAPI 3.0 / 3.1 版本语义
// ---------------------------------------------------------------------------
describe('版本检测与 3.0 / 3.1 差异', () => {
  it('detectSpecVersion', () => {
    expect(detectSpecVersion(v30)).toBe('3.0')
    expect(detectSpecVersion(v31)).toBe('3.1')
    expect(detectSpecVersion(demo)).toBe('3.1')
    expect(detectSpecVersion(fx)).toBe('3.1')
    expect(detectSpecVersion(null)).toBeUndefined()
    expect(detectSpecVersion({ openapi: '2.0' } as unknown as OpenAPISpec)).toBeUndefined()
    expect(detectSpecVersion({} as unknown as OpenAPISpec)).toBeUndefined()
  })

  describe('3.0 nullable 仅在同级显式 type 时生效；与 enum / const 合取', () => {
    it('{type, nullable:true} → true', () => {
      expect(evaluateNullable(S('NullableWithType'), v30)).toBe(true)
    })
    it('{nullable:true} 无 type → 不生效（any 允许 null 并非因 nullable）；类型文本为 any', () => {
      expect(evaluateNullable(S('NullableNoType'), v30)).toBe(true)
      expect(displayTypeText(S('NullableNoType'), v30)).toBe('any')
    })
    it('{type, nullable:true, enum 排除 null} → false（enum 与放宽后的 type 合取）', () => {
      expect(evaluateNullable(S('NullableEnumExcludesNull'), v30)).toBe(false)
    })
    it('{type, nullable, enum 含 null} → true；{type, enum 含 null} 无 nullable → false（type 严格合取）', () => {
      expect(evaluateNullable(S('EnumIncludesNull'), v30)).toBe(true)
      expect(evaluateNullable(S('EnumIncludesNullNoNullable'), v30)).toBe(false)
    })
    it('3.1 文档中 nullable 已移除：{type:string, nullable:true} → false', () => {
      expect(evaluateNullable(S('NullableKeywordIgnored'), v31)).toBe(false)
    })
    it('3.1 type 数组含 null 但 enum / const 排除 → false', () => {
      expect(evaluateNullable(S('TypeArrayEnumExcludesNull'), v31)).toBe(false)
      expect(evaluateNullable(S('TypeArrayConstExcludesNull'), v31)).toBe(false)
      expect(evaluateNullable(S('TypeArrayNullable'), v31)).toBe(true)
    })
  })

  describe('$ref 同级字段规则：3.0 Reference Object 忽略；3.1 Schema Object 合取', () => {
    it('3.0：同级 type 被忽略 → 被引用 any → true', () => {
      expect(evaluateNullable(S('RefSiblingIgnored'), v30)).toBe(true)
    })
    it('3.1：同级 type 与被引用 schema 合取 → false', () => {
      expect(evaluateNullable(S('RefSiblingConjunction'), v31)).toBe(false)
    })
    it('3.1：同级 nullable 非关键字 → 忽略 → 被引用 any → true', () => {
      expect(evaluateNullable(S('RefSiblingNullableIgnored'), v31)).toBe(true)
    })
    it('3.1：同级 enum 排除 null → false', () => {
      expect(evaluateNullable(S('RefSiblingEnum'), v31)).toBe(false)
    })
    it('3.1：多跳引用链上每一跳的同级约束都参与合取', () => {
      // ChainA: {$ref: ChainB, enum:[a]} → ChainB: {$ref: Any, type:[string,null]} → Any
      const r = resolveSchema(S('ChainA'), v31)
      expect(r.siblings).toEqual([{ enum: ['a'] }, { type: ['string', 'null'] }])
      expect(evaluateNullable(S('ChainA'), v31)).toBe(false) // any ∧ (string|null) ∧ enum(a) → enum 排除 null
      expect(evaluateNullable(S('ChainB'), v31)).toBe(true) // any ∧ (string|null)
      expect(evaluateNullable(S('ChainOk'), v31)).toBe(true) // 仅注解的同级字段不影响
    })
    it('注解：3.0 仅读取同级 description（忽略 default）；3.1 全部同级注解优先', () => {
      expect(inspectSchema(S('RefSiblingIgnored'), v30).description).toBe(
        '3.0 下同级 type 被忽略；description 被主流工具读取'
      )
      const withDefault = {
        ...v30,
        components: { ...v30.components, schemas: { ...v30.components!.schemas, WithDefault: { $ref: '#/components/schemas/PlainStr', default: 'x' } } }
      } as OpenAPISpec
      expect(inspectSchema(S('WithDefault'), withDefault).default).toEqual({ has: false })
      const withDefault31 = {
        ...v31,
        components: { schemas: { ...v31.components!.schemas, WithDefault: { $ref: '#/components/schemas/PlainStr', default: 'x' } } }
      } as OpenAPISpec
      expect(inspectSchema(S('WithDefault'), withDefault31).default).toEqual({ has: true, value: 'x' })
    })
  })

  describe('oneOf：null 合法当且仅当恰好一个分支允许 null', () => {
    it('恰好一支允许 → true', () => {
      expect(evaluateNullable(S('OneOfExactlyOneNullable'), v30)).toBe(true)
      expect(evaluateNullable(S('OneOfExactlyOneNullable'), v31)).toBe(true)
    })
    it('两支允许 → false（null 匹配两支，违反 exactly-one；anyOf 同数据为 true）', () => {
      expect(evaluateNullable(S('OneOfTwoNullable'), v30)).toBe(false)
      expect(evaluateNullable(S('OneOfTwoNullable'), v31)).toBe(false)
      expect(
        evaluateNullable({ anyOf: [{ type: ['string', 'null'] }, { type: ['integer', 'null'] }] }, v31)
      ).toBe(true)
      expect(
        evaluateNullable({ oneOf: [{ type: ['string', 'null'] }, { type: ['integer', 'null'] }] }, v31)
      ).toBe(false)
    })
    it('无分支允许 → false', () => {
      expect(evaluateNullable(S('OneOfNoneNullable'), v30)).toBe(false)
      expect(evaluateNullable(S('OneOfNoneNullable'), v31)).toBe(false)
    })
    it('一支允许 + 一支未知 → undefined；一支未知 + 一支禁止 → undefined', () => {
      expect(evaluateNullable(S('OneOfOneNullableOneUnknown'), v30)).toBeUndefined()
      expect(evaluateNullable(S('OneOfOneNullableOneUnknown'), v31)).toBeUndefined()
      expect(evaluateNullable(S('OneOfUnknownAndFalse'), v31)).toBeUndefined()
    })
  })

  describe('同级关键字合取；不约束 null 的关键字不参与判定', () => {
    it('allOf 合取：分支 enum 排除 null → false；包含 → true', () => {
      expect(evaluateNullable(S('AllOfMixed'), v30)).toBe(true)
      expect(evaluateNullable(S('AllOfExcludes'), v30)).toBe(false)
      expect(evaluateNullable(S('AllOfMixed'), v31)).toBe(true)
      expect(evaluateNullable(S('AllOfExcludes'), v31)).toBe(false)
    })
    it('not 取反：not(any) → false，not(string) → true，未知保持未知', () => {
      expect(evaluateNullable(S('NotAny'), v30)).toBe(false)
      expect(evaluateNullable(S('NotString'), v30)).toBe(true)
      expect(evaluateNullable({ not: { $ref: '#/components/schemas/Missing' } }, v30)).toBeUndefined()
    })
    it('properties / format 不约束 null；{type:object, nullable, properties} → true', () => {
      expect(evaluateNullable(S('TypeOnlyProperties'), v31)).toBe(true)
      expect(evaluateNullable(S('OnlyProperties'), v30)).toBe(true)
      expect(evaluateNullable({ type: 'string', format: 'date-time' }, v30)).toBe(false)
    })
    it('const：null → true；非 null → false', () => {
      expect(evaluateNullable(S('ConstNull'), v31)).toBe(true)
      expect(evaluateNullable(S('ConstNotNull'), v31)).toBe(false)
    })
    it('type 存在但无法识别 → 未知', () => {
      expect(evaluateNullable({ type: 'unknown-type' } as unknown as JSONSchemaType, v31)).toBeUndefined()
    })
  })

  describe('参数合并中的文档内 JSON Pointer 引用', () => {
    it('通过 #/paths/~1x/get/parameters/0 跨位置引用参数；百分号编码键可解析；schema 误作 parameter 标记', () => {
      const pathItem = v30.paths['/y']
      const params = resolveOperationParameters(pathItem, pathItem.get, v30)
      const byName = Object.fromEntries(params.map((p) => [p.name, p]))
      expect(byName.shared.ref).toBe('#/paths/~1x/get/parameters/0')
      expect(byName.shared.info.format).toBe('uuid')
      expect(byName.encoded.ref).toBe('#/components/parameters/By%20Name')
      const ghost = params.find((p) => p.unresolvable)!
      expect(ghost.ref).toBe('#/components/schemas/PlainStr')
    })
  })
})

// ---------------------------------------------------------------------------
// inspectSchema
// ---------------------------------------------------------------------------
describe('inspectSchema', () => {
  it('ConfigUpdate.value：Any 字段 → isAny、nullable=true、无 default、保留描述', () => {
    const s = fx.components!.schemas!['ConfigUpdate'] as any
    const info = inspectSchema(s.properties.value, fx)
    expect(info.isAny).toBe(true)
    expect(info.nullable).toBe(true)
    expect(info.default.has).toBe(false)
    expect(info.description).toBe('配置值（Any）')
    expect(info.title).toBe('Value')
  })

  it('显式 default: null 与无 default 可区分', () => {
    const s = fx.components!.schemas!['OrderCreate'] as any
    const remark = inspectSchema(s.properties.remark, fx)
    expect(remark.default).toEqual({ has: true, value: null })
    expect(remark.nullable).toBe(true)
    const userId = inspectSchema(s.properties.user_id, fx)
    expect(userId.default.has).toBe(false)
    expect(userId.nullable).toBe(false)
    expect(userId.constraints.items).toEqual([{ kind: 'gt', params: { value: 0 }, raw: 'exclusiveMinimum: 0' }])
  })

  it('required 字段列表来自 schema，而非与 nullable 混淆', () => {
    const info = inspectSchema(S('LegacyNullable'), fx)
    expect(info.requiredFields).toEqual(['required_nullable'])
  })

  it('deprecated / readOnly / writeOnly / format / contentMediaType', () => {
    const s = fx.components!.schemas!['LegacyNullable'] as any
    const d = inspectSchema(s.properties.deprecated_field, fx)
    expect(d.deprecated).toBe(true)
    expect(d.readOnly).toBe(true)
    expect(d.writeOnly).toBe(false)
    const multipart = (fx.paths['/items/{id}'].post!.requestBody as any).content['multipart/form-data'].schema
    const f = inspectSchema(multipart.properties.file, fx)
    expect(f.format).toBe('binary')
    expect(f.contentMediaType).toBe('application/octet-stream')
  })

  it('组合分支原样保留，分支内约束不被合并', () => {
    const s = fx.components!.schemas!['LegacyNullable'] as any
    const info = inspectSchema(s.properties.all_of_field, fx)
    expect(info.combinators!.allOf).toHaveLength(2)
    expect(info.combinators!.allOf![0].typeText).toBe('string')
    expect(info.combinators!.allOf![0].raw).toEqual({ type: 'string', minLength: 2 })
  })

  it('$ref 同级注解（3.1）优先于被引用 schema 的同名注解；无同级注解时读取目标', () => {
    const spec = {
      components: {
        schemas: {
          Role: { type: 'string', enum: ['a', 'b'], title: 'Role', default: 'a', description: '目标描述' }
        }
      }
    } as unknown as OpenAPISpec
    const withSibling = inspectSchema(
      { $ref: '#/components/schemas/Role', default: 'b', description: '使用点描述' } as JSONSchemaType,
      spec
    )
    expect(withSibling.default).toEqual({ has: true, value: 'b' })
    expect(withSibling.description).toBe('使用点描述')
    expect(withSibling.title).toBe('Role') // 无同级 title，回落到目标
    expect(withSibling.enumValues).toEqual(['a', 'b']) // enum 属约束，不做同级覆盖
    const withoutSibling = inspectSchema(S('Role'), spec)
    expect(withoutSibling.default).toEqual({ has: true, value: 'a' })
    expect(withoutSibling.description).toBe('目标描述')
  })
})

// ---------------------------------------------------------------------------
// FieldNode 构建
// ---------------------------------------------------------------------------
describe('buildFieldNode / buildObjectFields', () => {
  it('ConfigUpdate → 两个字段：value(any, 必填, 可空) / description(anyOf, 非必填, 可空)', () => {
    const root = buildRootFieldNode(S('ConfigUpdate'), fx)
    expect(root.kind).toBe('object')
    expect(root.modelName).toBe('ConfigUpdate')
    expect(root.children).toHaveLength(2)
    const [value, description] = root.children!
    expect(value.name).toBe('value')
    expect(value.kind).toBe('any')
    expect(value.required).toBe(true)
    expect(value.nullable).toBe(true)
    expect(value.description).toBe('配置值（Any）')
    expect(description.kind).toBe('combinator')
    expect(description.required).toBe(false)
    expect(description.nullable).toBe(true)
    expect(Object.keys(description.candidates!)).toEqual(['anyOf'])
    expect(description.candidates!.anyOf!.map((c) => c.typeText)).toEqual(['string', 'null'])
  })

  it('OrderCreate → 数组元素解引用 OrderItem，两层 $ref 正确展开', () => {
    const root = buildRootFieldNode(S('OrderCreate'), fx)
    const items = root.children!.find((c) => c.name === 'items')!
    expect(items.kind).toBe('array')
    expect(items.constraints.map(constraintLabel)).toContain('至少 1 项')
    expect(items.children).toHaveLength(1)
    const item = items.children![0]
    expect(item.name).toBe('[item]')
    expect(item.path).toBe('$.items[]')
    expect(item.kind).toBe('object')
    expect(item.modelName).toBe('OrderItem')
    expect(item.children!.map((c) => c.name)).toEqual(['product_id', 'quantity'])
    const qty = item.children!.find((c) => c.name === 'quantity')!
    expect(qty.required).toBe(true)
    expect(qty.nullable).toBe(false)
    expect(qty.constraints.map(constraintLabel)).toEqual(['1 ~ 999'])
  })

  it('显式 default: null 字段：has=true 且 value=null', () => {
    const root = buildRootFieldNode(S('LegacyNullable'), fx)
    const f = root.children!.find((c) => c.name === 'explicit_null_default')!
    expect(f.default).toEqual({ has: true, value: null })
    expect(f.nullable).toBe(true)
  })

  it('递归模型 Node：children 展开后遇到同路径引用标记 recursive，不无限递归', () => {
    const root = buildRootFieldNode(S('Node'), fx)
    const children = root.children!.find((c) => c.name === 'children')!
    expect(children.kind).toBe('array')
    const inner = children.children![0]
    expect(inner.kind).toBe('recursive')
    expect(inner.ref).toBe('#/components/schemas/Node')
    // parent 字段直接引用自身：同样 recursive
    const parent = root.children!.find((c) => c.name === 'parent')!
    expect(parent.kind).toBe('recursive')
  })

  it('同一模型被多个兄弟字段复用（Tree.left / Tree.right）不误判为循环', () => {
    const root = buildRootFieldNode(S('Tree'), fx)
    const left = root.children!.find((c) => c.name === 'left')!
    const right = root.children!.find((c) => c.name === 'right')!
    expect(left.kind).toBe('object')
    expect(right.kind).toBe('object')
    expect(left.modelName).toBe('Node')
    expect(right.modelName).toBe('Node')
    // 两处各自能展开到 Node 的字段
    expect(left.children!.map((c) => c.name)).toEqual(['name', 'children', 'parent'])
    expect(right.children!.map((c) => c.name)).toEqual(['name', 'children', 'parent'])
  })

  it('互相引用 Circular ↔ CircularB 在路径上成环时标记 recursive', () => {
    const root = buildRootFieldNode(S('Circular'), fx)
    const a = root.children![0]
    expect(a.modelName).toBe('CircularB')
    const back = a.children![0]
    expect(back.kind).toBe('recursive')
    expect(back.ref).toBe('#/components/schemas/Circular')
  })

  it('字典 additionalProperties 为 schema → dictionary + [value]', () => {
    const root = buildRootFieldNode(S('Dict'), fx)
    expect(root.kind).toBe('dictionary')
    expect(root.children![0].name).toBe('[value]')
    expect(root.children![0].modelName).toBe('OrderItem')
  })

  it('additionalProperties: true 的对象仍是普通 object', () => {
    const root = buildRootFieldNode(S('DictBool'), fx)
    expect(root.kind).toBe('object')
  })

  it('对象内 additionalProperties 为 schema 时追加 [additional] 节点', () => {
    const spec = {
      components: {
        schemas: { Mixed: { type: 'object', properties: { a: { type: 'string' } }, additionalProperties: { type: 'integer' } } }
      }
    } as unknown as OpenAPISpec
    const root = buildRootFieldNode(S('Mixed'), spec)
    expect(root.kind).toBe('object')
    expect(root.children!.map((c) => c.name)).toEqual(['a', '[additional]'])
  })

  it('布尔 schema：true → any，false → never', () => {
    const root = buildRootNode(S('LegacyNullable'), fx)
    const anyF = root.children!.find((c) => c.name === 'any_field')!
    const neverF = root.children!.find((c) => c.name === 'never_field')!
    expect(anyF.kind).toBe('any')
    expect(neverF.kind).toBe('never')
    expect(neverF.nullable).toBe(false)
  })

  function buildRootNode(input: JSONSchemaType, spec: OpenAPISpec) {
    return buildRootFieldNode(input, spec)
  }

  it('不存在的引用 / 外部引用 → unresolvable，保留 ref 文本，不伪造类型', () => {
    const root = buildRootFieldNode(S('LegacyNullable'), fx)
    const missing = root.children!.find((c) => c.name === 'missing_ref')!
    expect(missing.kind).toBe('unresolvable')
    expect(missing.unresolvableReason).toBe('not-found')
    expect(missing.typeText).toBe('#/components/schemas/NotFound')
    const external = root.children!.find((c) => c.name === 'external_ref')!
    expect(external.kind).toBe('unresolvable')
    expect(external.unresolvableReason).toBe('external')
  })

  it('必填但可空 / 非必填但不可空 的组合被正确表达', () => {
    const root = buildRootFieldNode(S('LegacyNullable'), fx)
    const reqNullable = root.children!.find((c) => c.name === 'required_nullable')!
    const optNotNull = root.children!.find((c) => c.name === 'legacy_optional_not_null')!
    expect([reqNullable.required, reqNullable.nullable]).toEqual([true, true])
    expect([optNotNull.required, optNotNull.nullable]).toEqual([false, false])
  })

  it('数组 tuple（items 为数组）取首个元素结构展示', () => {
    const root = buildRootFieldNode(S('TupleItems'), fx)
    expect(root.kind).toBe('array')
    expect(root.children![0].typeText).toBe('string')
  })
})

// ---------------------------------------------------------------------------
// 参数合并
// ---------------------------------------------------------------------------
describe('resolveOperationParameters（PathItem + Operation）', () => {
  it('按 name+in 合并，Operation 覆盖 PathItem；PathItem 独有参数保留', () => {
    const pathItem = fx.paths['/items/{id}']
    const params = resolveOperationParameters(pathItem, pathItem.get, fx)
    const keys = params.map((p) => p.key)
    expect(keys).toContain('id__path')
    expect(keys).toContain('X-Trace__header')
    expect(keys).toContain('shared__query')
    const trace = params.find((p) => p.key === 'X-Trace__header')!
    expect(trace.fromPathItem).toBe(false)
    expect(trace.overriddenBy).toBe('operation')
    expect(trace.required).toBe(true)
    expect(trace.nullable).toBe(true)
    expect(params.filter((p) => p.key === 'X-Trace__header')).toHaveLength(1)
  })

  it('path 参数按规范强制 required=true', () => {
    const pathItem = fx.paths['/items/{id}']
    const id = resolveOperationParameters(pathItem, pathItem.get, fx).find((p) => p.key === 'id__path')!
    expect(id.required).toBe(true)
  })

  it('引用参数解析成功；缺失引用保留占位并标记 unresolvable', () => {
    const pathItem = fx.paths['/items/{id}']
    const params = resolveOperationParameters(pathItem, pathItem.get, fx)
    const refQ = params.find((p) => p.name === 'ref_q')!
    expect(refQ.unresolvable).toBeUndefined()
    expect(refQ.info.constraints.items).toEqual([{ kind: 'gte', params: { value: 0 }, raw: 'minimum: 0' }])
    const ghost = params.find((p) => p.unresolvable)!
    expect(ghost.ref).toBe('#/components/parameters/NotFoundParam')
    expect(ghost.name).toContain('NotFoundParam')
  })

  it('Query 参数的 enum / const / 约束 / default 可读取', () => {
    const pathItem = fx.paths['/items/{id}']
    const params = resolveOperationParameters(pathItem, pathItem.get, fx)
    const filter = params.find((p) => p.name === 'filter')!
    expect(filter.info.default).toEqual({ has: true, value: 'all' })
    expect(filter.info.constraints.items).toEqual([
      { kind: 'charsRange', params: { min: 1, max: 10 }, raw: 'minLength: 1, maxLength: 10' },
      { kind: 'pattern', params: {}, raw: 'pattern: "^[a-z]+$"' }
    ])
    const mode = params.find((p) => p.name === 'mode')!
    expect(mode.info.enumValues).toEqual(['fast', 'slow'])
    const kind = params.find((p) => p.name === 'kind')!
    expect(kind.info.constValue).toEqual({ exists: true, value: 'fixed' })
  })
})

// ---------------------------------------------------------------------------
// 请求体 / 响应
// ---------------------------------------------------------------------------
describe('resolveRequestBody / resolveResponses', () => {
  it('区分 RequestBody 对象 $ref 与 content schema $ref', () => {
    // POST /items/{id}: RequestBody 内联，content schema 为 $ref
    const inline = resolveRequestBody(fx.paths['/items/{id}'].post!.requestBody, fx)!
    expect(inline.resolution.ref).toBeUndefined()
    expect(inline.body).toBeDefined()
    expect(inline.mediaTypes).toHaveLength(2)
    const json = inline.mediaTypes[0]
    expect(json.info.refName).toBe('OrderCreate')
    expect(json.field!.kind).toBe('object')
    expect(json.field!.modelName).toBe('OrderCreate')
    expect(inline.preferredContentType).toBe('application/json')

    // POST /ref-body: RequestBody 对象本身是 $ref
    const refBody = resolveRequestBody(fx.paths['/ref-body'].post!.requestBody, fx)!
    expect(refBody.resolution.ref).toBe('#/components/requestBodies/SharedBody')
    expect(refBody.ref).toBe('#/components/requestBodies/SharedBody')
    expect(refBody.body!.description).toBe('共享请求体')
    expect(refBody.required).toBe(true)
    expect(refBody.mediaTypes[0].info.refName).toBeUndefined()
    expect(refBody.mediaTypes[0].field!.kind).toBe('object')
  })

  it('RequestBody 对象引用不存在 → unresolvable，不伪造', () => {
    const r = resolveRequestBody(fx.paths['/broken-ref'].post!.requestBody, fx)!
    expect(r.unresolvable).toBe(true)
    expect(r.resolution.reason).toBe('not-found')
    expect(r.mediaTypes).toHaveLength(0)
  })

  it('多状态码独立解析；Response 对象 $ref 与外部引用', () => {
    const responses = resolveResponses(fx.paths['/items/{id}'].get!.responses, fx)
    expect(responses.map((r) => r.status)).toEqual(['200', '4XX', 'default'])
    expect(responses[0].mediaTypes.map((m) => m.contentType)).toEqual(['application/json', 'text/plain'])
    expect(responses[0].mediaTypes[0].info.refName).toBe('Node')
    expect(responses[1].mediaTypes[0].info.refName).toBe('Error')
    expect(responses[2].mediaTypes).toHaveLength(0)

    const refResp = resolveResponses(fx.paths['/ref-body'].post!.responses, fx)
    expect(refResp[0].ref).toBe('#/components/responses/SharedResp')
    expect(refResp[0].description).toBe('共享响应')
    expect(refResp[0].mediaTypes[0].field!.typeText).toBe('string')

    const ext = resolveResponses(fx.paths['/broken-ref'].post!.responses, fx)
    expect(ext[0].unresolvable).toBe(true)
    expect(ext[0].resolution.reason).toBe('external')
  })

  it('preferredContentType 优先级：json > multipart > urlencoded > 首个', () => {
    expect(preferredContentType(['text/plain', 'application/json'])).toBe('application/json')
    expect(preferredContentType(['application/vnd.api+json', 'text/plain'])).toBe('application/vnd.api+json')
    expect(preferredContentType(['application/x-www-form-urlencoded', 'multipart/form-data'])).toBe('multipart/form-data')
    expect(preferredContentType(['text/plain'])).toBe('text/plain')
  })
})

// ---------------------------------------------------------------------------
// 示例生成
// ---------------------------------------------------------------------------
describe('generateExample（示例需符合 schema）', () => {
  it('boolean | null 不再生成字符串；可空分支取非 null', () => {
    expect(generateExample({ anyOf: [{ type: 'boolean' }, { type: 'null' }] }, fx)).toBe(true)
    expect(generateExample({ type: ['integer', 'null'] }, fx)).toBe(0)
    expect(generateExample({ type: 'string', nullable: true }, fx)).toBe('string')
  })

  it('显式 default: null 保留 null；default 优先于 enum', () => {
    expect(generateExample({ type: ['string', 'null'], default: null }, fx)).toBeNull()
    expect(generateExample({ enum: ['b', 'a'], default: 'a' }, fx)).toBe('a')
    expect(generateExample({ enum: [null, 'a'] }, fx)).toBe('a')
  })

  it('$ref 与同级 default / example 并存时优先同级注解（3.1）', () => {
    expect(generateExample({ $ref: '#/components/schemas/Node', default: 'inline' } as JSONSchemaType, fx)).toBe('inline')
    expect(generateExample({ $ref: '#/components/schemas/Node', example: { x: 1 } } as JSONSchemaType, fx)).toEqual({ x: 1 })
  })

  it('Any / 空 schema 返回 null；布尔 false 返回 null；循环引用返回 null 而不溢出', () => {
    expect(generateExample({}, fx)).toBeNull()
    expect(generateExample(false, fx)).toBeNull()
    expect(generateExample(S('Circular'), fx)).toEqual({ a: { back: null } })
  })

  it('字典生成示例键；约束 minimum 反映在数值示例', () => {
    expect(generateExample(S('Dict'), fx)).toEqual({ key: { product_id: 0, quantity: 1 } })
    expect(generateExample({ type: 'integer', minimum: 5 }, fx)).toBe(5)
  })

  it('minimum / exclusiveMinimum 不影响默认数值示例（0 不满足约束时取 minimum）', () => {
    expect(generateExample({ type: 'integer', exclusiveMinimum: 0 }, fx)).toBe(0)
  })
})

describe('generateExampleResult（区分合法示例值与无法生成）', () => {
  it('合法的 null / false / 0 / 空字符串 / 空数组 / 空对象示例均为 ok', () => {
    expect(generateExampleResult({ type: 'null' }, fx)).toEqual({ status: 'ok', value: null })
    expect(generateExampleResult({ const: null }, fx)).toEqual({ status: 'ok', value: null })
    expect(generateExampleResult({ type: 'boolean', default: false }, fx)).toEqual({ status: 'ok', value: false })
    expect(generateExampleResult({ type: 'integer', default: 0 }, fx)).toEqual({ status: 'ok', value: 0 })
    expect(generateExampleResult({ type: 'string', default: '' }, fx)).toEqual({ status: 'ok', value: '' })
    expect(generateExampleResult({ type: 'array', items: { type: 'string' }, default: [] }, fx)).toEqual({ status: 'ok', value: [] })
    expect(generateExampleResult({ type: 'object', default: {} }, fx)).toEqual({ status: 'ok', value: {} })
    expect(generateExampleResult({ type: 'array', items: { type: 'string' } }, fx)).toEqual({ status: 'ok', value: ['string'] })
    expect(generateExampleResult({ enum: [null, 'a'] }, fx)).toEqual({ status: 'ok', value: 'a' })
    expect(generateExampleResult({ enum: [null] }, fx)).toEqual({ status: 'ok', value: null })
  })

  it('无法生成时返回明确原因：未声明 / any / 引用无法解析 / never', () => {
    expect(generateExampleResult(undefined, fx)).toEqual({ status: 'unavailable', reason: 'no-schema' })
    expect(generateExampleResult({}, fx)).toEqual({ status: 'unavailable', reason: 'untyped' })
    expect(generateExampleResult(true, fx)).toEqual({ status: 'unavailable', reason: 'untyped' })
    expect(generateExampleResult(S('NotFound'), fx)).toEqual({ status: 'unavailable', reason: 'unresolved-ref' })
    expect(generateExampleResult(false, fx)).toEqual({ status: 'unavailable', reason: 'never' })
    expect(formatMessage(exampleUnavailable('untyped'))).toBe('Schema 无类型约束（any），无可靠示例')
  })

  it('循环引用截断为 null 占位，整体仍为 ok', () => {
    expect(generateExampleResult(S('Circular'), fx)).toEqual({ status: 'ok', value: { a: { back: null } } })
  })
})

describe('fixture 补充特性（FastAPI 无法自然生成的合法 OpenAPI）', () => {
  it('allOf：分支关系保留，分支内默认值与描述可读；不做扁平化', () => {
    const root = buildRootFieldNode(S('AllOfModel'), fx)
    expect(root.kind).toBe('combinator')
    expect(Object.keys(root.candidates!)).toEqual(['allOf'])
    const ext = root.candidates!.allOf![1].children!.find((c) => c.name === 'extra')!
    expect(ext.default).toEqual({ has: true, value: 'x' })
    expect(ext.description).toBe('扩展字段')
  })

  it('not / 布尔 Schema / if-then-else / additionalProperties: false', () => {
    expect(buildRootFieldNode(S('NotModel'), fx).kind).toBe('primitive')
    expect(buildRootFieldNode(S('NotModel'), fx).typeText).toBe('not')
    expect(buildRootFieldNode(S('BoolTrue'), fx).kind).toBe('any')
    expect(buildRootFieldNode(S('BoolFalse'), fx).kind).toBe('never')
    expect(evaluateNullable(S('NotModel'), fx)).toBe(true) // not(string)：null 不是字符串 → 允许
    const closed = inspectSchema(S('AdditionalFalse'), fx)
    expect(closed.constraints.items).toEqual([{ kind: 'noExtraProperties', params: {}, raw: 'additionalProperties: false' }])
  })

  it('$ref 同级约束完整反映在 FieldNode：minLength 3、默认 abc、描述', () => {
    const n = buildRootFieldNode(S('RefSiblingConstrained'), fx)
    expect(n.typeText).toBe('string')
    expect(n.constraints.map(constraintLabel)).toEqual(['最少 3 个字符'])
    expect(n.default).toEqual({ has: true, value: 'abc' })
    expect(n.description).toBe('引用同级约束： minLength 3，默认 abc')
  })

  it('discriminator 被解析层保留（propertyName + mapping）', () => {
    const n = buildRootFieldNode(S('Discriminated'), fx)
    expect(n.kind).toBe('combinator')
    expect(n.discriminator).toEqual({
      propertyName: 'pet_type',
      mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' }
    })
    expect(n.candidates!.oneOf!.map((b) => b.modelName)).toEqual(['Cat', 'Dog'])
  })

  it('2XX 范围与无 content 的 default 响应；Example Object $ref 原样保留（当前不解析）', () => {
    const rs = resolveResponses(fx.paths['/combo'].post!.responses, fx)
    expect(rs.map((r) => r.status)).toEqual(['2XX', 'default'])
    expect(rs[0].mediaTypes[0].field!.typeText).toBe('string')
    expect(rs[1].mediaTypes).toHaveLength(0)
    const body = resolveRequestBody(fx.paths['/combo'].post!.requestBody, fx)!
    expect(body.mediaTypes[0].examples).toEqual({
      user: { $ref: '#/components/examples/UserExample' },
      null_case: { $ref: '#/components/examples/NullExample' }
    })
  })

  it('Parameter Object 多级引用链；文档内非 components 路径引用 RequestBody', () => {
    const params = resolveOperationParameters(fx.paths['/ref-chain'], fx.paths['/ref-chain'].get, fx)
    expect(params).toHaveLength(1)
    expect(params[0].name).toBe('chained')
    expect(params[0].in).toBe('header')
    expect(params[0].ref).toBe('#/components/parameters/ChainB')
    const body = resolveRequestBody(fx.paths['/shared-body'].post!.requestBody, fx)!
    expect(body.resolution.refChain).toEqual(['#/paths/~1items~1{id}/post/requestBody'])
    expect(body.required).toBe(true)
    expect(body.mediaTypes[0].info.refName).toBe('OrderCreate')
  })
})

// ---------------------------------------------------------------------------
// 真实演示应用快照
// ---------------------------------------------------------------------------
describe('真实演示应用 OpenAPI（demo-openapi.json）', () => {
  it('PUT /configs/{config_id}：value 为 Any（必填、可空），description 可空', () => {
    const op = demo.paths['/configs/{config_id}'].put!
    const body = resolveRequestBody(op.requestBody, demo)!
    const field = body.mediaTypes[0].field!
    expect(field.modelName).toBe('ConfigUpdate')
    const value = field.children!.find((c) => c.name === 'value')!
    expect(value.kind).toBe('any')
    expect([value.required, value.nullable]).toEqual([true, true])
    const desc = field.children!.find((c) => c.name === 'description')!
    expect(desc.kind).toBe('combinator')
    expect([desc.required, desc.nullable]).toEqual([false, true])
  })

  it('POST /orders：内联 RequestBody + content schema $ref → 两层 $ref 正确展开', () => {
    const op = demo.paths['/orders'].post!
    const body = resolveRequestBody(op.requestBody, demo)!
    expect(body.resolution.ref).toBeUndefined()
    expect(body.required).toBe(true)
    const root = body.mediaTypes[0].field!
    expect(root.modelName).toBe('OrderCreate')
    const items = root.children!.find((c) => c.name === 'items')!
    expect(items.kind).toBe('array')
    expect(items.children![0].modelName).toBe('OrderItemIn')
    expect(items.children![0].children!.map((c) => c.name)).toEqual(['product_id', 'quantity'])
    const remark = root.children!.find((c) => c.name === 'remark')!
    expect(remark.nullable).toBe(true)
    // maxLength: 200 位于 anyOf[0] 分支内；顶层 constraints 为空是保真行为（不扁平化）
    expect(remark.constraints).toEqual([])
    expect(remark.candidates!.anyOf![0].constraints.map(constraintLabel)).toContain('最多 200 个字符')
    expect(remark.candidates!.anyOf![1].typeText).toBe('null')
  })

  it('POST /users：UserCreate 的 required / 可空 / 约束 / enum 全部可读', () => {
    const op = demo.paths['/users'].post!
    const root = resolveRequestBody(op.requestBody, demo)!.mediaTypes[0].field!
    const byName = Object.fromEntries(root.children!.map((c) => [c.name, c]))
    expect(byName.username.required).toBe(true)
    expect(byName.username.nullable).toBe(false)
    expect(byName.username.constraints.map(constraintLabel)).toEqual(['3 ~ 32 个字符'])
    expect(byName.role.required).toBe(false)
    expect(byName.role.modelName).toBe('UserRole')
    // inspectSchema 解一层 $ref 后可读到被引用 schema 的 enum 与 default
    expect(byName.role.enumValues).toEqual(['admin', 'operator', 'viewer'])
    expect(byName.role.nullable).toBe(false)
    expect(byName.phone.nullable).toBe(true)
    expect(byName.phone.required).toBe(false)
    const roleInfo = inspectSchema(byName.role.raw, demo)
    expect(roleInfo.default).toEqual({ has: true, value: 'viewer' })
  })

  it('GET /users：Query 枚举（可空）/ 范围 / 默认值 / Header 参数解析', () => {
    const op = demo.paths['/users'].get!
    const params = resolveOperationParameters(demo.paths['/users'], op, demo)
    const byName = Object.fromEntries(params.map((p) => [p.name, p]))
    expect(byName.status.in).toBe('query')
    expect(byName.status.nullable).toBe(true)
    // 顶层是 anyOf，$ref 在分支内
    expect(byName.status.info.resolution.refName).toBeUndefined()
    expect(byName.status.info.combinators!.anyOf![0].resolved.refName).toBe('UserStatus')
    expect(byName.page.info.default).toEqual({ has: true, value: 1 })
    // 约束按固定规范顺序输出（minimum → maximum），不依赖 JSON 声明顺序
    expect(byName.page_size.info.constraints.items).toEqual([{ kind: 'range', params: { min: 1, max: 100 }, raw: 'minimum: 1, maximum: 100' }])
    expect(byName['X-Tenant-Id'].in).toBe('header')
    expect(byName['X-Tenant-Id'].nullable).toBe(true)
    expect(byName.keyword.typeText).toBe('anyOf')
  })

  it('GET /users/{user_id}：path + query + header 三类参数', () => {
    const params = resolveOperationParameters(demo.paths['/users/{user_id}'], demo.paths['/users/{user_id}'].get!, demo)
    expect(params.map((p) => `${p.in}:${p.name}`)).toEqual(['path:user_id', 'query:with_profile', 'header:X-Request-Id'])
    expect(params[0].required).toBe(true)
    expect(params[1].info.default).toEqual({ has: true, value: false })
  })

  it('POST /files/upload multipart：binary 字段与默认值', () => {
    const body = resolveRequestBody(demo.paths['/files/upload'].post!.requestBody, demo)!
    expect(body.preferredContentType).toBe('multipart/form-data')
    const root = body.mediaTypes[0].field!
    const file = root.children!.find((c) => c.name === 'file')!
    expect(file.format).toBe('binary')
    expect(file.required).toBe(true)
    const category = root.children!.find((c) => c.name === 'category')!
    expect(category.default).toEqual({ has: true, value: 'default' })
  })

  it('POST /files/binary：application/octet-stream 原始二进制', () => {
    const body = resolveRequestBody(demo.paths['/files/binary'].post!.requestBody, demo)!
    expect(body.mediaTypes[0].contentType).toBe('application/octet-stream')
    expect(body.mediaTypes[0].info.format).toBe('binary')
    expect(body.mediaTypes[0].field!.typeText).toBe('string')
  })

  it('GET /users/{user_id}：多个错误状态码各自独立 Schema', () => {
    const responses = resolveResponses(demo.paths['/users/{user_id}'].get!.responses, demo)
    const statuses = responses.map((r) => r.status)
    expect(statuses).toEqual(['200', '400', '401', '403', '404', '422'])
    const r404 = responses.find((r) => r.status === '404')!
    expect(r404.mediaTypes[0].info.refName).toBe('ErrorResponse')
    const r200 = responses[0]
    expect(r200.mediaTypes[0].field!.typeText).toBe('object')
    // dict[str, Any] 返回：additionalProperties: true
    expect(r200.mediaTypes[0].info.schema).toMatchObject({ type: 'object', additionalProperties: true })
  })

  it('GET /stats/sales-trend：Literal enum 参数', () => {
    const params = resolveOperationParameters(demo.paths['/stats/sales-trend'], demo.paths['/stats/sales-trend'].get!, demo)
    const g = params.find((p) => p.name === 'granularity')!
    expect(g.info.enumValues).toEqual(['day', 'week', 'month'])
    expect(g.info.typeText).toBe('string')
  })

  it('GET /departments/tree：递归模型 DepartmentNode 数组，children 成环处标记 recursive 不无限展开', () => {
    const responses = resolveResponses(demo.paths['/departments/tree'].get!.responses, demo)
    const root = responses[0].mediaTypes[0].field!
    expect(root.kind).toBe('array')
    const item = root.children![0]
    expect(item.kind).toBe('object')
    expect(item.modelName).toBe('DepartmentNode')
    expect(item.children!.map((c) => c.name)).toEqual(['id', 'name', 'parent_id', 'type', 'leader', 'sort', 'children'])
    // 简单可空联合直接给出 'integer | null'，并带标记
    const parentId = item.children!.find((c) => c.name === 'parent_id')!
    expect(parentId.simpleNullableUnion).toBe(true)
    expect(parentId.typeText).toBe('integer | null')
    expect(parentId.nullable).toBe(true)
    // children 为数组，其元素再次引用 DepartmentNode → recursive
    const children = item.children!.find((c) => c.name === 'children')!
    expect(children.kind).toBe('array')
    expect(children.children![0].kind).toBe('recursive')
    expect(children.children![0].ref).toBe('#/components/schemas/DepartmentNode')
    // 深度已写入节点
    expect(root.depth).toBe(0)
    expect(item.depth).toBe(1)
    expect(children.depth).toBe(2)
  })

  it('GET /users：响应为结构明确的 PageData（items + meta），不再是 additionalProperties: true', () => {
    const responses = resolveResponses(demo.paths['/users'].get!.responses, demo)
    const root = responses[0].mediaTypes[0].field!
    expect(root.modelName).toBe('PageData')
    const names = root.children!.map((c) => c.name)
    expect(names).toEqual(['items', 'meta'])
    const meta = root.children!.find((c) => c.name === 'meta')!
    expect(meta.modelName).toBe('PageMeta')
    expect(meta.children!.map((c) => c.name)).toEqual(['page', 'page_size', 'total', 'total_pages'])
  })

  it('POST /departments：parent_id 必填且可空（两个独立概念）；POST /users/{user_id}/logout 仅 204 无响应体', () => {
    const body = resolveRequestBody(demo.paths['/departments'].post!.requestBody, demo)!
    const parentId = body.mediaTypes[0].field!.children!.find((c) => c.name === 'parent_id')!
    expect([parentId.required, parentId.nullable, parentId.typeText]).toEqual([true, true, 'integer | null'])
    const responses = resolveResponses(demo.paths['/users/{user_id}/logout'].post!.responses, demo)
    expect(responses[0].status).toBe('204')
    expect(responses[0].mediaTypes).toHaveLength(0)
  })

  it('GET /stats/summary：响应在 OpenAPI 中显式声明 example；UserCreate.username 有 examples', () => {
    const responses = resolveResponses(demo.paths['/stats/summary'].get!.responses, demo)
    expect(responses[0].mediaTypes[0].example).toEqual({
      total_users: 35,
      total_orders: 40,
      total_products: 40,
      total_order_amount: 5220,
      pending_orders: 8,
    })
    const username = demo.components!.schemas!['UserCreate'] as any
    expect(username.properties.username.examples).toEqual(['zhang_san', 'li_si'])
  })
})

// ---------------------------------------------------------------------------
// 演示应用「测试 · xxx」分组（真实 FastAPI 生成）
// ---------------------------------------------------------------------------
describe('演示应用 Schema 测试分组', () => {
  const body = (path: string) => resolveRequestBody((demo.paths[path].post as OperationObject).requestBody, demo)!.mediaTypes[0].field!
  const resp = (path: string) => resolveResponses((demo.paths[path].get as OperationObject).responses, demo)[0].mediaTypes[0].field!

  it('基础类型根级 body：string / integer / null / any 不是 object 包装', () => {
    for (const p of ['/schema-tests/primitives/string', '/schema-tests/primitives/integer']) {
      expect(body(p).kind).toBe('primitive')
    }
    expect(body('/schema-tests/primitives/null').typeText).toBe('null')
    expect(body('/schema-tests/primitives/any').kind).toBe('any')
    expect(generateExampleResult(body('/schema-tests/primitives/null').raw, demo)).toEqual({ status: 'ok', value: null })
    expect(generateExampleResult(body('/schema-tests/primitives/any').raw, demo)).toEqual({ status: 'unavailable', reason: 'untyped' })
  })

  it('必填 × 可空 矩阵：五种组合相互独立', () => {
    const root = body('/schema-tests/nullability/matrix')
    const by = Object.fromEntries(root.children!.map((c) => [c.name, c]))
    expect([by.required_not_null.required, by.required_not_null.nullable]).toEqual([true, false])
    expect([by.required_nullable.required, by.required_nullable.nullable]).toEqual([true, true])
    expect([by.optional_not_null.required, by.optional_not_null.nullable]).toEqual([false, false])
    expect([by.optional_nullable.required, by.optional_nullable.nullable]).toEqual([false, true])
    expect([by.any_required.required, by.any_required.nullable, by.any_required.kind]).toEqual([true, true, 'any'])
  })

  it('默认值：0 / false / 空字符串 / null 均为有效默认；default_factory 无默认值', () => {
    const root = body('/schema-tests/defaults/showcase')
    const by = Object.fromEntries(root.children!.map((c) => [c.name, c]))
    expect(by.zero.default).toEqual({ has: true, value: 0 })
    expect(by.false_flag.default).toEqual({ has: true, value: false })
    expect(by.empty_string.default).toEqual({ has: true, value: '' })
    // FastAPI/Pydantic 不输出 default: null → 如实为无默认值；显式 null 默认值由 fixture 覆盖
    expect(by.explicit_null.default).toEqual({ has: false })
    expect(by.empty_array.default.has).toBe(false)
    expect(by.object_default.default.has).toBe(false)
    expect(by.enum_default.default).toEqual({ has: true, value: 'mid' })
    expect(by.enum_default.ref).toBe('#/components/schemas/Level')
  })

  it('PageResult[UserInfo]：明确 DTO 列表 + 部门 DTO + 角色列表；Wrapper 泛型嵌套', () => {
    const root = resp('/schema-tests/nesting/page-result')
    expect(root.modelName).toBe('PageResult_UserInfo_')
    const items = root.children!.find((c) => c.name === 'items')!
    expect(items.kind).toBe('array')
    const user = items.children![0]
    expect(user.modelName).toBe('UserInfo')
    const dept = user.children!.find((c) => c.name === 'department')!
    expect(dept.modelName).toBe('Department')
    const roles = user.children!.find((c) => c.name === 'roles')!
    expect(roles.children![0].modelName).toBe('RoleInfo')
    const wrapped = resp('/schema-tests/nesting/wrapper/page')
    expect(wrapped.modelName).toBe('Wrapper_PageResult_UserInfo__')
  })

  it('约束：3.1 数值排他边界、multipleOf、uniqueItems、prefixItems 元组、additionalProperties: false、const', () => {
    const nums = body('/schema-tests/constraints/numbers')
    const byNum = Object.fromEntries(nums.children!.map((c) => [c.name, c]))
    expect(byNum.exclusive_both.constraints.map(constraintLabel)).toEqual(['> 0', '< 1']) // 排他边界分别输出
    expect(byNum.inclusive.constraints.map(constraintLabel)).toEqual(['1 ~ 100'])
    expect(byNum.multiple.constraints.map(constraintLabel)).toEqual(['必须为 5 的倍数'])
    const coll = body('/schema-tests/constraints/collections')
    const byColl = Object.fromEntries(coll.children!.map((c) => [c.name, c]))
    expect(byColl.unique.constraints.map(constraintLabel)).toEqual(['元素不可重复'])
    expect((byColl.tuple_fixed.schema as { prefixItems?: unknown[] }).prefixItems).toHaveLength(3)
    expect(byColl.dict_bounded.constraints.map(constraintLabel)).toEqual(['1 ~ 5 个属性'])
    const enums = body('/schema-tests/constraints/enums')
    const byEnum = Object.fromEntries(enums.children!.map((c) => [c.name, c]))
    expect(byEnum.single_literal.constValue).toBe('fixed')
    expect(byEnum.int_literal.enumValues).toEqual([1, 2, 3])
    const closed = body('/schema-tests/nesting/strict-object')
    expect(closed.constraints.map(constraintLabel)).toEqual(['不允许额外属性'])
  })

  it('组合：anyOf DTO 联合、oneOf + discriminator（根级与字段级）', () => {
    const pet = body('/schema-tests/combinators/pet')
    expect(pet.kind).toBe('combinator')
    expect(pet.discriminator?.propertyName).toBe('pet_type')
    expect(Object.keys(pet.discriminator!.mapping!).sort()).toEqual(['bird', 'cat', 'dog'])
    const cases = body('/schema-tests/combinators/cases')
    const by = Object.fromEntries(cases.children!.map((c) => [c.name, c]))
    expect(Object.keys(by.primitive_union.candidates!)).toEqual(['anyOf'])
    expect(by.dto_union.candidates!.anyOf!.map((b) => b.modelName)).toEqual(['Cat', 'Dog'])
    expect(by.list_of_union.children![0].kind).toBe('combinator')
  })

  it('媒体类型：multipart 文件字段 binary、可选文件 anyOf、octet-stream / text-plain / xml / 多 Content-Type', () => {
    const single = body('/schema-tests/media/multipart/single')
    const file = single.children!.find((c) => c.name === 'file')!
    expect(file.format).toBe('binary')
    expect(file.contentMediaType).toBe('application/octet-stream')
    const optional = body('/schema-tests/media/multipart/optional')
    const optFile = optional.children!.find((c) => c.name === 'file')!
    expect(optFile.typeText).toBe('string | null')
    expect(optFile.format).toBe('binary')
    expect(optFile.simpleNullableUnion).toBe(true)
    const octet = resolveRequestBody(demo.paths['/schema-tests/media/octet-stream'].post!.requestBody, demo)!
    expect(octet.mediaTypes[0].contentType).toBe('application/octet-stream')
    expect(octet.mediaTypes[0].info.format).toBe('binary')
    const multi = resolveRequestBody(demo.paths['/schema-tests/media/multi-content-type'].post!.requestBody, demo)!
    expect(multi.mediaTypes.map((m) => m.contentType)).toEqual(['application/json', 'text/plain'])
    expect(multi.preferredContentType).toBe('application/json')
    const xml = resolveRequestBody(demo.paths['/schema-tests/media/xml'].post!.requestBody, demo)!
    expect(xml.mediaTypes[0].info.contentMediaType).toBe('application/xml')
  })

  it('响应：11 个状态码各自独立模型；响应 Header；多 Content-Type；204 无媒体类型', () => {
    const rs = resolveResponses(demo.paths['/schema-tests/responses/status/{code}'].get!.responses, demo)
    expect(rs.map((r) => r.status)).toEqual(['200', '201', '204', '400', '401', '403', '404', '409', '422', '500', '503'])
    expect(rs[1].mediaTypes[0].info.refName).toBe('CreatedItem')
    expect(rs[3].mediaTypes[0].info.refName).toBe('BusinessError')
    expect(rs[2].mediaTypes).toHaveLength(0)
    const headers = resolveResponses(demo.paths['/schema-tests/responses/headers'].get!.responses, demo)
    expect(headers[0].headers.map((h) => h.name)).toEqual(['X-Request-Id', 'X-RateLimit-Remaining', 'X-Custom-Header'])
    const multi = resolveResponses(demo.paths['/schema-tests/responses/multi-content-type'].get!.responses, demo)
    expect(multi[0].mediaTypes.map((m) => m.contentType)).toEqual(['application/json', 'text/plain'])
  })

  it('示例声明：schema 级 example / examples、参数级 example、media 级 example 与命名 examples、null 示例', () => {
    const schemaLevel = body('/schema-tests/examples/schema-level')
    const by = Object.fromEntries(schemaLevel.children!.map((c) => [c.name, c]))
    const special = body('/schema-tests/examples/special-values')
    expect(by.age.example).toBe(30)
    expect((by.name.schema! as { examples?: unknown[] }).examples).toEqual(['张三', '李四'])
    const byS = Object.fromEntries(special.children!.map((c) => [c.name, c]))
    expect(byS.maybe_null.example).toBeUndefined() // 以 examples: [null] 表达，单值 example 被 FastAPI 丢弃
    expect((byS.maybe_null.schema! as { examples?: unknown[] }).examples).toEqual([null])
    expect(byS.flag.example).toBe(false)
    expect(byS.zero.example).toBe(0)
    expect(byS.empty_str.example).toBe('')
    const media = resolveResponses(demo.paths['/schema-tests/examples/media-level'].post!.responses, demo)[0].mediaTypes[0]
    expect(media.example).toMatchObject({ order_no: 'SO20260001' })
    expect(Object.keys(media.examples!)).toEqual(['small', 'large'])
    const q = resolveOperationParameters(demo.paths['/schema-tests/examples/param-level'], demo.paths['/schema-tests/examples/param-level'].get!, demo)
    expect(q[0].info.example).toBe('订单')
    expect((q[2].schema as { examples?: unknown[] }).examples).toEqual(['asc', 'desc'])
  })

  it('参数来源：Cookie / Header 别名 / 数组 Query / 四类同时存在', () => {
    const all = resolveOperationParameters(demo.paths['/schema-tests/params/all/{resource_id}'], demo.paths['/schema-tests/params/all/{resource_id}'].post!, demo)
    expect(all.map((p) => `${p.in}:${p.name}`)).toEqual(['path:resource_id', 'query:dry_run', 'header:X-Trace', 'cookie:session'])
    const cookie = resolveOperationParameters(demo.paths['/schema-tests/params/cookie'], demo.paths['/schema-tests/params/cookie'].get!, demo)
    expect(cookie.map((p) => `${p.in}:${p.name}`)).toEqual(['cookie:session_id', 'cookie:theme', 'cookie:tracking'])
    const header = resolveOperationParameters(demo.paths['/schema-tests/params/header'], demo.paths['/schema-tests/params/header'].get!, demo)
    expect(header.map((p) => p.name)).toEqual(['X-Request-Id', 'X-Tenant-Id', 'X-Client-Version'])
    const query = resolveOperationParameters(demo.paths['/schema-tests/params/query'], demo.paths['/schema-tests/params/query'].get!, demo)
    const byQ = Object.fromEntries(query.map((p) => [p.name, p]))
    expect(byQ.tags.info.typeText).toBe('array')
    expect(byQ.verbose.info.typeText).toBe('boolean')
    expect(byQ.sort.info.resolution.refName).toBe('SortOrder')
    expect(resolveOperationParameters(demo.paths['/schema-tests/params/none'], demo.paths['/schema-tests/params/none'].get!, demo)).toHaveLength(0)
  })
})
