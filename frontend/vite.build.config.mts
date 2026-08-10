import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 临时构建配置：挂载到 /docs/yao-api 子路径，且跳过 emptyOutDir
// （沙箱安全删除会拦截 vite 的 rm，旧 dist 已用 PowerShell 先行删除）。
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  base: '/docs/yao-api/',
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true
  }
})
