import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type GlobalParamType = 'header' | 'query'

export interface GlobalParam {
  id: string
  name: string
  value: string
  type: GlobalParamType
}

const STORAGE_KEY = 'yao-api-global-params'

function genId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// 全局参数管理：用户在「文档管理 → 全局参数设置」中维护，
// 持久化到 localStorage，所有 Try-It-Out 请求自动合并。
export const useGlobalParamsStore = defineStore('globalParams', () => {
  const params = ref<GlobalParam[]>([])

  function load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      params.value = raw ? (JSON.parse(raw) as GlobalParam[]) : []
    } catch {
      params.value = []
    }
  }

  function save(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params.value))
  }

  function add(p: Omit<GlobalParam, 'id'>): void {
    params.value.push({ ...p, id: genId() })
    save()
  }

  function update(id: string, patch: Partial<Omit<GlobalParam, 'id'>>): void {
    const idx = params.value.findIndex((x) => x.id === id)
    if (idx === -1) return
    params.value[idx] = { ...params.value[idx], ...patch }
    save()
  }

  function remove(id: string): void {
    params.value = params.value.filter((x) => x.id !== id)
    save()
  }

  // 首次加载（localStorage 为空）时，用 config.global_headers 作为默认全局参数
  function seedDefaults(defaults: { name: string; value: string }[]): void {
    if (params.value.length) return
    for (const d of defaults) {
      if (params.value.some((p) => p.name === d.name)) continue
      params.value.push({ id: genId(), name: d.name, value: d.value, type: 'header' })
    }
    save()
  }

  const headers = computed(() => params.value.filter((p) => p.type === 'header'))
  const queries = computed(() => params.value.filter((p) => p.type === 'query'))

  return {
    params,
    headers,
    queries,
    load,
    seedDefaults,
    add,
    update,
    remove
  }
})
