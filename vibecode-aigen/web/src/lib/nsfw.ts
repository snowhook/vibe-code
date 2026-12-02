import { NSFW_COSTUME_CATEGORIES, NSFW_POSE_SYSTEMS } from '@/api/gallery'
import type { ExpressionEntry, GalleryKind, MyEntry, UnifiedItem } from '@/types/gallery'

const ADULT_LS = 'aigen-adult-ok'

export function adultOk(): boolean {
  try { return localStorage.getItem(ADULT_LS) === '1' } catch { return false }
}
export function rememberAdultOk() {
  try { localStorage.setItem(ADULT_LS, '1') } catch { /* ignore */ }
}

/** 与上游 api/gallery.ts 同口径：姿势体系、服饰分类/敏感标记；「我的」条目按 fields 判定 */
export function isNsfwItem(kind: GalleryKind, it: UnifiedItem): boolean {
  if (it.来源 === '我的') {
    const e = it.raw as MyEntry | ExpressionEntry
    const f = e.fields || {}
    if (kind === 'pose') return NSFW_POSE_SYSTEMS.has(f.体系 || '')
    if (kind === 'costume') return NSFW_COSTUME_CATEGORIES.has(f.类型 || '')
    return false
  }
  const raw = it.raw as { 体系?: string; 敏感?: boolean; 分类?: string }
  if (kind === 'pose') return NSFW_POSE_SYSTEMS.has(raw.体系 || '')
  if (kind === 'costume') return Boolean(raw.敏感) || NSFW_COSTUME_CATEGORIES.has(raw.分类 || '')
  return false
}
