/// 全局「上次成功出图」记忆：任意生成台（三要素/结构化/全自由）成功后写入，
/// 各生成台进页面时默认沿用同一套厂商+模型，免得换个台又要重选。
import type { ImageProviderId } from '@/types/gallery'

const KEY = 'aigen_last_good_model_v1'

export interface LastGoodModel {
  pid?: ImageProviderId
  model?: string
  ts?: number
}

export function readLastGoodModel(): LastGoodModel {
  try {
    const v = JSON.parse(String(window.localStorage.getItem(KEY) || '{}'))
    return v && typeof v === 'object' ? (v as LastGoodModel) : {}
  } catch {
    return {}
  }
}

/** 只在生成成功时调用；model 为空不写。comfyui 等不可在自由台复用的厂商由调用方自行过滤。 */
export function rememberLastGoodModel(pid: ImageProviderId, model: string): void {
  if (!model) return
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ pid, model, ts: Date.now() }))
  } catch {
    /* 存储空间满则不存 */
  }
}