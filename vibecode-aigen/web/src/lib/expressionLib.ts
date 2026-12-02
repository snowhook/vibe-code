// 表情库数据层（设计方案 m04268）：案例=图片+描述+中英文提示词+来源版权，一一对应；KV 持久化（aigen_expression_v1），
// 兼容旧批量导入条目（ExpressionEntry 形状自动转换）。图片文件走 /api/footprint/upload（同上传通道）。
import { kvLoad, kvSave } from './kv'

export const EXPR_KEY = 'aigen_expression_v1'

export interface ExprStep { img: string; label?: string; fx?: number; fy?: number }
export interface ExprCase {
  id: string
  name: string
  cat: string
  desc: string
  promptZh: string
  promptEn: string
  srcSite: string
  srcUrl: string
  author: string
  copyright: string
  notes: string
  steps: ExprStep[]
  ts: number
}
export interface ExprStore { items: Record<string, ExprCase>; cats: string[] }

export const CATS_DEFAULT = ['基础表情', '复杂情绪', '动态表演']
export const COPYRIGHTS = [
  '可个人参考使用',
  '可商业使用（需遵守许可条件）',
  '需署名',
  '禁止公开分发',
  '仅限研究使用',
  '授权情况待确认',
  '自拍或已获授权',
]
/** 受限版权状态（仅用于版权筛选；水印 UI 已按用户要求撤除，说明见「免责与使用说明」） */
export const LIMITED_SET = new Set(['禁止公开分发', '仅限研究使用', '授权情况待确认', '需署名'])
export const WATERMARK_TEXT = '版权受限｜仅供内部参考｜禁止未经授权分发'

export function newExprId(): string { return `expr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }
export function isLimited(c: ExprCase): boolean { return LIMITED_SET.has(c.copyright) }
export function coverOf(c: ExprCase): string { return c.steps[0]?.img || '' }

/** 旧批量导入条目（MyEntry/ExpressionEntry 形状）→ ExprCase */
function legacyToCase(o: Record<string, unknown>, fallbackId: string): ExprCase {
  const fields = (o.fields || {}) as Record<string, string>
  const tags = Array.isArray(o.tags) ? (o.tags as string[]).join(' ') : typeof o.tags === 'string' ? o.tags : ''
  const img = String(o.orig || o.thumb || '')
  return {
    id: String(o.id || fallbackId),
    name: String(o.name || fallbackId),
    cat: fields.分类 || String(o.group || ''),
    desc: String(o.desc || fields.描述 || ''),
    promptZh: tags.trim(),
    promptEn: String(o.promptEn || ''),
    srcSite: String(o.srcSite || (String(o.id || '').startsWith('om_') ? '批量导入' : '')),
    srcUrl: '', author: '', notes: '',
    copyright: '授权情况待确认',
    steps: img ? [{ img }] : [],
    ts: Number(o.ts || 0),
  }
}

let cache: ExprStore | null = null

export async function loadExprs(force = false): Promise<ExprStore> {
  if (cache && !force) return cache
  const raw = await kvLoad<Record<string, unknown>>(EXPR_KEY)
  if (!raw) { cache = { items: {}, cats: [...CATS_DEFAULT] }; return cache }
  const src = (raw.items ?? raw) as Record<string, Record<string, unknown>>
  const items: Record<string, ExprCase> = {}
  for (const [k, v] of Object.entries(src || {})) {
    if (!v || typeof v !== 'object') continue
    const c = Array.isArray((v as { steps?: unknown }).steps) ? (v as unknown as ExprCase) : legacyToCase(v, k)
    if (!CATS_DEFAULT.includes(c.cat) && c.cat) { /* 自定义分类保留 */ }
    items[c.id || k] = c
  }
  // 同名兜底合并：一种表情只留一条，多图归入 steps（防历史数据/旧缓存出现重复条目）
  const byName: Record<string, ExprCase> = {}
  for (const c of Object.values(items)) {
    const ex = byName[c.name]
    if (!ex) { byName[c.name] = { ...c, steps: [...(c.steps || [])] }; continue }
    ex.steps = [...ex.steps, ...(c.steps || [])]
    if (!ex.srcSite && c.srcSite) ex.srcSite = c.srcSite
    if (!ex.desc && c.desc) ex.desc = c.desc
    if (!ex.promptZh && c.promptZh) ex.promptZh = c.promptZh
    if (!ex.promptEn && c.promptEn) ex.promptEn = c.promptEn
  }
  const mergedItems: Record<string, ExprCase> = {}
  for (const c of Object.values(byName)) mergedItems[c.id] = c
  const cats = Array.isArray(raw.cats) && (raw.cats as string[]).length ? (raw.cats as string[]) : [...CATS_DEFAULT]
  cache = { items: mergedItems, cats }
  return cache
}

async function persist(s: ExprStore): Promise<boolean> {
  const ok = await kvSave(EXPR_KEY, s)
  if (ok) cache = s
  return ok
}

export async function saveExprCase(c: ExprCase): Promise<boolean> {
  const s = await loadExprs(true)
  s.items[c.id] = c
  if (c.cat && !s.cats.includes(c.cat)) s.cats.push(c.cat)
  return persist(s)
}

export async function deleteExprCase(id: string): Promise<boolean> {
  const s = await loadExprs(true)
  if (!(id in s.items)) return false
  delete s.items[id]
  return persist(s)
}

export async function addCat(name: string): Promise<boolean> {
  const s = await loadExprs(true)
  const t = name.trim()
  if (!t || s.cats.includes(t)) return false
  s.cats.push(t)
  return persist(s)
}

export async function removeCat(name: string): Promise<boolean> {
  if (CATS_DEFAULT.includes(name)) return false
  const s = await loadExprs(true)
  s.cats = s.cats.filter((c) => c !== name)
  return persist(s)
}

/** 组合多个案例为参考提示词（发送/复制到生成台用） */
export function combinePrompts(cases: ExprCase[], lang: 'zh' | 'en'): string {
  return cases.map((c, i) => {
    const p = lang === 'zh' ? c.promptZh : c.promptEn
    return `【表情${i + 1}·${c.name}】${c.desc ? `\n视觉特征：${c.desc}` : ''}\n${p || ''}`.trim()
  }).join('\n\n')
}
