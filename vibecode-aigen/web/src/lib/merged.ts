/**
 * 统一合并层：原生三库(只读 JSON) + 旧「我的图库」KV(footprint_pose_custom_v1)
 * + 新表情库 KV(aigen_expression_v1) + 原生 overlay KV(aigen_overlay_native_v1)
 * → UnifiedItem[]，一套渲染/筛选/归档/搜索口径。
 * 打标 = 纯规则从现有字段汇总（零成本）；用户改过的标签整体快照存 overlay。
 */
import type {
  CostumeItem, ExpressionEntry, GalleryKind, MyEntry, NativeOverlay,
  NativeOverlayEntry, PortraitItem, PoseItem, UnifiedItem,
} from '@/types/gallery'
import { kvLoad, kvLoadEx, kvSave } from './kv'
import { DIM_ALIAS, normalizeTag } from './tagdims'
import {
  restEntries, restEntriesUpsert, restEntryDelete, restDocGet, restDocPut, type EntryRow,
} from './aigenRest'

export const CUSTOM_KEY = 'footprint_pose_custom_v1'
export const ARCH_KEY = 'footprint_pose_arch_v1'
export const OVERLAY_KEY = 'aigen_overlay_native_v1'
export const EXPR_KEY = 'aigen_expression_v1'

/* ---- 存储统一改造·阶段二：REST(SQLite) 主写 + 旧 KV 整包镜像（观察期保留供回滚/对账） ---- */
/** REST 是否本次加载成功（成功→增量主写；失败→回退旧 KV 整包写，行为同改造前） */
let restActive = false
/** 条目基线快照 key→JSON(raw)，用于增量 diff（只写改动行） */
let restBaseline: Map<string, string> | null = null
/** docs 版本号（CAS）：overlay/arch */
const docVers: Record<string, number> = { overlay: 0, arch: 0 }

function entrySig(e: unknown): string {
  try { return JSON.stringify(e) } catch { return '' }
}

/** 把当前 cache.custom + cache.expressions 与基线比对，仅 upsert 改动行 / delete 移除行。成功更新基线。 */
async function restSyncEntries(): Promise<boolean> {
  if (!cache) return false
  const rows: EntryRow[] = []
  const seen = new Set<string>()
  const collect = (kind: string, id: string, numKey: string | undefined, raw: any) => {
    if (!id) return
    const key = `${kind}:${id}`
    seen.add(key)
    const sig = entrySig(raw)
    if (!restBaseline || restBaseline.get(key) !== sig) {
      rows.push({ key, kind, id, num_key: numKey, raw, arch: raw?.arch ? 1 : 0 })
    }
  }
  for (const kind of ['portrait', 'costume', 'pose'] as const) {
    for (const [nk, e] of Object.entries(cache.custom[kind] || {})) {
      if (e && e.id) collect(kind, e.id, nk, e)
    }
  }
  for (const [id, e] of Object.entries(cache.expressions)) collect('expression', id, undefined, e)
  // 移除：基线里有、当前没有的 key
  const removed: string[] = []
  if (restBaseline) for (const key of restBaseline.keys()) if (!seen.has(key)) removed.push(key)
  try {
    if (rows.length) {
      const r = await restEntriesUpsert(rows)
      if (!r.ok && !r.conflict) return false
    }
    for (const key of removed) await restEntryDelete(key)
    // 更新基线
    const nb = new Map<string, string>()
    for (const kind of ['portrait', 'costume', 'pose'] as const) {
      for (const [, e] of Object.entries(cache.custom[kind] || {})) if (e && e.id) nb.set(`${kind}:${e.id}`, entrySig(e))
    }
    for (const [id, e] of Object.entries(cache.expressions)) nb.set(`expression:${id}`, entrySig(e))
    restBaseline = nb
    return true
  } catch {
    return false
  }
}

/** docs 整文档 CAS 写入；冲突则强制以本地最新覆盖（单用户场景本地即最新意图）。 */
async function restDocPutSafe(key: 'overlay' | 'arch', value: unknown): Promise<boolean> {
  try {
    let r = await restDocPut(key, value, docVers[key])
    if (r.conflict) r = await restDocPut(key, value) // 强制覆盖
    if (r.ok) { docVers[key] = r.ver; return true }
    return false
  } catch {
    return false
  }
}

/** KV 整包镜像（fire-and-forget，观察期保留旧键新鲜供回滚）。 */
function mirrorKv(key: string, value: unknown) {
  kvSave(key, value).catch(() => { /* 镜像失败不影响 REST 主写 */ })
}

export const KINDS: GalleryKind[] = ['portrait', 'costume', 'pose', 'expression']

/** 路径归一：'thumbs/x' → BASE 相对（线上在模块目录内）；'../footprint-images/x'、'/om-library/x' → 根绝对（线上在站点根） */
export function normPath(p?: string): string {
  if (!p) return ''
  if (/^(https?:|data:|blob:)/i.test(p)) return p
  if (p.startsWith('../')) return '/' + p.slice(3)
  if (p.startsWith('/')) return p
  return import.meta.env.BASE_URL + p
}

/* ---------------- 规则自动打标（零成本） ---------------- */

const NOISE = /^(无|其他|其它|unknown|n\/a)$/i

function pushTag(out: string[], v?: string) {
  const t = (v || '').trim()
  if (!t || t.length > 24) return
  const val = t.includes(':') ? t.slice(t.indexOf(':') + 1) : t
  if (NOISE.test(val)) return
  // 用户令：纯英文/数字值不成标（Japan/Female/USA/AI…一律不显示）
  if (!/[\u4e00-\u9fa5]/.test(val) && /^[A-Za-z0-9\s·.\-_/&()+]+$/.test(val)) return
  if (!out.includes(t)) out.push(t)
}

/** `维度:值` 入标（值为空丢弃；同义维度按 DIM_ALIAS 归并） */
function pushDim(out: string[], dim: string, v?: string) {
  const val = (v || '').trim()
  if (val) pushTag(out, `${DIM_ALIAS[dim] || dim}:${val}`)
}

export function autoTags(kind: GalleryKind, raw: unknown): string[] {
  const out: string[] = []
  if (!raw || typeof raw !== 'object') return out
  const isNative = !('fields' in (raw as object)) && !('orig' in (raw as object)) && !('thumb' in (raw as object)) && !('tags' in (raw as object))
  if (isNative) {
    if (kind === 'pose') {
      const x = raw as PoseItem
      pushDim(out, '体系', x.体系); pushDim(out, '姿势', x.分类); pushDim(out, '机位', x.角度)
    } else if (kind === 'costume') {
      const x = raw as CostumeItem
      pushDim(out, '一级分类', x.一级分类); pushDim(out, '类型', x.分类)
      for (const t of x.标签 || []) { const n = normalizeTag('costume', t); if (n) pushTag(out, n) }
    } else if (kind === 'portrait') {
      const x = raw as PortraitItem
      pushDim(out, '分区', x.分区); pushDim(out, '发长', x.发长); pushDim(out, '发型', x.发型名称)
      if (x.精选) pushTag(out, '属性:精选')
      if (x.热门) pushTag(out, '属性:热门')
    }
    return out
  }
  // 「我的」条目（旧插件 MyEntry / 表情库 ExpressionEntry）：fields 逐键 + tags + group
  const x = raw as MyEntry | ExpressionEntry
  for (const [fk, v] of Object.entries(x.fields || {})) {
    // 用户标签=空格分隔的 `维度:值` 串（历史数据可能平铺，normalize 补前缀）
    if (fk === '用户标签' && typeof v === 'string') { for (const t of v.split(/\s+/)) { const n = normalizeTag(kind, t); if (n) pushTag(out, n) } } else pushDim(out, fk, v)
  }
  if (typeof x.tags === 'string') {
    for (const t of x.tags.split(/\s+/)) { if (!NOISE.test(t)) { const n = normalizeTag(kind, t); if (n) pushTag(out, n) } }
  } else {
    for (const t of (x.tags as string[] | undefined) || []) { const n = normalizeTag(kind, t); if (n) pushTag(out, n) }
  }
  pushDim(out, '分组', x.group)
  const ax = x as unknown as { cat?: string }
  if (ax.cat) pushDim(out, '分类', ax.cat)
  return out
}

/** 同义维度归并（发型名称→发型 等），全标签出口统一过一遍（含 overlay/编辑快照） */
export function aliasDims(tags: string[]): string[] {
  let changed = false
  const out = tags.map((t) => {
    const i = t.indexOf(':')
    if (i <= 0) return t
    const a = DIM_ALIAS[t.slice(0, i)]
    if (!a) return t
    changed = true
    return `${a}:${t.slice(i + 1)}`
  })
  return changed ? [...new Set(out)] : out
}

/** 人物库读取层默认：缺年龄段归 青年（国家默认日本已按用户令 2026-11-17 撤除=只可手动选）；编辑保存后固化 */
export function withPortraitDefaults(tags: string[]): string[] {
  const out = tags.slice()
  if (!out.some((t) => t.startsWith('年龄段:'))) out.push('年龄段:青年')
  return out
}

/* ---------------- 归一条目 ---------------- */

function nativeName(kind: GalleryKind, raw: any): string {
  if (kind === 'pose') return [raw.姿势名称, raw.角度].filter(Boolean).join('・')
  if (kind === 'costume') return raw.服装名称
  return raw.标题 || raw.发型名称
}

function toUnifiedNative(kind: GalleryKind, raw: any, ov?: NativeOverlayEntry): UnifiedItem {
  return {
    key: `${kind}:${raw.id}`,
    kind,
    id: String(raw.id),
    来源: '原生',
    名称: ov?.名称 || nativeName(kind, raw),
    标签: aliasDims(kind === 'portrait' ? withPortraitDefaults(ov?.标签 ?? autoTags(kind, raw)) : (ov?.标签 ?? autoTags(kind, raw))),
    缩略图: normPath(raw.缩略图),
    原图: normPath(raw.原图 || raw.预览图),
    归档: Boolean(ov?.归档),
    描述: ov?.描述 || (raw.检索 || '').trim(),
    焦點: ov?.焦點,
    raw,
  }
}

export function toUnifiedEntry(kind: GalleryKind, e: MyEntry | ExpressionEntry, archMap?: Record<string, 1>): UnifiedItem {
  const k = kind === 'expression' ? (e as ExpressionEntry) : (e as MyEntry)
  const tk: GalleryKind = kind === 'expression' ? 'expression' : ((k.kind as GalleryKind) || kind)
  const tags = aliasDims(autoTags(tk, k))
  // 表情库 v2 条目（ExprCase 形状）没有 thumb/orig——封面取 steps[0]
  const cover = (k as unknown as { steps?: { img: string; fx?: number; fy?: number }[] }).steps?.[0]
  return {
    key: `${kind}:${k.id}`,
    kind,
    id: String(k.id),
    来源: '我的',
    名称: k.name,
    标签: kind === 'portrait' ? withPortraitDefaults(tags) : tags,
    缩略图: normPath(k.thumb || cover?.img || ''),
    原图: normPath(k.orig || k.thumb || cover?.img || ''),
    归档: (k as any).arch === 1 || Boolean(archMap?.[String(k.id)]),
    描述: ((k as ExpressionEntry).desc || (typeof k.tags === 'string' ? k.tags : '') || '').trim(),
    焦點: (k as MyEntry).焦點 || (cover ? { x: cover.fx ?? 50, y: cover.fy ?? 35 } : undefined),
    分组: (k as MyEntry).group,
    raw: k,
  }
}

/* ---------------- 装载与缓存 ---------------- */

export interface MergedData {
  items: Record<GalleryKind, UnifiedItem[]>
  byKey: Map<string, UnifiedItem>
  custom: Record<string, Record<string, MyEntry>>       // 原 KV 形状（写回时保持）
  arch: Record<string, Record<string, 1>>
  overlay: NativeOverlay
  expressions: Record<string, ExpressionEntry>
  kvFail: string[]  // 网络层失败（重试后仍未取到）的 KV 键；空=全部连通
}

let cache: MergedData | null = null
let loading: Promise<MergedData> | null = null

// 模块子路径部署（/aigen/）时数据随模块走；dev/根部署 BASE_URL='/'
const dataUrl = (p: string) => import.meta.env.BASE_URL + p.replace(/^\//, '')

const NATIVE_FETCH: Record<'pose' | 'costume' | 'portrait', () => Promise<any[]>> = {
  pose: async () => (await (await fetch(dataUrl('/data/pose-zh.json'))).json()) as PoseItem[],
  portrait: async () => (await (await fetch(dataUrl('/data/portrait-zh.json'))).json()) as PortraitItem[],
  costume: async () => {
    const urls = ['/data/costume-zh.json', '/data/costume-anime-zh.json', '/data/costume-gia-anime-zh.json', '/data/costume-shisei-zh.json']
    const lists = await Promise.all(urls.map(async (u) => (await (await fetch(dataUrl(u))).json()) as CostumeItem[]))
    return lists.flat()
  },
}

const EMPTY_OVERLAY: NativeOverlay = { pose: {}, costume: {}, portrait: {}, expression: {} }

export async function loadMerged(force = false): Promise<MergedData> {
  if (cache && !force) return { ...cache } // 每次给新壳对象：invalidateQueries 重取后引用变化，页面才会重渲染
  if (loading && !force) return loading
  loading = (async () => {
    const native = await Promise.all([NATIVE_FETCH.portrait(), NATIVE_FETCH.costume(), NATIVE_FETCH.pose()])
    let custom: Record<string, Record<string, MyEntry>>
    let arch: Record<string, Record<string, 1>>
    let overlay: NativeOverlay
    let expressions: Record<string, ExpressionEntry>
    let kvFail: string[]
    // 阶段二：REST(SQLite) 优先；网络失败回退旧 KV（行为同改造前）
    try {
      const [rows, archDoc, overlayDoc] = await Promise.all([
        restEntries(), restDocGet('arch'), restDocGet('overlay'),
      ])
      custom = { portrait: {}, costume: {}, pose: {} }
      expressions = {}
      for (const r of rows) {
        const raw = r.raw as any
        // 网格提速：用服务端缩略图列覆盖 raw.thumb（原图 orig 保持全分辨率供预览）
        if (r.thumb && raw && typeof raw === 'object') raw.thumb = r.thumb
        if (r.kind === 'expression') expressions[r.id] = raw as ExpressionEntry
        else if (custom[r.kind]) custom[r.kind][r.num_key || r.id] = raw as MyEntry
      }
      arch = { pose: {}, costume: {}, portrait: {}, ...((archDoc?.value as Record<string, Record<string, 1>>) || {}) }
      overlay = { ...EMPTY_OVERLAY, ...((overlayDoc?.value as Partial<NativeOverlay>) || {}) } as NativeOverlay
      docVers.arch = archDoc?.ver ?? 0
      docVers.overlay = overlayDoc?.ver ?? 0
      kvFail = []
      restActive = true
      // 基线快照（增量 diff 用）
      restBaseline = new Map()
      for (const kind of ['portrait', 'costume', 'pose'] as const) {
        for (const [, e] of Object.entries(custom[kind])) if (e && e.id) restBaseline.set(`${kind}:${e.id}`, entrySig(e))
      }
      for (const [id, e] of Object.entries(expressions)) restBaseline.set(`expression:${id}`, entrySig(e))
    } catch {
      const [cEx, aEx, oEx, eEx] = await Promise.all([
        kvLoadEx<Record<string, Record<string, MyEntry>>>(CUSTOM_KEY),
        kvLoadEx<Record<string, Record<string, 1>>>(ARCH_KEY),
        kvLoadEx<Partial<NativeOverlay>>(OVERLAY_KEY),
        kvLoadEx<{ items?: Record<string, ExpressionEntry> }>(EXPR_KEY),
      ])
      kvFail = [[CUSTOM_KEY, cEx], [ARCH_KEY, aEx], [OVERLAY_KEY, oEx], [EXPR_KEY, eEx]]
        .filter(([, r]) => !(r as { netOk: boolean }).netOk).map(([k]) => k as string)
      custom = (cEx.value || {}) as Record<string, Record<string, MyEntry>>
      arch = { pose: {}, costume: {}, portrait: {}, ...(aEx.value || {}) }
      overlay = { ...EMPTY_OVERLAY, ...(oEx.value || {}), } as NativeOverlay
      expressions = eEx.value?.items || {}
      restActive = false
      restBaseline = null
    }

    const items = {
      portrait: native[0].map((r) => toUnifiedNative('portrait', r, overlay.portrait[r.id])),
      costume: native[1].map((r) => toUnifiedNative('costume', r, overlay.costume[r.id])),
      pose: native[2].map((r) => toUnifiedNative('pose', r, overlay.pose[r.id])),
      expression: Object.values(expressions).map((e) => toUnifiedEntry('expression', e)),
    }
    // 旧「我的图库」三类型并入对应库
    for (const kind of ['portrait', 'costume', 'pose'] as const) {
      for (const [nk, e] of Object.entries(custom[kind] || {})) {
        if (!e || !e.id) continue
        ;(e as MyEntry & { _numKey?: string })._numKey = nk
        items[kind].push(toUnifiedEntry(kind, e, arch[kind]))
      }
    }
    const byKey = new Map<string, UnifiedItem>()
    for (const k of KINDS) for (const it of items[k]) byKey.set(it.key, it)
    cache = { items, byKey, custom, arch, overlay, expressions, kvFail }
    return cache
  })()
  return loading
}

export function invalidateMerged() {
  cache = null
  loading = null
}

/* ---------------- 写回（overlay / custom / expr / arch） ---------------- */

async function saveOverlay(): Promise<boolean> {
  if (!cache) return false
  if (restActive) {
    if (await restDocPutSafe('overlay', cache.overlay)) { mirrorKv(OVERLAY_KEY, cache.overlay); return true }
  }
  return kvSave(OVERLAY_KEY, cache.overlay)
}
async function saveCustom(): Promise<boolean> {
  if (!cache) return false
  if (restActive) {
    if (await restSyncEntries()) {
      // KV 镜像（保留 schema 字段，供回滚）
      ;(async () => {
        const v = { ...cache!.custom, schema: (await kvLoad<Record<string, any>>(CUSTOM_KEY))?.schema || undefined }
        await kvSave(CUSTOM_KEY, v)
      })().catch(() => {})
      return true
    }
  }
  const v = { ...cache.custom, schema: (await kvLoad<Record<string, any>>(CUSTOM_KEY))?.schema || undefined }
  return kvSave(CUSTOM_KEY, v)
}
async function saveArch(): Promise<boolean> {
  if (!cache) return false
  if (restActive) {
    if (await restDocPutSafe('arch', cache.arch)) { mirrorKv(ARCH_KEY, cache.arch); return true }
  }
  return kvSave(ARCH_KEY, cache.arch)
}
async function saveExpr(): Promise<boolean> {
  if (!cache) return false
  if (restActive) {
    if (await restSyncEntries()) { mirrorKv(EXPR_KEY, { items: cache.expressions }); return true }
  }
  return kvSave(EXPR_KEY, { items: cache.expressions })
}

function patchCache(it: UnifiedItem, mut: (u: UnifiedItem) => void) {
  if (!cache) return
  mut(it)
  const arr = cache.items[it.kind]
  const i = arr.findIndex((x) => x.key === it.key)
  // 产出**新数组**挂回 items：useMemo 依赖数组引用，原地改会让画面停在旧数据
  if (i >= 0) {
    const next = arr.slice()
    next[i] = { ...it }
    cache.items = { ...cache.items, [it.kind]: next }
  }
  cache.byKey.set(it.key, { ...it })
}

/** 归档/还原：双轨（旧我的条目走 arch map + entry.arch；原生走 overlay） */
export async function setArchived(it: UnifiedItem, flag: boolean): Promise<void> {
  const archived = it.归档
  if (archived === flag) return
  if (it.来源 === '原生') {
    const bag = (cache!.overlay[it.kind] ||= {})
    if (flag) bag[it.id] = { ...(bag[it.id] || {}), 归档: 1 }
    else {
      const e = bag[it.id]
      if (e) { delete e.归档; if (!Object.keys(e).length) delete bag[it.id] }
    }
    patchCache(it, (u) => { u.归档 = flag })
    await saveOverlay()
  } else if (it.kind === 'expression') {
    const e = cache!.expressions[it.id]
    if (e) { if (flag) e.arch = 1; else delete e.arch }
    patchCache(it, (u) => { u.归档 = flag })
    await saveExpr()
  } else {
    const k = it.kind as 'portrait' | 'costume' | 'pose'
    const bag = cache!.custom[k] || {}
    const numKey = Object.keys(bag).find((nk) => bag[nk]?.id === it.id)
    if (numKey != null) { if (flag) bag[numKey].arch = 1; else delete bag[numKey].arch }
    ;(cache!.arch[k] ||= {})
    if (flag) cache!.arch[k][it.id] = 1
    else delete cache!.arch[k][it.id]
    patchCache(it, (u) => { u.归档 = flag })
    await Promise.all([saveCustom(), saveArch()])
  }
}

/** 标签数组=唯一事实源：写 用户标签 + 同步 fields/group（同义维度归并后落地，旧幽灵键清掉） */
function syncMyEntryTags(e: MyEntry, tags: string[]) {
  const finalTags = aliasDims(tags)
  e.fields = { ...(e.fields || {}), 用户标签: finalTags.join(' ') }
  const dimVal = new Map<string, string | null>()
  for (const t of finalTags) {
    const i = t.indexOf(':')
    if (i <= 0) continue
    const d = t.slice(0, i)
    if (!dimVal.has(d)) dimVal.set(d, t.slice(i + 1))
  }
  for (const fk of Object.keys(e.fields)) {
    if (fk === '用户标签') continue
    if (dimVal.has(fk)) {
      const v = dimVal.get(fk)
      if (v) e.fields[fk] = v
      else delete e.fields[fk]
    } else delete e.fields[fk] // 该维度标签被删光=真删
  }
  // 分组=顶层属性，不在 fields 循环里：标签里没有 分组:* 就必须清掉，否则 removeTag 后 autoTags 从 e.group 复活（1117o 修的正是这个）
  const gv = dimVal.get('分组')
  if (typeof gv === 'string' && gv) e.group = gv
  else delete e.group
}

export async function setItemFields(
  it: UnifiedItem,
  patch: { 标签?: string[]; 名称?: string; 描述?: string; img?: string; 焦點?: { x: number; y: number } },
): Promise<void> {
  if (it.来源 === '原生') {
    const bag = (cache!.overlay[it.kind] ||= {})
    const e = (bag[it.id] ||= {})
    if (patch.标签) e.标签 = patch.标签
    if (patch.名称 != null) e.名称 = patch.名称
    if (patch.描述 != null) e.描述 = patch.描述
    if (patch.焦點) e.焦點 = patch.焦點
    patchCache(it, (u) => {
      if (patch.标签) u.标签 = patch.标签
      if (patch.名称 != null) u.名称 = patch.名称
      if (patch.描述 != null) u.描述 = patch.描述
      if (patch.焦點) u.焦點 = patch.焦點
    })
    await saveOverlay()
  } else if (it.kind === 'expression') {
    const e = cache!.expressions[it.id]
    if (!e) return
    if (patch.标签) e.tags = patch.标签
    if (patch.名称 != null) e.name = patch.名称
    if (patch.描述 != null) e.desc = patch.描述
    patchCache(it, (u) => {
      if (patch.标签) u.标签 = patch.标签
      if (patch.名称 != null) u.名称 = patch.名称
      if (patch.描述 != null) u.描述 = patch.描述
    })
    await saveExpr()
  } else {
    const k = it.kind as 'portrait' | 'costume' | 'pose'
    const bag = cache!.custom[k] || {}
    const numKey = Object.keys(bag).find((nk) => bag[nk]?.id === it.id)
    const e = numKey != null ? bag[numKey] : undefined
    if (!e) return
    if (patch.名称 != null) e.name = patch.名称
    if (patch.描述 != null) e.tags = patch.描述
    if (patch.标签) syncMyEntryTags(e, patch.标签)
    if (patch.img) { e.thumb = patch.img; e.orig = patch.img }
    if (patch.焦點) (e as MyEntry & { 焦點?: { x: number; y: number } }).焦點 = patch.焦點
    patchCache(it, (u) => {
      if (patch.标签) u.标签 = patch.标签
      if (patch.名称 != null) u.名称 = patch.名称
      if (patch.描述 != null) u.描述 = patch.描述
      if (patch.img) { u.缩略图 = patch.img; u.原图 = patch.img }
      if (patch.焦點) u.焦點 = patch.焦點
    })
    await saveCustom()
  }
}

/** 批量导入表情条目（新结构；后续其他库导入走同样通道） */
export async function importExpressions(entries: ExpressionEntry[]): Promise<number> {
  if (!cache) await loadMerged()
  let n = 0
  for (const e of entries) {
    if (!e?.id || !e.thumb) continue
    cache!.expressions[e.id] = { kind: 'expression', ts: Date.now(), ...e }
    n++
  }
  const items = Object.values(cache!.expressions).map((e) => toUnifiedEntry('expression', e))
  cache!.items.expression = items
  for (const it of items) cache!.byKey.set(it.key, it)
  await saveExpr()
  return n
}

/** 批量标签变换：fn 收到当前标签数组，返回新数组=应用，返回 null=跳过。
 *  原生→写 overlay.标签 快照；我的→fields.用户标签；表情→tags。
 *  ⚠️ 会覆盖原生自动汇总标签：重命名一个自动标 = 该库所有含此标的条目固化快照。 */
export async function transformTags(kind: GalleryKind, fn: (tags: string[]) => string[] | null): Promise<number> {
  if (!cache) await loadMerged()
  if (!cache) return 0
  let n = 0
  let touchedNative = false; let touchedCustom = false; let touchedExpr = false
  for (const it of [...cache.items[kind]]) {
    const next = fn([...it.标签])
    if (!next) continue
    const dedup = [...new Set(next.filter(Boolean))]
    if (dedup.length === it.标签.length && dedup.every((t, i) => t === it.标签[i])) continue
    if (it.来源 === '原生') {
      const bag = (cache.overlay[kind] ||= {})
      bag[it.id] = { ...(bag[it.id] || {}), 标签: dedup }
      touchedNative = true
    } else if (kind === 'expression') {
      const e = cache.expressions[it.id]
      if (!e) continue
      e.tags = dedup
      touchedExpr = true
    } else {
      const bag = cache.custom[kind] || {}
      const nk = (it.raw as MyEntry & { _numKey?: string })._numKey ?? Object.keys(bag).find((k) => bag[k]?.id === it.id)
      if (nk == null) continue
      syncMyEntryTags(bag[nk], dedup)
      touchedCustom = true
    }
    patchCache(it, (u) => { u.标签 = dedup })
    n++
  }
  if (touchedNative) await saveOverlay()
  if (touchedCustom) await saveCustom()
  if (touchedExpr) await saveExpr()
  return n
}

export function renameTag(kind: GalleryKind, from: string, to: string): Promise<number> {
  const t = to.trim()
  if (!t || t === from) return Promise.resolve(0)
  return transformTags(kind, (tags) => (tags.includes(from) ? tags.map((x) => (x === from ? t : x)) : null))
}

export function removeTagFromAll(kind: GalleryKind, tag: string): Promise<number> {
  return transformTags(kind, (tags) => (tags.includes(tag) ? tags.filter((x) => x !== tag) : null))
}

/** 整分类改名/并入（to 空=整个分类从所有条目删除）；to 为已有分类即自动合并 */
export function renameDim(kind: GalleryKind, from: string, to?: string): Promise<number> {
  const p = `${from}:`
  return transformTags(kind, (tags) => {
    if (!tags.some((t) => t.startsWith(p))) return null
    const out: string[] = []
    for (const t of tags) {
      if (!t.startsWith(p)) { if (!out.includes(t)) out.push(t); continue }
      if (to) {
        const n = normalizeTag(kind, `${to}:${t.slice(p.length)}`)
        if (n && !out.includes(n)) out.push(n)
      }
    }
    return out
  })
}

/** 当前各标签使用条目数（含归档，供标签管理页） */
export function tagUsage(kind: GalleryKind): Map<string, number> {
  const m = new Map<string, number>()
  if (!cache) return m
  for (const it of cache.items[kind]) for (const t of it.标签) m.set(t, (m.get(t) || 0) + 1)
  return m
}

/** 真删（不可恢复）：仅「我的」条目与表情库；原生请用归档 */
export async function deleteEntry(it: UnifiedItem): Promise<boolean> {
  if (it.来源 === '原生') throw new Error('原生条目不可删除，请使用归档')
  if (!cache) await loadMerged()
  if (!cache) return false
  if (it.kind === 'expression') {
    if (!(it.id in cache.expressions)) return false
    delete cache.expressions[it.id]
    const items = Object.values(cache.expressions).map((e) => toUnifiedEntry('expression', e))
    cache.items.expression = items
    for (const x of items) cache.byKey.set(x.key, x)
    cache.byKey.delete(it.key)
    await saveExpr()
    return true
  }
  const k = it.kind as 'portrait' | 'costume' | 'pose'
  const bag = cache.custom[k] || {}
  const nk = (it.raw as MyEntry & { _numKey?: string })._numKey ?? Object.keys(bag).find((key) => bag[key]?.id === it.id)
  if (nk == null || !bag[nk]) return false
  delete bag[nk]
  if (cache.arch[k]) delete cache.arch[k][it.id]
  cache.items[k] = cache.items[k].filter((x) => x.key !== it.key)
  cache.byKey.delete(it.key)
  await saveCustom()
  await saveArch().catch(() => {})
  return true
}

/* ---------------- 文字相似检索（名称+标签+描述，字符二元组余弦） ---------------- */

/** 新增「我的」条目（文字条目，图可空后补）：外层数组 push + KV 落盘 */
export async function addMyEntry(kind: GalleryKind, name: string, img: string, desc?: string, tags?: string[], 焦點?: { x: number; y: number }): Promise<UnifiedItem> {
  if (!cache) throw new Error('数据未加载')
  const bag = cache.custom[kind] as unknown as MyEntry[] | Record<string, MyEntry>
  const entry: MyEntry = {
    id: 'my-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name, kind, fields: { 用户标签: (tags || []).join(' ') }, tags: '',
    thumb: img, orig: img, ts: Date.now(), ...(焦點 ? { 焦點 } : {}),
  }
  if (desc) entry.group = desc
  if (Array.isArray(bag)) bag.push(entry)
  else (bag as Record<string, MyEntry>)[String(Object.keys(bag || {}).length)] = entry
  const u = toUnifiedEntry(kind, entry, cache.arch[kind])
  cache.items[kind] = [...cache.items[kind], u]
  cache.byKey.set(u.key, u)
  if (!(await saveCustom())) throw new Error('写入失败：请检查网络后重试')
  return u
}

function tokenize(s: string): string[] {
  const t = (s || '').toLowerCase().replace(/\s+/g, '')
  const out: string[] = []
  let run = ''
  for (const ch of t) {
    if (/[一-鿿・、。，,]/.test(ch)) {
      if (run) { out.push(run); run = '' }
      out.push(ch)
    } else if (/[a-z0-9]/.test(ch)) run += ch
    /* 其他符号丢弃 */
  }
  if (run) out.push(run)
  // 中文单字 → 加二元组提升区分度
  const bigrams: string[] = []
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i].length === 1 && out[i + 1].length === 1) bigrams.push(out[i] + out[i + 1])
  }
  return [...out, ...bigrams]
}

function tf(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of tokens) m.set(t, (m.get(t) || 0) + 1)
  return m
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0
  for (const [k, v] of a) { const w = b.get(k); if (w) dot += v * w }
  let na = 0, nb = 0
  for (const v of a.values()) na += v * v
  for (const v of b.values()) nb += v * v
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9)
}

/** 文本检索入口：q 为空时按原顺序返回；否则按相似度打分排序 */
export function searchByText(q: string, items: UnifiedItem[], topN = 200): UnifiedItem[] {
  const query = (q || '').trim()
  if (!query) return items.slice(0, topN)
  const isIdLike = /^[a-z0-9_\-:・]+$/i.test(query) && !/^[一-鿿]/.test(query)
  const qv = tf(tokenize(query))
  const scored = items.map((it) => {
    const doc = `${it.名称} ${(it.标签 || []).join(' ')} ${it.描述 || ''}`
    let s = cosine(qv, tf(tokenize(doc)))
    if (it.id.toLowerCase().includes(query.toLowerCase()) && isIdLike) s += 0.5
    if (it.名称.includes(query)) s += 0.3
    return { it, s }
  })
  return scored.filter((x) => x.s > 0.05).sort((a, b) => b.s - a.s).slice(0, topN).map((x) => x.it)
}
