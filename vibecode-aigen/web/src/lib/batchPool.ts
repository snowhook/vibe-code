/// 批量生成共用：小并发池跑器 + 结果类型。
/// 并发默认 2–3，避免一次打满额度/触发限流；每张完成即回调进度。
import type { ImageProviderId } from '@/types/gallery'

export const BATCH_CONCURRENCY = 3

export interface BatchResult {
  id: string
  /** 主标题：对比台=模型 ID；连续台=提示词摘要 */
  label: string
  /** 副标题：对比台=厂商名；连续台=模型 ID */
  sublabel?: string
  prompt: string
  provider: ImageProviderId | string
  model: string
  status: 'pending' | 'running' | 'done' | 'error'
  imageUrl?: string
  error?: string
  /** 已手动存入生成库 */
  saved?: boolean
}

export type Settled<T> = { ok: true; value: T } | { ok: false; error: string }

/**
 * 小并发池：最多 concurrency 个 worker 同时跑，按输入顺序回填结果。
 * onSettled(done,total) 每完成一张（无论成败）回调一次。
 */
export async function poolRun<T, R>(
  items: T[],
  worker: (item: T, index: number) => Promise<R>,
  concurrency = BATCH_CONCURRENCY,
  onSettled?: (done: number, total: number) => void,
): Promise<Settled<R>[]> {
  const results: Settled<R>[] = new Array(items.length)
  let next = 0
  let done = 0
  const lanes = Math.max(1, Math.min(concurrency, items.length))
  async function lane(): Promise<void> {
    for (;;) {
      const i = next++
      if (i >= items.length) return
      try {
        results[i] = { ok: true, value: await worker(items[i], i) }
      } catch (e) {
        results[i] = { ok: false, error: String((e as Error)?.message || e) }
      }
      done++
      onSettled?.(done, items.length)
    }
  }
  await Promise.all(Array.from({ length: lanes }, () => lane()))
  return results
}

let seq = 0
export function batchId(prefix = 'b'): string {
  seq += 1
  return `${prefix}-${Date.now().toString(36)}-${seq}`
}