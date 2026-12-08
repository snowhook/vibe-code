/// 生成库：每次成功出图自动把「图片（转存服务器）+ 最终提示词 + 参数快照」存入云端
/// 存储统一改造·阶段二：REST 单行增量（vault 表）+ 旧 KV 整包镜像（观察期）。图片文件留在 /footprint-images，库只存路径。
import { kvLoadEx, kvSave, token } from './kv'
import { restTableList, restTableUpsert, restTablePatch, restTableDelete } from './aigenRest'
import type { ImageProviderId } from '@/types/gallery'

export const GEN_KEY = 'aigen_genvault_v1'
const CAP = 240

export type GenItem = {
  id: string
  ts: number
  image: string                 // 转存后的站内持久路径（/footprint-images/...），保留原图字节，下载=原图
  thumb?: string                // 服务端缩略图（/footprint-images/xxx.t800.webp），网格用
  prompt: string                // 最终发送的完整提示词（含反向段）
  provider: ImageProviderId | string
  model: string
  studio: 'image' | 'custom' | 'canvas'    // 来源生成台
  /** 细分来源：asset=人物资产台 / scene=场景道具台 / board=画板合成 / batch=批量 / custom=自由台 */
  kind?: 'asset' | 'scene' | 'board' | 'batch' | 'custom' | 'canvas'
  /** 场景道具名或角色名（库里做二次筛选的标签） */
  tag?: string
  values?: Record<string, string | string[]>  // 结构化要素快照（可回填）
  favorite?: 1 | null
  arch?: 1 | null
  focus?: { x: number; y: number } | null     // 网格构图焦点（objectPosition 百分比，默认 50/35）
  project?: string              // 所属项目名（下载文件名里取前两字拼音缩写；人物资产台/场景台会写）
}

let cache: GenItem[] | null = null

export async function loadVault(force = false): Promise<GenItem[]> {
  if (cache && !force) return cache
  try {
    const { items } = await restTableList('vault', 1000, 0)
    cache = (items as GenItem[]).sort((a, b) => b.ts - a.ts)
    return cache
  } catch { /* 回退 KV */ }
  const { netOk, value } = await kvLoadEx<{ items?: GenItem[] }>(GEN_KEY)
  if (!netOk) throw new Error('云端读取未连通')
  const v = typeof value === 'string' ? JSON.parse(value) : value
  const items: GenItem[] = Array.isArray(v?.items) ? v.items : []
  cache = items
  return items
}

/** 旧 KV 整包镜像（fire-and-forget，观察期保留旧键供回滚/对账） */
function mirrorVault() {
  kvSave(GEN_KEY, { items: cache || [] }).catch(() => {})
}
async function persistKv(): Promise<boolean> {
  return kvSave(GEN_KEY, { items: cache || [] })
}

/** 把生成结果转存到 /footprint-images，返回持久路径 + 服务端缩略图。
 *  优先保留「原图字节」不压缩不缩放（下载=原图）；仅当超过服务端单张 8MB 上限时才降级为 1400px JPEG，保证入库不失败。
 *  网格走服务端缩略图 thumb，故库存原图不会拖慢网格加载。 */
export async function persistToServer(image: string): Promise<{ url: string; thumb: string }> {
  if (image.startsWith('/footprint-images/') || image.startsWith('/om-library/')) return { url: image, thumb: '' }
  let src = image
  if (!/^data:image/.test(src)) {
    const r = await fetch(src)
    if (!r.ok) throw new Error('取图失败')
    const blob = await r.blob()
    src = await new Promise<string>((res, rej) => {
      const fr = new FileReader()
      fr.onload = () => res(String(fr.result))
      fr.onerror = () => rej(new Error('读图失败'))
      fr.readAsDataURL(blob)
    })
  }
  // 原图 dataURL 长度上限 ≈ 7.9MB 二进制（服务端 img_save 单张 8MB 兜底）；超出才压缩降级
  const KEEP_ORIGINAL_MAX = 10_500_000
  let data = src
  let name = `gen-${Date.now().toString(36)}`
  if (src.length > KEEP_ORIGINAL_MAX) {
    data = await downscaleJpeg(src, 1400, 0.86)
    name += '.jpg'
  }
  const r = await fetch('/api/footprint/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, data, token: token() }),
  })
  const j = await r.json().catch(() => null)
  if (!j?.ok || !j.url) throw new Error('转存失败')
  let url = String(j.url)
  if (/^https?:/.test(url)) url = new URL(url).pathname
  if (!url.startsWith('/')) url = `/footprint-images/${url}`
  let thumb = j.thumb ? String(j.thumb) : ''
  if (thumb && /^https?:/.test(thumb)) thumb = new URL(thumb).pathname
  if (thumb && !thumb.startsWith('/')) thumb = `/footprint-images/${thumb}`
  return { url, thumb }
}

/** 仅用于超尺寸原图的降级压缩：长边 maxSide 的 JPEG（白底兜底透明）。 */
function downscaleJpeg(src: string, maxSide: number, quality: number): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => {
      const sc = Math.min(1, maxSide / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * sc)
      c.height = Math.round(img.height * sc)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(img, 0, 0, c.width, c.height)
      res(c.toDataURL('image/jpeg', quality))
    }
    img.onerror = () => rej(new Error('解码失败'))
    img.src = src
  })
}

/** 自动入库：失败只返回 false（调用侧决定是否提示），不抛 */
export async function addGen(p: Omit<GenItem, 'id' | 'ts' | 'image'> & { image: string }): Promise<boolean> {
  try {
    const { url: image, thumb } = await persistToServer(p.image)
    const items = cache ? [...cache] : await loadVault(true)
    const item: GenItem = { ...p, image, ...(thumb ? { thumb } : {}), id: `gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, ts: Date.now() }
    try {
      await restTableUpsert('vault', item)
      cache = [item, ...items].slice(0, CAP)
      mirrorVault()
      return true
    } catch { /* 回退 KV 整包 */ }
    items.unshift(item)
    cache = items.slice(0, CAP)
    return await persistKv()
  } catch {
    return false
  }
}

export async function patchGen(id: string, patch: { favorite?: 1 | null; arch?: 1 | null; focus?: { x: number; y: number } | null }): Promise<boolean> {
  const items = (cache || await loadVault(true)).map((x) => (x.id === id ? { ...x, ...patch } : x))
  cache = items
  try {
    await restTablePatch('vault', id, patch)
    mirrorVault()
    return true
  } catch { /* 回退 KV */ }
  return persistKv()
}

export async function removeGen(id: string): Promise<boolean> {
  const items = (cache || await loadVault(true)).filter((x) => x.id !== id)
  cache = items
  try {
    await restTableDelete('vault', id)
    mirrorVault()
    return true
  } catch { /* 回退 KV */ }
  return persistKv()
}
