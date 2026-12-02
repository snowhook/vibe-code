/// 资产台的生成状态放在模块级（不随路由卸载销毁）：
/// 切到别的菜单再回来，正在跑的批次继续写结果，进度也不会丢；只有点「停止」或刷新页面才中断。
import { useSyncExternalStore } from 'react'

import type { BatchResult } from './batchPool'

export type AssetRunEntry = {
  results: BatchResult[]
  running: boolean
  stopping: boolean
  progress: { done: number; total: number } | null
}

const EMPTY: AssetRunEntry = { results: [], running: false, stopping: false, progress: null }

const store = new Map<string, AssetRunEntry>()
const ctrls = new Map<string, AbortController>()
const listeners = new Set<() => void>()
const snaps = new Map<string, { v: number; e: AssetRunEntry }>()
let version = 0

export const assetRunKey = (charId: string | undefined, category: string) => `${charId || 'none'}:${category}`

export function getAssetRun(key: string): AssetRunEntry {
  return store.get(key) || EMPTY
}

export function setAssetRun(key: string, next: AssetRunEntry) {
  store.set(key, next)
  version += 1
  for (const fn of listeners) fn()
}

export function patchAssetRun(key: string, fn: (p: AssetRunEntry) => AssetRunEntry) {
  setAssetRun(key, fn(getAssetRun(key)))
}

export function subscribeAssetRun(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function setAssetCtrl(key: string, ctrl: AbortController) { ctrls.set(key, ctrl) }
export function getAssetCtrl(key: string) { return ctrls.get(key) }
export function clearAssetCtrl(key: string) { ctrls.delete(key) }
/** 这个模块是不是真的有一批还在跑（刷新页面后 ctrl 就没了，可据此把残留的「生成中」标成中断） */
export function isAssetRunLive(key: string) { return ctrls.has(key) }

function snapshot(key: string): AssetRunEntry {
  const cached = snaps.get(key)
  if (cached && cached.v === version) return cached.e
  const e = getAssetRun(key)
  snaps.set(key, { v: version, e })
  return e
}

export function useAssetRun(key: string): AssetRunEntry {
  return useSyncExternalStore(subscribeAssetRun, () => snapshot(key), () => snapshot(key))
}
