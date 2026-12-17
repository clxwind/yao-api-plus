import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { readLocal, writeLocal } from './instanceStorage'

// UI 偏好状态层：主题皮肤 + 左侧树收起态。与文档数据状态（doc store）解耦。
// 通过 CSS 变量（data-theme）与 html.dark 类驱动换肤，并按文档实例持久化到 localStorage
// （store/instanceStorage.ts）：同源下不同文档实例的界面偏好互不干扰。
// 界面语言不在此维护：唯一状态来源是 vue-i18n（见 i18n/index.ts），避免双向同步。

export type ThemeKey = 'blue' | 'green' | 'rose' | 'dark'

export interface ThemeMeta {
  key: ThemeKey
  color: string // 皮肤选择器中展示的色块
  dark: boolean
}

// 只保留稳定 key；显示名由 i18n 的 theme.* 在渲染时翻译
export const THEMES: ThemeMeta[] = [
  { key: 'blue', color: '#1677ff', dark: false },
  { key: 'green', color: '#18a058', dark: false },
  { key: 'rose', color: '#f04866', dark: false },
  { key: 'dark', color: '#141414', dark: true }
]

const THEME_KEY = 'ui-theme'
const SIDEBAR_KEY = 'ui-sidebar-collapsed'

let transitionTimer: ReturnType<typeof setTimeout> | null = null

function applyTheme(theme: ThemeKey): void {
  const root = document.documentElement
  // 切换皮肤时临时给整页元素加颜色过渡（约 350ms），避免颜色瞬间跳变晃眼；
  // 过渡结束后移除，避免影响日常 hover 等交互的过渡表现。
  root.classList.add('theme-transition')
  // 用 setAttribute 直接写 data-theme（比 dataset 更直白，避免任何环境差异）；
  // 暗色额外加 .dark 类以触发 Element Plus 官方暗色变量。
  root.setAttribute('data-theme', theme)
  root.classList.toggle('dark', theme === 'dark')
  if (transitionTimer) clearTimeout(transitionTimer)
  transitionTimer = setTimeout(() => {
    root.classList.remove('theme-transition')
  }, 350)
}

function loadTheme(): ThemeKey {
  const stored = readLocal(THEME_KEY)
  if (stored && THEMES.some((t) => t.key === stored)) return stored as ThemeKey
  return 'blue'
}

export const useUiStore = defineStore('ui', () => {
  const theme = ref<ThemeKey>(loadTheme())
  const sidebarCollapsed = ref<boolean>(readLocal(SIDEBAR_KEY) === '1')

  // 初始化即应用一次，避免首屏闪烁
  applyTheme(theme.value)

  watch(theme, (t) => {
    applyTheme(t)
    writeLocal(THEME_KEY, t)
  })

  watch(sidebarCollapsed, (c) => {
    writeLocal(SIDEBAR_KEY, c ? '1' : '0')
  })

  function setTheme(t: ThemeKey): void {
    theme.value = t
  }

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }

  return { theme, sidebarCollapsed, setTheme, toggleSidebar }
})
