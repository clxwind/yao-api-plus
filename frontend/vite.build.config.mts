import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 生产构建配置：挂载到 /docs/yao-api 子路径。
// - publicDir: false —— public/yao-api/* 仅为开发服务器（npm run dev）提供 Mock，
//   生产包由后端 /yao-api/* 动态提供数据，不应把 Mock 复制进发布产物；
// - emptyOutDir: true —— 每次构建清空 dist，避免历史 hash 文件堆积后被 sync 进 wheel。
export default defineConfig({
  plugins: [vue()],
  publicDir: false,
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  base: '/docs/yao-api/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true
  }
})
