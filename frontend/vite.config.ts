import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 开发服务器配置：与生产路径契约保持一致。
// - base 固定为默认挂载路径 /docs/yao-api-plus/，开发页面位于 http://localhost:5173/docs/yao-api-plus/，
//   前端据此解析内部数据接口地址（src/api/openapi.ts），与生产行为相同；
// - 仅代理三个内部数据接口到后端 FastAPI（默认 :8000，同一路径，无需重写）；
//   未设置 VITE_USE_BACKEND=true 时回退到 public/*.json 的 Mock（dev server 在 base 下提供 public 文件），
//   使前端可独立开发。
// - 生产构建使用 vite.build.config.mts（相对 base），产物由 yao_api_plus 包挂载到任意 mount_path。
const DATA_FILES = ['openapi.json', 'config.json', 'auth.json']
const DATA_PROXY = Object.fromEntries(
  DATA_FILES.map((file) => [
    `/docs/yao-api-plus/${file}`,
    {
      target: 'http://localhost:8000',
      changeOrigin: true,
      bypass(req) {
        if (process.env.VITE_USE_BACKEND !== 'true') {
          return req.url
        }
        return null
      }
    }
  ])
)

export default defineConfig({
  plugins: [vue()],
  base: '/docs/yao-api-plus/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    proxy: DATA_PROXY
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }
})
