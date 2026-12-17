import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 路径契约回归测试：文档页面、静态资源与内部数据接口统一位于 mount_path 之下
 * （默认 /yaodoc）。从「源码配置 + 实际构建产物」两端锁定契约：
 * - 前端生产构建使用相对 base（./），不绑定任何挂载路径；
 * - 前端不硬编码内部数据接口路径，按文档页面 URL 解析；
 * - 后端三端适配器与 CLI 的默认挂载路径为 /yaodoc，且不再注册 /yao-api/* 路由。
 */
const repoRoot = resolve(__dirname, '../../../..')
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf-8')

describe('路径契约（统一挂载路径 /yaodoc）', () => {
  it('Vite 生产构建使用相对 base，不再固定为任何挂载路径', () => {
    const cfg = read('frontend/vite.build.config.mts')
    expect(cfg).toMatch(/base:\s*['"]\.\/['"]/)
    expect(cfg).not.toMatch(/base:\s*['"]\/docs\//)
    expect(cfg).toMatch(/publicDir:\s*false/)
    expect(cfg).toMatch(/sourcemap:\s*false/)
  })

  it('Vite 开发服务器按默认挂载路径提供页面，并只代理三个内部数据接口', () => {
    const cfg = read('frontend/vite.config.ts')
    expect(cfg).toMatch(/base:\s*['"]\/yaodoc\/['"]/)
    expect(cfg).toMatch(/sourcemap:\s*false/)
    expect(cfg).toMatch(/DATA_FILES = \['openapi\.json', 'config\.json', 'auth\.json'\]/)
    expect(cfg).toMatch(/\/yaodoc\/\$\{file\}/)
    // 不再代理旧的独立数据接口前缀
    expect(cfg).not.toMatch(/['"]\/yao-api['"]\s*:/)
    expect(cfg).not.toMatch(/['"]\/yao-api\//)
  })

  it('内置前端 index.html 的资源引用均为 ./assets/ 相对路径且文件存在（同一产物可挂任意路径）', () => {
    const index = read('src/yaodoc/ui/dist/index.html')
    // 静态标题为语言中性的品牌名；运行时由前端按当前语言回退（YaoDoc 文档 / YaoDoc Docs），业务标题优先
    expect(index).toContain('<title>YaoDoc</title>')
    const refs = [...index.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1])
    expect(refs.length).toBeGreaterThanOrEqual(3) // js + css + favicon
    // 不允许任何绝对路径资源引用（否则自定义挂载路径会白屏）
    expect([...index.matchAll(/(?:src|href)="(\/[^"]+)"/g)]).toHaveLength(0)
    expect(index).not.toContain('/docs/yao-api')
    expect(index).not.toContain('/yao-api/')
    for (const ref of refs) {
      const file = resolve(repoRoot, 'src/yaodoc/ui/dist', ref.slice(2))
      expect(readFileSync(file).length, ref).toBeGreaterThan(0)
    }
  })

  it('内置前端声明了 SVG 站点图标（相对路径，不占用业务应用的 /favicon.ico）', () => {
    const index = read('src/yaodoc/ui/dist/index.html')
    const m = index.match(/<link[^>]*rel="icon"[^>]*type="image\/svg\+xml"[^>]*href="(\.\/assets\/[^"]+\.svg)"/)
    expect(m, 'index.html 缺少 <link rel="icon" type="image/svg+xml">').not.toBeNull()
    const svg = readFileSync(resolve(repoRoot, 'src/yaodoc/ui/dist', m![1].slice(2)), 'utf-8')
    expect(svg).toContain('<svg')
    expect(svg).toContain('#1677ff')
    expect(read('frontend/src/assets/favicon.svg')).toContain('<svg')
    expect(read('frontend/index.html')).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\/src\/assets\/favicon\.svg"/)
  })

  it('前端内部数据接口按文档页面 URL 解析，不硬编码 /yao-api/ 或 /docs/yao-api', () => {
    const api = read('frontend/src/api/openapi.ts')
    expect(api).toMatch(/export \{ resolveDocsBase \} from '\.\/docsBase'/)
    expect(read('frontend/src/api/docsBase.ts')).toContain('export function resolveDocsBase(')
    expect(api).not.toMatch(/['"]\/yao-api\//)
    expect(api).not.toMatch(/\/docs\/yao-api(?!-plus)/)
    // 在线调试的业务请求层与文档挂载路径无关（使用 Base URL / servers）
    const request = read('frontend/src/api/request.ts')
    expect(request).not.toMatch(/\/yao-api\/|\/docs\//)
  })

  it('正式生产产物不包含 source map 文件或 sourceMappingURL 引用', () => {
    const assetDir = resolve(repoRoot, 'src/yaodoc/ui/dist/assets')
    const files = readdirSync(assetDir)
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([])
    for (const file of files.filter((f) => f.endsWith('.js'))) {
      expect(readFileSync(resolve(assetDir, file), 'utf-8')).not.toContain('sourceMappingURL=')
    }
  })

  it('语言资源随主包打包（中英文离线可用）：index.html 不引用外部资源，主包含两套消息且无运行时语言文件请求', () => {
    const index = read('src/yaodoc/ui/dist/index.html')
    expect([...index.matchAll(/(?:src|href)="((?:https?:)?\/\/[^"]+)"/g)]).toHaveLength(0)
    const assetDir = resolve(repoRoot, 'src/yaodoc/ui/dist/assets')
    const js = readdirSync(assetDir)
      .filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(resolve(assetDir, f), 'utf-8'))
      .join('\n')
    expect(js).toContain('接口分组') // zh-CN 消息
    expect(js).toContain('Endpoint Groups') // en-US 消息
    expect(js).not.toMatch(/["'`][^"'`]*\/locales?\/[^"'`]*["'`]/) // 不按需加载语言文件
  })

  it('后端三端适配器与 CLI 的默认挂载路径为 /yaodoc，不再注册 /yao-api/* 路由', () => {
    for (const f of [
      'src/yaodoc/core.py',
      'src/yaodoc/flask_adapter.py',
      'src/yaodoc/django_adapter.py',
      'src/yaodoc/cli.py'
    ]) {
      const src = read(f)
      expect(src, f).toContain('DEFAULT_MOUNT_PATH')
      expect(src, f).not.toContain('"/yao-api/')
      expect(src, f).not.toContain("'/yao-api/")
    }
    const paths = read('src/yaodoc/paths.py')
    expect(paths).toMatch(/DEFAULT_MOUNT_PATH\s*=\s*"\/yaodoc"/)
    // 内部路由过滤不再依赖固定前缀
    const spec = read('src/yaodoc/spec.py')
    expect(spec).not.toContain('INTERNAL_PATH_PREFIX')
    expect(spec).not.toContain('"/yao-api/"')
  })

  it('开发 Mock 位于 public/（由 dev server 在 base 路径下提供），前端产物同步脚本校验相对路径契约并保留名称防护', () => {
    for (const file of ['openapi.json', 'config.json', 'auth.json']) {
      expect(readFileSync(resolve(repoRoot, 'frontend/public', file)).length).toBeGreaterThan(0)
    }
    const sync = read('scripts/sync_ui_dist.py')
    expect(sync).toContain('removeprefix("./")')
    // 当前与历史品牌绝对路径、Mock 目录仅作为污染防护出现；脚本行为由 Python 测试覆盖
    expect(sync).toContain('_BRAND_ABSOLUTE_PREFIXES')
    expect(sync).toContain('_MOCK_DIRECTORIES')
  })
})
