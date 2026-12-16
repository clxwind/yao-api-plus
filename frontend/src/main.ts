import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import App from './App.vue'
import './styles/main.css'
// 统一 Schema 表格样式（参数表 / 字段树 / 组合分支共用），全局引入一次
import './styles/schema-table.css'

// 当前全量引入 Element Plus；若后续优先优化包体积，可改为按需注册。
const app = createApp(App)
app.use(createPinia())
app.use(ElementPlus)
app.mount('#app')
