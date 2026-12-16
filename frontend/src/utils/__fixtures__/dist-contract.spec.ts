import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 内置前端构建产物与前后端契约的回归测试。
 * 背景：项目更名期间曾出现挂载路径与前端 base 不一致导致白屏 / 404，
 * 这里从「源码配置 + 实际构建产物」两端锁定契约路径。
 */
const repoRoot = resolve(__dirname, '../../../..')
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf-8')

describe('文档访问路径契约（/docs/yao-api/ 与 /yao-api/*）', () => {
  it('Vite 生产构建 base 固定为 /docs/yao-api/', () => {
    const cfg = read('frontend/vite.build.config.mts')
    expect(cfg).toMatch(/base:\s*['"]\/docs\/yao-api\/['"]/)
    expect(cfg).not.toContain('/docs/yao-api-plus')
  })

  it('Vite 开发代理的数据接口前缀固定为 /yao-api', () => {
    const cfg = read('frontend/vite.config.ts')
    expect(cfg).toMatch(/['"]\/yao-api['"]:\s*\{/)
    expect(cfg).not.toContain('/yao-api-plus')
    expect(cfg).not.toContain('/docs/yao-api-plus')
  })

  it('内置前端 index.html 引用的资源均以 /docs/yao-api/ 开头且文件存在', () => {
    const index = read('src/yao_api_plus/ui/dist/index.html')
    expect(index).toContain('<title>yao-api-plus 文档</title>')
    const refs = [...index.matchAll(/(?:src|href)="(\/docs\/yao-api\/[^"]+)"/g)].map((m) => m[1])
    expect(refs.length).toBeGreaterThan(0)
    expect(refs.every((r) => r.startsWith('/docs/yao-api/assets/'))).toBe(true)
    expect(index).not.toContain('/docs/yao-api-plus')
    for (const ref of refs) {
      const file = resolve(repoRoot, 'src/yao_api_plus/ui/dist', ref.replace('/docs/yao-api/', ''))
      expect(readFileSync(file).length, ref).toBeGreaterThan(0)
    }
  })

  it('内置前端声明了站点图标（SVG，随 base 打包到 assets/ 下，不占用业务应用的 /favicon.ico）', () => {
    const index = read('src/yao_api_plus/ui/dist/index.html')
    const m = index.match(/<link[^>]*rel="icon"[^>]*type="image\/svg\+xml"[^>]*href="(\/docs\/yao-api\/[^"]+\.svg)"/)
    expect(m, 'index.html 缺少 <link rel="icon" type="image/svg+xml">').not.toBeNull()
    const ref = m![1]
    expect(ref.startsWith('/docs/yao-api/assets/')).toBe(true)
    // 不是外部网络资源，也不挂在站点根路径
    expect(index).not.toMatch(/rel="icon"[^>]*href="(https?:)?\/\//)
    expect(ref).not.toMatch(/^\/favicon/)
    const svg = readFileSync(resolve(repoRoot, 'src/yao_api_plus/ui/dist', ref.replace('/docs/yao-api/', '')), 'utf-8')
    expect(svg).toContain('<svg')
    expect(svg).toContain('#1677ff')
    // 源码与产物一致：开发服务器与生产构建引用同一份 SVG
    expect(read('frontend/src/assets/favicon.svg')).toContain('<svg')
    expect(read('frontend/index.html')).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\/src\/assets\/favicon\.svg"/)
  })

  it('前端数据接口请求地址为 /yao-api/*，不随品牌更名变化', () => {
    const api = read('frontend/src/api/openapi.ts')
    expect(api).toContain("'/yao-api/openapi.json'")
    expect(api).toContain("'/yao-api/config.json'")
    expect(api).toContain("'/yao-api/auth.json'")
    expect(api).not.toContain('/yao-api-plus')
  })

  it('后端三端适配器与 CLI 的默认挂载路径为 /docs/yao-api', () => {
    for (const f of [
      'src/yao_api_plus/core.py',
      'src/yao_api_plus/flask_adapter.py',
      'src/yao_api_plus/django_adapter.py',
      'src/yao_api_plus/cli.py'
    ]) {
      const src = read(f)
      expect(src, f).toContain('/docs/yao-api')
      expect(src, f).not.toContain('/docs/yao-api-plus')
    }
  })
})
