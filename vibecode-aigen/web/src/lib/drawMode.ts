/// 出图方式：单张直出（默认）/ 三张抽卡（并行 3 张供挑选，3 张都入生成库）。
/// 偏好存 localStorage，三个生成台共享；抽卡用 3 次独立 generateCharacterImage 并行
/// （各协议 n 参数不一致，独立调用最通用，且每张可单独失败不影响其余）。
import { useSyncExternalStore } from 'react'
import type { ImageProviderId } from '@/types/gallery'

export type OutputMode = 'single' | 'draw3'
const MODE_KEY = 'aigen_output_mode_v1'

function read(): OutputMode {
  try { return localStorage.getItem(MODE_KEY) === 'draw3' ? 'draw3' : 'single' } catch { return 'single' }
}
let mode: OutputMode = read()
const listeners = new Set<() => void>()
function emit() { listeners.forEach((l) => l()) }
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === MODE_KEY) { mode = read(); emit() } })
}
export function getOutputMode(): OutputMode { return mode }
export function setOutputMode(m: OutputMode) {
  mode = m
  try { localStorage.setItem(MODE_KEY, m) } catch { /* 存储被禁用时仅本次会话生效 */ }
  emit()
}
function subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } }
export function useOutputMode(): OutputMode { return useSyncExternalStore(subscribe, getOutputMode, getOutputMode) }

export interface DrawResult { imageUrl: string; modelUsed: string; providerUsed: ImageProviderId }

/** 并行抽 3 张：每张独立调用 fn(i)，收集成功图与失败原因。onProgress(已完成数, 总数)。 */
export async function drawThree(
  fn: (i: number) => Promise<DrawResult>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ images: DrawResult[]; errors: string[] }> {
  const total = 3
  let done = 0
  const settle = () => { done += 1; onProgress?.(done, total) }
  const tasks = [0, 1, 2].map(async (i) => {
    try { const r = await fn(i); settle(); return r } catch (e) { settle(); throw e }
  })
  const results = await Promise.allSettled(tasks)
  const images: DrawResult[] = []
  const errors: string[] = []
  for (const r of results) {
    if (r.status === 'fulfilled') images.push(r.value)
    else errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason))
  }
  return { images, errors }
}