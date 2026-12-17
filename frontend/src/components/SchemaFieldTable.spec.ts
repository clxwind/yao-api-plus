// @vitest-environment happy-dom
/**
 * SchemaFieldTable 组件测试：基于解析层 FieldNode，验证字段树的展示规则
 * （展开/收起、省略 [item] 层、简单可空联合、递归/未解析标记、readOnly/writeOnly 上下文、默认展开层级）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import type { OpenAPISpec, OperationObject, SchemaObject } from '@/types/openapi'
import { buildFieldNode, buildRootFieldNode, resolveRequestBody, resolveResponses } from '@/utils/schema-parse'
import SchemaFieldTable from './SchemaFieldTable.vue'
import featuresJson from '@/utils/__fixtures__/schema-features.openapi.json'
import demoJson from '@/utils/__fixtures__/demo-openapi.json'
import { useLocale } from '@/test/helpers'
import { constraintLabel } from '@/i18n'

// 组件文案按当前语言渲染：固定为简体中文
beforeEach(() => {
  useLocale('zh-CN')
})

const fx = featuresJson as unknown as OpenAPISpec
const demo = demoJson as unknown as OpenAPISpec

function mountTable(node: ReturnType<typeof buildRootFieldNode>, mode: 'request' | 'response' = 'request', depth = 1) {
  return mount(SchemaFieldTable, {
    props: { node, mode, defaultExpandDepth: depth },
    global: { plugins: [ElementPlus] }
  })
}

function rowNames(wrapper: ReturnType<typeof mountTable>): string[] {
  return wrapper.findAll('.sft-row .sft-name-text').map((e) => e.text())
}
function rowTypes(wrapper: ReturnType<typeof mountTable>): string[] {
  return wrapper.findAll('.sft-row .sft-type code').map((e) => e.text())
}
function tagsOf(wrapper: ReturnType<typeof mountTable>, name: string): string[] {
  const row = wrapper.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === name)
  return row ? row.findAll('.sft-tag').map((e) => e.text()) : []
}

const S = (name: string) => ({ $ref: `#/components/schemas/${name}` }) as never

/** 从真实演示 OpenAPI 快照取请求体 / 响应体的根 FieldNode */
function resolveDemo(path: string, method: 'get' | 'post') {
  const op = demo.paths[path][method] as OperationObject
  if (method === 'post') return resolveRequestBody(op.requestBody, demo)!.mediaTypes[0].field!
  return resolveResponses(op.responses, demo)[0].mediaTypes[0].field!
}

describe('SchemaFieldTable', () => {
  it('根对象直接渲染字段行（不显示 root 行），列含类型/必须/可空/默认值/说明', () => {
    const w = mountTable(buildRootFieldNode(S('OrderCreate'), fx))
    expect(rowNames(w)).toEqual(['user_id', 'remark', 'items'])
    expect(rowTypes(w)).toEqual(['integer', 'string | null', 'OrderItem[]'])
    const rows = w.findAll('.sft-row')
    // user_id 必填、不可空、无默认值
    expect(rows[0].find('.sft-req').text()).toBe('是')
    expect(rows[0].find('.sft-null').text()).toBe('否')
    expect(rows[0].find('.sft-default').text()).toBe('—')
    // remark 非必填、可空、显式 default: null → 显示 null
    expect(rows[1].find('.sft-req').text()).toBe('否')
    expect(rows[1].find('.sft-null').text()).toBe('是')
    expect(rows[1].find('.sft-default code').text()).toBe('null')
    // 夹具中的 remark 未声明 description → 说明列仅显示标签
    expect(rows[1].find('.sft-desc-text').exists()).toBe(false)
    // items 约束标签在说明列
    expect(tagsOf(w, 'items')).toContain('至少 1 项')
  })

  it('普通对象数组展开后直接显示元素字段，省略 [item] 行；数组约束保留在数组行', async () => {
    const w = mountTable(buildRootFieldNode(S('OrderCreate'), fx), 'request', 0)
    expect(rowNames(w)).toEqual(['user_id', 'remark', 'items'])
    const itemsRow = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'items')!
    await itemsRow.find('.sft-toggle').trigger('click')
    expect(rowNames(w)).toEqual(['user_id', 'remark', 'items', 'product_id', 'quantity'])
    expect(tagsOf(w, 'items')).toContain('至少 1 项')
    expect(tagsOf(w, 'quantity')).toContain('1 ~ 999')
    // 再次点击收起
    await itemsRow.find('.sft-toggle').trigger('click')
    expect(rowNames(w)).toEqual(['user_id', 'remark', 'items'])
  })

  it('defaultExpandDepth 控制初始展开层级', () => {
    const w1 = mountTable(buildRootFieldNode(S('OrderCreate'), fx), 'request', 1)
    expect(rowNames(w1)).toEqual(['user_id', 'remark', 'items'])
    const w2 = mountTable(buildRootFieldNode(S('OrderCreate'), fx), 'request', 2)
    expect(rowNames(w2)).toEqual(['user_id', 'remark', 'items', 'product_id', 'quantity'])
  })

  it('简单可空联合显示简洁类型文本，不出现分支分组；复杂 oneOf 保留分组且分支为完整行', async () => {
    const w = mountTable(buildRootFieldNode(S('ConfigUpdate'), fx), 'request', 0)
    const descRow = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'description')!
    expect(descRow.find('.sft-type code').text()).toBe('string | null')
    expect(w.find('.sft-group').exists()).toBe(false)
    // 复杂 oneOf（string / integer）
    const w2 = mountTable(buildFieldNode({ oneOf: [{ type: 'string' }, { type: 'integer' }] }, fx, 'mode', '$.mode', false), 'request', 0)
    const row = w2.find('.sft-row')
    await row.find('.sft-toggle').trigger('click')
    expect(w2.findAll('.sft-group-label').map((e) => e.text())).toEqual(['oneOf'])
    expect(w2.findAll('.sft-group-hint')[0].text()).toBe('恰好满足一个分支')
    // 分支渲染为完整行（可查看类型/可空/约束）
    const branchNames = w2.findAll('.sft-row.is-branch .sft-name-text').map((e) => e.text())
    expect(branchNames).toEqual(['分支 1 · string', '分支 2 · integer'])
    const branchTypes = w2.findAll('.sft-row.is-branch .sft-type code').map((e) => e.text())
    expect(branchTypes).toEqual(['string', 'integer'])
  })

  it('allOf 不扁平化：分组展示，分支自身的描述/默认值/枚举/约束均可查看', async () => {
    const node = buildFieldNode(
      {
        allOf: [
          { type: 'string', minLength: 2, description: '至少 2 个字符', default: 'ab' },
          { type: 'string', maxLength: 5, enum: ['ab', 'abc'] }
        ]
      },
      fx,
      'code',
      '$.code',
      false
    )
    const w = mountTable(node, 'request', 0)
    await w.find('.sft-row .sft-toggle').trigger('click')
    expect(w.findAll('.sft-group-label').map((e) => e.text())).toEqual(['allOf'])
    expect(w.findAll('.sft-group-hint')[0].text()).toBe('需同时满足所有分支')
    const branches = w.findAll('.sft-row.is-branch')
    expect(branches).toHaveLength(2)
    expect(branches[0].find('.sft-desc-text').text()).toBe('至少 2 个字符')
    expect(branches[0].find('.sft-default code').text()).toBe('"ab"')
    expect(branches[0].findAll('.sft-tag').map((e) => e.text())).toContain('最少 2 个字符')
    expect(branches[1].findAll('.sft-tag').map((e) => e.text())).toEqual(['枚举："ab" | "abc"', '最多 5 个字符'])
    // 分支约束的原始关键字可通过 title 查看
    const tag = branches[1].findAll('.sft-tag')[1]
    expect(tag.attributes('title')).toBe('maxLength: 5')
  })

  it('基础类型数组不显示展开按钮与 [item] 行；多维数组标签为 integer[][]', () => {
    const s: SchemaObject = {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'integer' } },
        names: { type: 'array', items: { type: 'string' } },
        grid: { type: 'array', items: { type: 'array', items: { type: 'integer' } } },
        anys: { type: 'array', items: true },
        bools: { type: 'array', items: { type: 'boolean' } }
      }
    }
    const w = mountTable(buildRootFieldNode(s, fx), 'request', 2)
    expect(rowTypes(w)).toEqual(['integer[]', 'string[]', 'integer[][]', 'any[]', 'boolean[]'])
    expect(w.findAll('.sft-toggle').length).toBe(0)
    expect(rowNames(w)).toEqual(['ids', 'names', 'grid', 'anys', 'bools'])
  })

  it('元素自身带描述/约束/枚举的数组仍可展开查看 [item]，且元素信息同时以标签保留在数组行', async () => {
    const s: SchemaObject = {
      type: 'object',
      properties: { tags: { type: 'array', items: { type: 'string', minLength: 2, enum: ['ab', 'cd'], description: '标签编码' } } }
    }
    const w = mountTable(buildRootFieldNode(s, fx), 'request', 0)
    const row = w.find('.sft-row')
    expect(row.find('.sft-toggle').exists()).toBe(true)
    expect(row.findAll('.sft-tag').map((e) => e.text())).toEqual(['元素：标签编码', '元素 枚举："ab" | "cd"', '元素 最少 2 个字符'])
    await row.find('.sft-toggle').trigger('click')
    expect(rowNames(w)).toEqual(['tags', '[item]'])
    expect(tagsOf(w, '[item]')).toEqual(['枚举："ab" | "cd"', '最少 2 个字符'])
    expect(rowTypes(w)).toEqual(['string[]', 'string'])
  })

  it('约束说明：范围合并、排他边界、3.0 布尔 exclusive 与 3.1 数值 exclusive、原始关键字可查看', () => {
    const s: SchemaObject = {
      type: 'object',
      additionalProperties: false,
      minProperties: 1,
      properties: {
        range: { type: 'integer', minimum: 1, maximum: 100 },
        ex30: { type: 'integer', minimum: 0, exclusiveMinimum: true },
        ex31: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 100 },
        str: { type: 'string', minLength: 3, maxLength: 32, pattern: '^[a-z]+$' },
        arr: { type: 'array', minItems: 1, maxItems: 10, uniqueItems: true, items: { type: 'string' } },
        multi: { type: 'integer', multipleOf: 5 },
        onlyMin: { type: 'integer', minimum: 5 }
      }
    }
    const w = mountTable(buildRootFieldNode(s, fx), 'request', 0)
    expect(tagsOf(w, 'range')).toEqual(['1 ~ 100'])
    expect(tagsOf(w, 'ex30')).toEqual(['> 0'])
    expect(tagsOf(w, 'ex31')).toEqual(['> 0', '< 100']) // 排他边界分别输出
    expect(tagsOf(w, 'str')).toEqual(['3 ~ 32 个字符', '正则约束'])
    expect(tagsOf(w, 'arr')).toEqual(['1 ~ 10 项', '元素不可重复'])
    expect(tagsOf(w, 'multi')).toEqual(['必须为 5 的倍数'])
    expect(tagsOf(w, 'onlyMin')).toEqual(['≥ 5'])
    // 原始关键字通过 title 查看
    const patternTag = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'str')!.findAll('.sft-tag')[1]
    expect(patternTag.attributes('title')).toBe('pattern: "^[a-z]+$"')
    const ex30Tag = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'ex30')!.find('.sft-tag')
    expect(ex30Tag.attributes('title')).toBe('minimum: 0, exclusiveMinimum: true')
  })

  it('默认值正确展示 false / 0 / 空字符串 / null / 空数组 / 空对象；无默认值显示 —', () => {
    const s: SchemaObject = {
      type: 'object',
      properties: {
        f: { type: 'boolean', default: false },
        z: { type: 'integer', default: 0 },
        e: { type: 'string', default: '' },
        n: { type: ['string', 'null'], default: null },
        a: { type: 'array', items: { type: 'string' }, default: [] },
        o: { type: 'object', default: { k: 1 } },
        none: { type: 'string' }
      }
    }
    const w = mountTable(buildRootFieldNode(s, fx), 'request', 0)
    const defaults = w.findAll('.sft-row').map((r) => r.find('.sft-default').text())
    expect(defaults).toEqual(['false', '0', '""', 'null', '[]', '{"k":1}', '—'])
  })

  it('含无法表达的高级关键字（3.1 tuple items / not）时提示查看原始定义', () => {
    const w = mountTable(buildRootFieldNode(S('TupleItems'), fx), 'request', 0)
    expect(tagsOf(w, '(root)')[0]).toContain('含高级关键字（tuple items）')
    const n = buildFieldNode({ not: { type: 'string' } }, fx, 'x', '$.x', false)
    const w2 = mountTable(n, 'request', 0)
    expect(tagsOf(w2, 'x')[0]).toContain('含高级关键字（not）')
  })

  it('递归引用：成环处显示模型名与「递归引用」标签，不无限展开', async () => {
    const w = mountTable(buildRootFieldNode(S('Node'), fx), 'response', 1)
    const names = rowNames(w)
    expect(names).toEqual(['name', 'children', 'parent'])
    // parent 直接引用自身 → recursive
    const parentRow = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'parent')!
    expect(parentRow.find('.sft-type code').text()).toBe('Node')
    expect(parentRow.findAll('.sft-tag').map((e) => e.text())).toContain('递归引用 → Node')
    // 展开 children 数组 → 元素为 recursive：显示 [item] 行并标记递归，不再继续展开
    const childrenRow = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'children')!
    await childrenRow.find('.sft-toggle').trigger('click')
    expect(rowNames(w)).toEqual(['name', 'children', '[item]', 'parent'])
    const inner = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === '[item]')!
    expect(inner.find('.sft-type code').text()).toBe('Node')
    expect(inner.findAll('.sft-tag').map((e) => e.text())).toContain('递归引用 → Node')
    // 递归元素行不可再展开（无 toggle）
    expect(inner.find('.sft-toggle').exists()).toBe(false)
    expect(w.findAll('.sft-row').length).toBe(4)
  })

  it('未解析引用 / Any / never / 文件字段 的标记', () => {
    const w = mountTable(buildRootFieldNode(S('LegacyNullable'), fx), 'request', 0)
    expect(tagsOf(w, 'missing_ref')[0]).toContain('未解析引用（引用不存在）：NotFound')
    expect(tagsOf(w, 'external_ref')[0]).toContain('未解析引用（外部引用）')
    expect(tagsOf(w, 'any_field')).toContain('任意类型')
    expect(tagsOf(w, 'never_field')).toContain('不允许任何值')
    expect(w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'any_field')!.find('.sft-null').text()).toBe('是')
    expect(w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'never_field')!.find('.sft-null').text()).toBe('否')
    const file = buildFieldNode({ type: 'string', format: 'binary', contentMediaType: 'application/pdf' }, fx, 'file', '$.file', true)
    const w2 = mountTable(file, 'request', 0)
    expect(w2.find('.sft-type code').text()).toBe('string<binary>')
    expect(w2.find('.sft-tag').text()).toBe('文件 · application/pdf')
  })

  it('readOnly / writeOnly 按上下文提示，不误导必填性', () => {
    const schema: SchemaObject = {
      type: 'object',
      required: ['id', 'token'],
      properties: {
        id: { type: 'string', readOnly: true },
        token: { type: 'string', writeOnly: true }
      }
    }
    const req = mountTable(buildRootFieldNode(schema, fx), 'request', 0)
    expect(req.findAll('.sft-row')[0].find('.sft-req').text()).toBe('—')
    expect(req.findAll('.sft-row')[0].find('.sft-tag').text()).toBe('readOnly · 仅响应，请求不发送')
    expect(req.findAll('.sft-row')[1].find('.sft-req').text()).toBe('是')
    const resp = mountTable(buildRootFieldNode(schema, fx), 'response', 0)
    expect(resp.findAll('.sft-row')[0].find('.sft-req').text()).toBe('是')
    expect(resp.findAll('.sft-row')[1].find('.sft-req').text()).toBe('—')
    expect(resp.findAll('.sft-row')[1].find('.sft-tag').text()).toBe('writeOnly · 仅请求，响应不返回')
  })

  it('字典 / 根级数组 / 根级基础类型 / 空对象', () => {
    const dict = mountTable(buildRootFieldNode(S('Dict'), fx), 'response', 0)
    expect(rowTypes(dict)).toEqual(['OrderItem'])
    expect(rowNames(dict)).toEqual(['[value]'])
    const arr = mountTable(buildRootFieldNode(S('TupleItems'), fx), 'response', 0)
    expect(rowNames(arr)).toEqual(['(root)'])
    expect(rowTypes(arr)).toEqual(['string[]'])
    const str = mountTable(buildRootFieldNode({ type: 'string', format: 'date-time' }, fx), 'response', 0)
    expect(rowTypes(str)).toEqual(['string<date-time>'])
    const empty = mountTable(buildRootFieldNode({ type: 'object' }, fx), 'response', 0)
    expect(empty.find('.sft-empty').text()).toBe('未声明字段结构')
  })

  it('真实演示：DepartmentNode 递归树与 PageData 分页模型', async () => {
    const tree = mountTable(buildRootFieldNode(S('DepartmentNode'), demo), 'response', 2)
    const names = rowNames(tree)
    // depth<2 默认展开：children 数组展开后元素为递归引用 → 显示 [item] 行并标记
    expect(names).toEqual(['id', 'name', 'parent_id', 'type', 'leader', 'sort', 'children', '[item]'])
    const typeRow = tree.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'type')!
    expect(typeRow.find('.sft-type code').text()).toBe('DeptType')
    expect(typeRow.findAll('.sft-tag').map((e) => e.text())[0]).toContain('枚举："company" | "department" | "team"')
    const page = mountTable(buildRootFieldNode(S('PageData'), demo), 'response', 2)
    // items 为 list[Any]：基础类型数组直接显示 any[]，不出现展开按钮与 [item] 行
    expect(rowNames(page)).toEqual(['items', 'meta', 'page', 'page_size', 'total', 'total_pages'])
    const itemsRow = page.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'items')!
    expect(itemsRow.find('.sft-type code').text()).toBe('any[]')
    expect(itemsRow.find('.sft-toggle').exists()).toBe(false)
  })

  it('真实演示：PageResult[UserInfo] 复杂分页（明确 DTO 列表 + 部门 + 角色）', () => {
    const root = resolveDemo('/schema-tests/nesting/page-result', 'get')
    const w = mountTable(root, 'response', 3)
    const names = rowNames(w)
    // depth 3：items(1) → UserInfo 字段(2) 可见；department / roles 的子字段(3) 默认折叠；meta(1) 展开
    expect(names).toEqual([
      'items', 'id', 'username', 'display_name', 'status', 'department', 'roles', 'last_login_at',
      'meta', 'page', 'page_size', 'total', 'total_pages'
    ])
    const deptRow = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'department')!
    expect(deptRow.find('.sft-type code').text()).toBe('Department')
    const statusRow = w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === 'status')!
    expect(statusRow.find('.sft-default code').text()).toBe('"active"')
    // depth 4：展开 department 与 roles 的子字段
    const w4 = mountTable(root, 'response', 4)
    expect(rowNames(w4).slice(0, 12)).toEqual(['items', 'id', 'username', 'display_name', 'status', 'department', 'id', 'name', 'roles', 'id', 'name', 'level'])
  })

  it('真实演示：discriminated union 显示判别字段；tuple items 提示；additionalProperties: false', () => {
    const pet = resolveDemo('/schema-tests/combinators/pet', 'post')
    const w = mountTable(pet, 'request', 1)
    expect(tagsOf(w, '(root)')[0]).toMatch(/^判别字段：pet_type（(cat|dog|bird)( \/ (cat|dog|bird)){2}）$/)
    expect(w.findAll('.sft-row.is-branch').length).toBe(3)
    const coll = resolveDemo('/schema-tests/constraints/collections', 'post')
    const w2 = mountTable(coll, 'request', 0)
    expect(tagsOf(w2, 'tuple_fixed').some((t) => t.includes('prefixItems'))).toBe(true)
    const strict = resolveDemo('/schema-tests/nesting/strict-object', 'post')
    // additionalProperties: false 位于根对象：根不渲染自身行，约束由 EndpointDetail 根级展示；此处验证 FieldNode 已带约束
    expect(strict.constraints.map(constraintLabel)).toEqual(['不允许额外属性'])
  })

  it('真实演示：基础类型数组接口无任何展开按钮；元素约束数组保留展开', () => {
    const prim = resolveDemo('/schema-tests/arrays/primitive', 'post')
    const w = mountTable(prim, 'request', 2)
    expect(rowNames(w)).toEqual(['ints', 'strs', 'bools', 'nums', 'anys', 'nullable_items', 'nullable_array'])
    expect(rowTypes(w)).toEqual(['integer[]', 'string[]', 'boolean[]', 'number[]', 'any[]', '(string | null)[]', 'integer[] | null'])
    expect(w.findAll('.sft-toggle').length).toBe(0)
    const el = resolveDemo('/schema-tests/arrays/element-constraints', 'post')
    const w2 = mountTable(el, 'request', 0)
    // short_codes / positive / described 可展开；emails 元素仅 format（已体现在 string<email>[] 标签）无需展开
    expect(w2.findAll('.sft-row .sft-toggle').length).toBe(3)
    expect(tagsOf(w2, 'short_codes')).toContain('元素 2 ~ 4 个字符')
  })

  it('多维 DTO 数组 Tag[][][] 可展开：一次点击展开中间 [item] 层并显示 Tag 字段；integer[][] 不展开', async () => {
    const root = resolveDemo('/schema-tests/arrays/dto', 'post')
    const w = mountTable(root, 'request', 0)
    expect(rowTypes(w).slice(0, 3)).toEqual(['Tag[]', 'integer[][]', 'Tag[][][]'])
    // 递归模型在输入 / 输出校验模式下 schema 不同时，FastAPI 会命名为 RecursiveNode-Input
    expect(rowTypes(w)[3]).toMatch(/RecursiveNode(-Input)?\[\]/)
    const rowOf = (name: string) => w.findAll('.sft-row').find((r) => r.find('.sft-name-text').text() === name)!
    // 基础类型多维数组：无 toggle
    expect(rowOf('matrix').find('.sft-toggle').exists()).toBe(false)
    // 最内层为 DTO 的多维数组：可展开
    expect(rowOf('cube').find('.sft-toggle').exists()).toBe(true)
    await rowOf('cube').find('.sft-toggle').trigger('click')
    expect(rowNames(w)).toEqual(['tags', 'matrix', 'cube', '[item]', '[item]', 'id', 'label', 'recursive'])
    const itemTypes = w.findAll('.sft-row').filter((r) => r.find('.sft-name-text').text() === '[item]').map((r) => r.find('.sft-type code').text())
    expect(itemTypes).toEqual(['Tag[][]', 'Tag[]'])
    // 中间层已自动展开（无 toggle 或 toggle 为展开态），叶子字段直接可见
    expect(rowOf('id').find('.sft-type code').text()).toBe('integer')
    expect(rowOf('label').find('.sft-type code').text()).toBe('string')
  })
})
