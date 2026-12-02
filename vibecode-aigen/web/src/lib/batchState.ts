/// 批量生成状态的持久化 + 跨页面存活的运行时存储。
///
/// 为什么要「模块级 store」而不是组件 useState：
///   批量生成（对比/连续）是长任务。用户切到别的菜单时组件被卸载，
///   useState 会跟着销毁、setState 静默失效 → 生成还在跑，但结果没了。
///   把状态放进模块级 store，卸载后异步回调写入仍然有效，回到页面直接从 store 读；
///   再叠加 localStorage，整页刷新后输入与已完成的结果也还在。
///   只有点「清空工作区」才清。
import { useSyncExternalStore } from 'react'
import type { ImageProviderId } from '@/types/gallery'
import { batchId, type BatchResult } from './batchPool'

const LS_KEY = 'aigen_batch_state_v1'

export type BatchSelect = { pid: ImageProviderId; model: string }
export type BatchRow = { id: string; prompt: string; refs: string[] }
export type CompareSlice = { prompt: string; refs: string[]; selected: BatchSelect[]; results: BatchResult[]; size: string }
export type MultiSlice = { pid: ImageProviderId | ''; model: string; rows: BatchRow[]; bulk: string; results: BatchResult[]; size: string }
export type RunState = { running: boolean; progress: { done: number; total: number } | null }

type Store<T extends object> = {
  get(): T
  set(patch: Partial<T> | ((prev: T) => T)): void
  subscribe(cb: () => void): () => void
  getRun(): RunState
  setRun(patch: Partial<RunState>): void
  reset(): void
}

function readAll(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Record<string, unknown>
  } catch {
    return {}
  }
}

/** 读取某个片段的持久化快照，与 fallback 合并（缺字段补默认）。 */
export function loadBatchSlice<T extends object>(key: string, fallback: T): T {
  const v = readAll()[key]
  return v && typeof v === 'object' ? { ...fallback, ...(v as Partial<T>) } : { ...fallback }
}

/** 写回某个片段快照。 */
export function saveBatchSlice(key: string, val: unknown): void {
  const all = readAll()
  all[key] = val
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(all))
  } catch {
    /* 存储满/禁用时静默降级为仅本次会话内存态 */
  }
}

/** 刷新后「生成中」的卡片已无对应任务，标成可重试的失败态，避免一直转圈。 */
function staleToError(results: BatchResult[]): BatchResult[] {
  return (results || []).map((r) =>
    r.status === 'running' || r.status === 'pending'
      ? { ...r, status: 'error' as const, error: '上次生成未完成（页面刷新中断），可重新生成' }
      : r,
  )
}

function createStore<T extends object>(key: string, fallback: T): Store<T> {
  const initial = loadBatchSlice(key, fallback)
  let state: T = initial
  let run: RunState = { running: false, progress: null }
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const l of Array.from(listeners)) l()
  }
  return {
    get: () => state,
    set: (patch) => {
      state = typeof patch === 'function' ? (patch as (prev: T) => T)(state) : { ...state, ...patch }
      saveBatchSlice(key, state)
      emit()
    },
    subscribe: (cb) => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    getRun: () => run,
    setRun: (patch) => {
      run = { ...run, ...patch }
      emit()
    },
    reset: () => {
      state = { ...fallback }
      run = { running: false, progress: null }
      saveBatchSlice(key, state)
      emit()
    },
  }
}

const COMPARE_DEFAULT: CompareSlice = { prompt: '', refs: [], selected: [], results: [], size: '' }
const MULTI_DEFAULT: MultiSlice = { pid: '', model: '', rows: [], bulk: '', results: [], size: '' }

export const compareStore = createStore<CompareSlice>('compare', COMPARE_DEFAULT)
export const multiStore = createStore<MultiSlice>('multi', MULTI_DEFAULT)

// 模块加载即「本次会话」开始：把上次页面刷新时残留的生成中卡片收尾。
compareStore.set((prev) => ({ ...prev, results: staleToError(prev.results) }))
multiStore.set((prev) => ({ ...prev, results: staleToError(prev.results), rows: prev.rows.length ? prev.rows : [{ id: batchId('row'), prompt: '', refs: [] }] }))

export function useSlice<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

export function useRunState<T extends object>(store: Store<T>): RunState {
  return useSyncExternalStore(store.subscribe, store.getRun, store.getRun)
}

/** 一键清空两个子模块（图片/提示词/勾选），回到空默认。 */
export function clearBatchState(): void {
  compareStore.reset()
  multiStore.reset()
  multiStore.set((prev) => ({ ...prev, rows: [{ id: batchId('row'), prompt: '', refs: [] }] }))
  try {
    const all = readAll()
    delete all.compare
    delete all.multi
    localStorage.setItem(LS_KEY, JSON.stringify(all))
  } catch {
    /* ignore */
  }
}
