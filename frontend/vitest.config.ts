import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// vitest 配置：与 vite.config.ts 共用 @ 别名，供 utils / store 层做纯函数单测。
// 不启动 dev server，不依赖浏览器；组件测试可按需引入 @vue/test-utils + jsdom。
export default defineConfig({
  plugins: [vue()],
  // vue-i18n 特性开关，与 vite.config.ts / vite.build.config.mts 保持一致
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
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    reporters: 'default'
  }
})
