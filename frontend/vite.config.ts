import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 开发服务器配置：与生产路径契约保持一致。
// - base 固定为默认挂载路径 /yaodoc/，开发页面位于 http://localhost:5173/yaodoc/，
//   前端据此解析内部数据接口地址（src/api/openapi.ts），与生产行为相同；
// - 仅代理三个内部数据接口到后端 FastAPI（默认 :8000，同一路径，无需重写）；
//   未设置 VITE_USE_BACKEND=true 时回退到 public/*.json 的 Mock（dev server 在 base 下提供 public 文件），
//   使前端可独立开发。
// - 生产构建使用 vite.build.config.mts（相对 base），产物由 yaodoc 包挂载到任意 mount_path。
const DATA_FILES = ['openapi.json', 'config.json', 'auth.json']
const DATA_PROXY = Object.fromEntries(
  DATA_FILES.map((file) => [
    `/yaodoc/${file}`,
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

// vue-i18n 构建期特性开关：仅使用 Composition API（去掉 legacy API 代码），生产剥离 devtools 钩子。
// 三份 Vite 配置（vite.config.ts / vite.build.config.mts / vitest.config.ts）必须保持一致。
export default defineConfig({
  plugins: [vue()],
  base: '/yaodoc/',
  define: {
    __VUE_I18N_LEGACY_API__: 'false',
    __VUE_I18N_FULL_INSTALL__: 'false',
    __INTLIFY_PROD_DEVTOOLS__: 'false'
  },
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
