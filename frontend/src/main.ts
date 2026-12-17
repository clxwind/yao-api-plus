import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import App from './App.vue'
import { installI18n } from './i18n'
import './styles/main.css'
// 统一 Schema 表格样式（参数表 / 字段树 / 组合分支共用），全局引入一次
import './styles/schema-table.css'

// 当前全量引入 Element Plus；若后续优先优化包体积，可改为按需注册。
const app = createApp(App)
app.use(createPinia())
app.use(ElementPlus)
// 安装 i18n（在 mount 之前）：按已保存偏好 / 浏览器语言决定初始语言，并同步 <html lang>
installI18n(app)
app.mount('#app')
