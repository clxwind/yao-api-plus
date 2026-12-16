import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { readLocal, writeLocal } from './instanceStorage'

export type GlobalParamType = 'header' | 'query'

export interface GlobalParam {
  id: string
  name: string
  value: string
  type: GlobalParamType
}

// 按文档实例命名空间存储（store/instanceStorage.ts），同源下不同实例的全局参数互不干扰
const STORAGE_KEY = 'global-params'

function genId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// 全局参数管理：用户在「文档管理 → 全局参数设置」中维护，
// 按文档实例持久化到 localStorage，所有 Try-It-Out 请求自动合并（仅用于当前实例的业务请求）。
export const useGlobalParamsStore = defineStore('globalParams', () => {
  const params = ref<GlobalParam[]>([])

  function load(): void {
    try {
      const raw = readLocal(STORAGE_KEY)
      params.value = raw ? (JSON.parse(raw) as GlobalParam[]) : []
    } catch {
      params.value = []
    }
  }

  function save(): void {
    writeLocal(STORAGE_KEY, JSON.stringify(params.value))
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
