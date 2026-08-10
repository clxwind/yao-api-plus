import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import App from './App.vue'
import './styles/main.css'

// 注：当前为全量引入 Element Plus，开发期最稳。
// 工程权衡：全量引入会增加包体积，M2 前会迁移到 on-demand 引入
// （unplugin-vue-components + unplugin-auto-import 的 ElementPlusResolver），
// 届时移除此处全量注册。
const app = createApp(App)
app.use(createPinia())
app.use(ElementPlus)
app.mount('#app')
