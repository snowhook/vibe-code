import type { GalleryKind } from '@/types/gallery'
import { kvLoadEx, kvSave } from './kv'
import { restDocGet, restDocPut } from './aigenRest'
import { DIMS, normalizeTag } from './tagdims'

export const POOL_KEY = 'aigen_tagpool_v2'
const POOL_V1 = 'aigen_tagpool_v1'

export type Pool = Record<GalleryKind, Record<string, string[]>>

/** 出厂默认池：按维度组织（`维度:值` 全名）；空出厂值维度不落池（避免污染 KV），由标签页并入在用值展示 */
function defaultPool(): Pool {
  const out = {} as Pool
  for (const k of Object.keys(DIMS) as GalleryKind[]) {
    out[k] = {}
    for (const { dim, values } of DIMS[k]) {
      if (values.length) out[k][dim] = values.map((v) => `${dim}:${v}`)
    }
  }
  return out
}

let cache: Pool | null = null
let poolVer = 0

/** 写池：REST docs CAS 主写 + 旧 KV 镜像（观察期）；REST 失败回退 KV */
async function savePool(pool: Pool): Promise<boolean> {
  try {
    let r = await restDocPut('tagpool', pool, poolVer)
    if (!r.ok && r.conflict) r = await restDocPut('tagpool', pool)
    if (r.ok) { poolVer = r.ver ?? poolVer; kvSave(POOL_KEY, pool).catch(() => {}); return true }
  } catch { /* 回退 KV */ }
  return kvSave(POOL_KEY, pool)
}

function mergeStored(stored: unknown): Pool {
  const base = defaultPool()
  if (!stored || typeof stored !== 'object') return base
  const s = stored as Record<string, unknown>
  // v2：dim→全名数组；直接覆盖该 dim
  for (const k of Object.keys(base) as GalleryKind[]) {
    const v = s[k]
    if (Array.isArray(v)) {
      // v1 平铺数组 → normalize 补维度归入
      const g: Record<string, string[]> = {}
      for (const t of v as string[]) {
        const n = normalizeTag(k, String(t))
        if (!n) continue
        const dim = n.slice(0, n.indexOf(':'))
        ;(g[dim] ||= []).push(n)
      }
      base[k] = { ...base[k], ...g }
    } else if (v && typeof v === 'object') {
      for (const [dim, arr] of Object.entries(v as Record<string, unknown>)) {
        if (Array.isArray(arr)) base[k][dim] = (arr as string[]).map((t) => normalizeTag(k, String(t))).filter(Boolean)
      }
    }
  }
  return base
}

export async function loadPool(force = false): Promise<Pool> {
  if (cache && !force) return cache
  try {
    const r = await restDocGet('tagpool')
    if (r && r.value != null) { poolVer = r.ver || 0; cache = mergeStored(r.value); return cache }
    // REST 文档尚未灌入（导入前窗口）→ 落到 KV 读，避免误显空池
  } catch { /* 回退 KV */ }
  const r = await kvLoadEx(POOL_KEY)
  if (!r.netOk) throw new Error('标签库读取失败（网络）') // 不再静默回退出厂值：读不到就报错，UI 显式提示
  let stored = r.value
  if (!stored) stored = (await kvLoadEx(POOL_V1)).value // 一次性迁移 v1 平铺池（v1 读失败可容忍）
  cache = mergeStored(stored)
  return cache
}

export type PoolAddResult = 'ok' | 'dup' | 'invalid' | 'fail'

export async function addPoolTag(kind: GalleryKind, tag: string, dimHint?: string): Promise<PoolAddResult> {
  const pool = await loadPool()
  const raw = tag.trim()
  if (!raw) return 'invalid'
  let t = normalizeTag(kind, raw)
  if (!t && dimHint && !raw.includes(':') && !raw.includes('：')) t = `${dimHint}:${raw}`
  if (!t) return 'invalid' // 纯英文值按用户令不入库 / 超长噪声
  const dim = t.slice(0, t.indexOf(':'))
  const list = (pool[kind][dim] ||= [])
  if (list.includes(t)) return 'dup'
  list.push(t)
  const ok = await savePool(pool)
  if (!ok) { list.splice(list.indexOf(t), 1); return 'fail' }
  return 'ok'
}

export async function removePoolTag(kind: GalleryKind, tag: string): Promise<boolean> {
  const pool = await loadPool()
  const dim = tag.includes(':') ? tag.slice(0, tag.indexOf(':')) : undefined
  let hit = false
  for (const [d, list] of Object.entries(pool[kind])) {
    if (dim && d !== dim) continue
    const i = list.indexOf(tag)
    if (i >= 0) { list.splice(i, 1); hit = true; break }
    // 兼容历史：池里存的是平铺值
    const j = list.indexOf(tag.includes(':') ? tag.slice(tag.indexOf(':') + 1) : tag)
    if (j >= 0) { list.splice(j, 1); hit = true; break }
  }
  if (!hit) return false
  const ok = await savePool(pool)
  if (!ok) await loadPool(true)
  return ok
}
