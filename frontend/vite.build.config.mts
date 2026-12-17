import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// 生产构建配置：相对 base（./）。
// - base './'：index.html 中的 JS / CSS / favicon 等资源均使用相对路径，同一份产物可挂载到
//   任意 mount_path（默认 /yaodoc，也可自定义如 /api-reference），无需重新构建；
// - 内部数据接口（openapi.json / config.json / auth.json）由前端按文档页面 URL 解析
//   （见 src/api/openapi.ts），同样不依赖构建期路径；
// - publicDir: false —— public/ 下的 Mock 仅供开发服务器使用，不复制进发布产物；
// - emptyOutDir: true —— 每次构建清空 dist，避免历史 hash 文件堆积后被 sync 进 wheel。
// - sourcemap: false —— 正式发布产物不包含 source map（开发调试由开发服务器负责）。
// - define —— vue-i18n 特性开关（仅 Composition API、剥离 devtools 钩子），与 vite.config.ts / vitest.config.ts 保持一致。
export default defineConfig({
  plugins: [vue()],
  publicDir: false,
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
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
})
