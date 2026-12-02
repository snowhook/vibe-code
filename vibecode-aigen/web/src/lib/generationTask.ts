/// 生成任务登记处：页面卸载不影响任务进行——promise 在闭包里继续跑，结果写回模块级 Map，
/// 回到页面时通过 useGenTask 订阅恢复「生成中/成功/失败」视图。仅存活于本页面会话（刷新=中断，属预期）。
import { useSyncExternalStore } from 'react'

export interface GenTask {
  status: 'running' | 'done' | 'error'
  startedAt: number
  label: string
  imageUrl?: string
  modelUsed?: string
  promptUsed?: string
  error?: string
}

const tasks = new Map<string, GenTask>()
const listeners = new Set<() => void>()

function emit() { for (const l of listeners) l() }

export function startTask(key: string, label: string) {
  tasks.set(key, { status: 'running', startedAt: Date.now(), label })
  emit()
}

export function finishTask(key: string, patch: Partial<GenTask>) {
  const prev = tasks.get(key) || { status: 'done', startedAt: Date.now(), label: '' }
  tasks.set(key, { ...prev, ...patch } as GenTask)
  emit()
}

export function clearTask(key: string) { tasks.delete(key); emit() }

export function useGenTask(key: string): GenTask | undefined {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => tasks.get(key),
  )
}
