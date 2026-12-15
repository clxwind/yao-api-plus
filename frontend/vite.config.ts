import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 工程化说明：
// - `@` 别名指向 src，保持导入路径稳定、可重构。
// - dev 代理把 `/yao-api-plus` 转发到后端 FastAPI（yao-api-plus 服务层），
//   未启动后端时由 public/yao-api/* 提供 mock，使前端可独立开发。
// - 生产构建产物由 yao_api_plus 包挂载到 `/docs/yao-api-plus`。
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/yao-api-plus': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        // 默认（未设 VITE_USE_BACKEND=true）回退到 public/yao-api/* 的 mock，
        // 使前端可脱离后端独立开发；对接真实后端时开启该环境变量。
        bypass(req) {
          if (process.env.VITE_USE_BACKEND !== 'true') {
            return req.url
          }
          return null
        }
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true
  }
})
