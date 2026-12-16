// 文档实例标识与浏览器存储命名空间（Path-02A）。
//
// 同一源（origin）下可以挂载多个文档实例（不同 mount_path，或反向代理下的不同部署路径），
// 而浏览器的 localStorage / sessionStorage 以源为单位共享。若各实例使用相同的固定键名，
// 一个实例的登录凭证、全局参数会被另一个实例读取（凭证误用）或覆盖（数据串扰）。
//
// 实例标识 = 文档页面目录 URL（协议 + 主机 + 完整部署路径，统一末尾斜杠，忽略 query / hash），
// 复用 Path-01 的 resolveDocsBase：按浏览器实际访问的文档地址自动识别，无需任何配置参数。
// 所有实例级持久化数据统一经本模块读写，键格式为：
//
//     yao-api-plus:{实例标识}:{数据键}
//     例：yao-api-plus:http://127.0.0.1:8000/api-reference/:auth
//
// - 前缀 `yao-api-plus:` 与原版 yao-api 的键（`yao-api-auth` 等）互不冲突，也不会读写其数据；
// - 旧版本（无实例归属）的固定键不读取、不迁移、不主动删除；
// - 这里只做命名空间隔离，不是同源页面之间的安全沙箱：同一源下的任何页面仍可访问整个存储。
import { resolveDocsBase } from '@/api/docsBase'

export const STORAGE_NAMESPACE = 'yao-api-plus'

/** 当前页面 URL（非浏览器环境回退为占位地址，保证函数可纯计算） */
function currentPageUrl(): string {
  return typeof location !== 'undefined' ? location.href : 'http://localhost/'
}

/**
 * 文档实例标识：文档页面目录的绝对 URL（含完整部署路径，以 / 结尾，不含 query / hash）。
 * 同一实例带不同 query / hash、或省略末尾斜杠访问时，标识一致。
 */
export function instanceId(pageUrl: string = currentPageUrl()): string {
  const base = new URL(resolveDocsBase(pageUrl))
  return `${base.origin}${base.pathname}`
}

/** 当前实例的存储键前缀（含末尾冒号），可用于只遍历 / 只清理当前实例的数据 */
export function instanceStoragePrefix(pageUrl: string = currentPageUrl()): string {
  return `${STORAGE_NAMESPACE}:${instanceId(pageUrl)}:`
}

/** 实例级存储键：`yao-api-plus:{实例标识}:{key}` */
export function instanceStorageKey(key: string, pageUrl: string = currentPageUrl()): string {
  return `${instanceStoragePrefix(pageUrl)}${key}`
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function readFrom(storage: StorageLike | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    // 隐私模式 / 禁用存储等场景下读取失败视为无数据
    return null
  }
}

function writeTo(storage: StorageLike | undefined, key: string, value: string | null): void {
  try {
    if (value === null) storage?.removeItem(key)
    else storage?.setItem(key, value)
  } catch {
    // 配额不足 / 存储被禁用时静默，不中断文档功能
  }
}

function local(): StorageLike | undefined {
  return typeof localStorage !== 'undefined' ? localStorage : undefined
}

function session(): StorageLike | undefined {
  return typeof sessionStorage !== 'undefined' ? sessionStorage : undefined
}

// ---- 当前实例的 localStorage（跨会话） ----
export function readLocal(key: string): string | null {
  return readFrom(local(), instanceStorageKey(key))
}
export function writeLocal(key: string, value: string | null): void {
  writeTo(local(), instanceStorageKey(key), value)
}

// ---- 当前实例的 sessionStorage（标签页会话） ----
export function readSession(key: string): string | null {
  return readFrom(session(), instanceStorageKey(key))
}
export function writeSession(key: string, value: string | null): void {
  writeTo(session(), instanceStorageKey(key), value)
}
