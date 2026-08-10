import type { SchemaObject, ReferenceObject, OpenAPISpec } from '@/types/openapi'

// schema 展示辅助：处理 $ref 与 3.1 的 type 数组写法（nullable 等）。

export function isRef(o: unknown): o is ReferenceObject {
  return !!o && typeof o === 'object' && '$ref' in (o as Record<string, unknown>)
}

export function refName(ref: string): string {
  const parts = ref.split('/')
  return parts[parts.length - 1] ?? ref
}

export function schemaTypeName(schema?: SchemaObject | ReferenceObject): string {
  if (!schema) return '-'
  if (isRef(schema)) return refName(schema.$ref)
  const s = schema as SchemaObject
  if (Array.isArray(s.type)) return s.type.join(' | ')
  return s.type ?? (s.properties ? 'object' : '-')
}

// 解析 OpenAPI 内部 $ref（目前仅支持 #/components/{schemas|...}/*）
export function resolveRef<T = SchemaObject>(ref: string, spec: OpenAPISpec | null): T | null {
  if (!spec || !ref.startsWith('#/')) return null
  const parts = ref.replace(/^#\//, '').split('/')
  let cur: unknown = spec
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return null
    cur = (cur as Record<string, unknown>)[p]
  }
  return (cur as T) ?? null
}

// 由 schema 生成一个可用于表单默认值 / 模拟响应的示例值。
// 递归处理 $ref / array / object / enum / format / default，带循环引用保护。
export function generateExample(
  schema: SchemaObject | ReferenceObject | null | undefined,
  spec: OpenAPISpec | null,
  seen: Set<string> = new Set()
): unknown {
  if (!schema) return null
  if (isRef(schema)) {
    const name = refName(schema.$ref)
    if (seen.has(name)) return null // 循环引用保护
    const resolved = resolveRef<SchemaObject>(schema.$ref, spec)
    if (!resolved) return null
    seen.add(name)
    const ex = generateExample(resolved, spec, seen)
    seen.delete(name)
    return ex
  }

  const s = schema as SchemaObject
  if (s.default !== undefined) return s.default
  if (s.example !== undefined) return s.example
  if (s.enum && s.enum.length) return s.enum[0]

  if (Array.isArray(s.type)) {
    const t = (s.type.find((x) => x !== 'null') as string) ?? 'string'
    return primitiveExample(t, s)
  }

  if (s.type === 'array') {
    // s.items 自身可能是 $ref，generateExample 顶部已处理 ref 解析，直接透传即可
    return [generateExample(s.items, spec, seen)]
  }

  if (s.type === 'object' || s.properties) {
    const obj: Record<string, unknown> = {}
    if (s.properties) {
      for (const [k, v] of Object.entries(s.properties)) {
        obj[k] = generateExample(v, spec, seen)
      }
    }
    return obj
  }

  return primitiveExample(s.type ?? 'string', s)
}

function primitiveExample(type: string, s: SchemaObject): unknown {
  switch (type) {
    case 'integer':
    case 'number':
      return 0
    case 'boolean':
      return true
    case 'string':
      if (s.format === 'date-time') return new Date().toISOString()
      if (s.format === 'date') return new Date().toISOString().slice(0, 10)
      if (s.format === 'email') return 'user@example.com'
      if (s.format === 'uuid') return '00000000-0000-0000-0000-000000000000'
      if (s.format === 'password') return '********'
      return 'string'
    default:
      return null
  }
}
