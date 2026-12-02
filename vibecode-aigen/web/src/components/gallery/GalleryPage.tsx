import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronDownIcon, EyeIcon, LoaderCircleIcon, PencilIcon, PlusIcon, SearchIcon, StarIcon,
  Trash2Icon, XIcon,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from '@/lib/notifications'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState } from '@/components/common/EmptyState'
import { PageHeader } from '@/components/common/PageHeader'
import { ZoomViewport } from '@/components/common/ZoomViewport'
import { FocusPicker } from '@/components/common/FocusPicker'
import { cn } from '@/lib/utils'
import { normalizeTag, SUB_OF, DIMS } from '@/lib/tagdims'
import { useStudio } from '@/store/studioStore'
import type { CostumeItem, ExpressionEntry, GalleryKind, MyEntry, PortraitItem, PoseItem, UnifiedItem } from '@/types/gallery'
import { invalidateMerged, loadMerged, searchByText, setArchived, setItemFields, deleteEntry, addMyEntry, CUSTOM_KEY } from '@/lib/merged'
import { uploadSample } from '@/lib/promptcats'
import { kvLoadEx } from '@/lib/kv'
import { isNsfwItem } from '@/lib/nsfw'
import { addPoolTag, loadPool } from '@/lib/tagpool'
import { splitTag } from '@/lib/tagdims'

const PAGE = 60

type SourceFilter = 'all' | 'active' | 'native' | 'mine' | 'archived'

/** 我的条目 → 原生形状（供合成台配方槽直接可用） */
export function asNativeItem(it: UnifiedItem): PoseItem | CostumeItem | PortraitItem {
  if (it.来源 === '原生') return it.raw as PoseItem | CostumeItem | PortraitItem
  const e = it.raw as MyEntry | ExpressionEntry
  const base = {
    id: String(e.id), source: 'upload' as const,
    缩略图: it.缩略图, 原图: it.原图, 检索: it.描述 || '',
  }
  const fields = e.fields || {}
  if (e.kind === 'pose') {
    return { ...base, 体系: '我的', 姿势编号: '', 分类: fields.姿态 || fields.姿势 || '', 姿势名称: e.name, 角度: fields.机位 || '' }
  }
  if (e.kind === 'costume') {
    return { ...base, 分类: fields.类型 || '', 服装名称: e.name, 标签: it.标签.map((t) => splitTag(t).val), 关键词: '', 预览图: it.原图 }
  }
  return {
    ...base, 分区: fields.分区 || e.group || '', 发长: fields.发长 || '', 发型名称: e.name,
    标题: e.name, 宽: e.w || 0, 高: e.h || 0, 字节数: e.bytes || 0, 精选: false, 热门: false,
  }
}

/** dim 双色 chip：维度淡色、值主色 */
export function TagChip({ tag, onRemove }: { tag: string; onRemove?: () => void }) {
  const { dim, val } = splitTag(tag)
  return (
    <Badge variant="secondary" className="max-w-full gap-1 pr-1 font-normal">
      <span className="min-w-0 truncate">
        <span className="text-muted-foreground">{dim}:</span>{val}
      </span>
      {onRemove && (
        <button type="button" onClick={onRemove}><XIcon className="size-3" /></button>
      )}
    </Badge>
  )
}

/** 两级选择：先列维度，点开维度才展开值（换行不横滚）；sub 声明的二级维度嵌在父维度展开区下方 */
function DimPicker({ groups, selected, onToggle, sub }: {
  groups: Map<string, { tag: string; n: number }[]>
  selected: Set<string>
  onToggle: (tag: string) => void
  sub?: Record<string, string>
}) {
  const [openDim, setOpenDim] = useState<string>('')
  const dims = [...groups.keys()]
  useEffect(() => { if (dims.length && !groups.has(openDim)) setOpenDim(dims[0]) }, [groups.size])
  const renderVals = (list: { tag: string; n: number }[]) => (
    <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-2">
      {list.map(({ tag, n }) => (
        <button
          key={tag}
          type="button"
          onClick={() => onToggle(tag)}
          className={cn(
            'rounded-[2px] px-2 py-0.5 text-xs',
            selected.has(tag) ? 'bg-primary/15 text-primary ring-1 ring-primary/40' : 'bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
          )}
        >
          {selected.has(tag) ? '✓ ' : '+ '}{splitTag(tag).val}
          {n > 0 && <span className="ml-1 text-[10px] opacity-60">{n}</span>}
        </button>
      ))}
    </div>
  )
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <div className="flex flex-wrap gap-1.5">
        {dims.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setOpenDim(d)}
            className={cn(
              'rounded-[2px] px-2.5 py-0.5 text-xs',
              openDim === d ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            {d}<span className="ml-1 text-[10px] opacity-70">{groups.get(d)!.length}</span>
          </button>
        ))}
      </div>
      {openDim && groups.get(openDim) && (
        <div className="border-t border-border/50">
          {renderVals(groups.get(openDim)!)}
          {sub?.[openDim] && groups.get(sub[openDim]) && (
            <>
              <div className="mt-1 text-[10px] font-medium text-muted-foreground">└ {sub[openDim]}（{openDim} 下的二级分类）</div>
              {renderVals(groups.get(sub[openDim])!)}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function EditDialog({ item, hotGroups, onClose }: {
  item: UnifiedItem | null
  hotGroups: Map<string, { tag: string; n: number }[]>
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [desc, setDesc] = useState('')
  const [newTag, setNewTag] = useState('')
  const [newDim, setNewDim] = useState('自定义')
  const [dims, setDims] = useState<string[]>([])
  const [poolGroups, setPoolGroups] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [saveFail, setSaveFail] = useState('')
  const [savedOk, setSavedOk] = useState(false)
  const [img, setImg] = useState('')
  const [focus, setFocus] = useState<{ x: number; y: number } | null>(null)
  const [focusDirty, setFocusDirty] = useState(false)

  useEffect(() => {
    if (!item) return
    setName(item.名称)
    setTags([...item.标签])
    setDesc(item.描述 || '')
    setNewTag('')
    setConfirmDel(false)
    setSaveFail('')
    setSavedOk(false)
    setImg('')
    setFocus(item.焦點 ?? null)
    setFocusDirty(false)
    loadPool(true).then((p) => {
      const g = p[item.kind] || {}
      setPoolGroups(g)
      setDims([...new Set([...Object.keys(g), ...[...hotGroups.keys()], '自定义'])])
      setNewDim(Object.keys(g)[0] || [...hotGroups.keys()][0] || '自定义')
    }).catch(() => setDims(['自定义']))
  }, [item?.key, hotGroups])

  // 预置池 ∪ 在用热标签，按维度分组（hooks 必须在条件 return 之前，否则切换 item 时钩子数变化直接炸路由）
  const pickGroups = useMemo(() => {
    const m = new Map<string, { tag: string; n: number }[]>()
    const seen = new Set<string>()
    for (const [d, list] of hotGroups) {
      for (const { tag, n } of list) { seen.add(tag); if (!m.has(d)) m.set(d, []); m.get(d)!.push({ tag, n }) }
    }
    for (const [d, arr] of Object.entries(poolGroups)) {
      if (!m.has(d)) m.set(d, [])
      for (const tag of arr) if (!seen.has(tag)) { seen.add(tag); m.get(d)!.push({ tag, n: 0 }) }
    }
    // 二级分类：子维度在场时保证父维度胶囊存在（点开=空值区+嵌套子值）
    const kk = item?.kind
    if (!kk) return m
    const sub = SUB_OF[kk]
    for (const [parent, child] of Object.entries(sub)) {
      if (m.has(child) && !m.has(parent)) m.set(parent, [])
    }
    // 按出厂维度顺序重排（未收录维度按原顺序垫后）
    const order = DIMS[kk].map((x) => x.dim)
    const sorted = new Map([...m.entries()].sort((a, b) => {
      const ia = order.indexOf(a[0]); const ib = order.indexOf(b[0])
      return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib)
    }))
    return sorted
  }, [hotGroups, poolGroups, item?.kind])

  if (!item) return null

  const toggleTag = (t: string) => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])

  const addTag = async () => {
    const raw = newTag.trim()
    if (!raw) return
    const t = raw.includes(':') || raw.includes('：') ? normalizeTag(item.kind, raw) : `${newDim}:${raw}`
    if (!t) return
    if (!tags.includes(t)) setTags([...tags, t])
    setNewTag('')
    // 单一事实源：任何新增标签同时进预置池（库），各处展示即时一致
    try {
      await addPoolTag(item.kind, t)
      qc.invalidateQueries({ queryKey: ['tagpool'] })
    } catch { /* 池写失败不阻塞编辑 */ }
  }

  const save = async () => {
    setBusy(true)
    setSaveFail('')
    try {
      await setItemFields(item, { 名称: name.trim() || item.名称, 标签: tags, 描述: desc, ...(img ? { img } : {}), ...(focusDirty && focus ? { 焦點: focus } : {}) })
      await qc.invalidateQueries({ queryKey: ['merged'] })
      toast.success('已保存标签/名称')
      setSavedOk(true)
      window.setTimeout(() => { setSavedOk(false); onClose() }, 700)
    } catch (e) {
      const msg = e instanceof Error ? e.message : '保存失败'
      setSaveFail('保存失败：' + msg + '（若提示口令/401，请刷新页面重试）')
      toast.error('保存失败：' + msg)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!confirmDel) { setConfirmDel(true); return }
    setBusy(true)
    try {
      const ok = await deleteEntry(item)
      await qc.invalidateQueries({ queryKey: ['merged'] })
      if (ok) { toast.success('已删除'); onClose() } else toast.error('未找到条目（可能已被删除）')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[88dvh] max-w-xl flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>编辑「{item.名称}」</DialogTitle>
        </DialogHeader>
        {savedOk && <div className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">✓ 已保存成功，正在关闭…</div>}
        {saveFail && <div className="shrink-0 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{saveFail}</div>}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          <div className="flex gap-2">
            {(img || item.缩略图 || item.原图)
              ? <img src={img || item.缩略图} alt="" className="size-16 shrink-0 rounded-lg object-cover" loading="lazy" decoding="async" />
              : <div className="grid size-16 shrink-0 place-items-center rounded-lg bg-muted text-[10px] text-muted-foreground">待补图</div>}
            <div className="flex flex-1 flex-col gap-1.5">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="名称" />
              {item.来源 === '我的' && (
                <Input type="file" accept="image/*" className="h-8 text-xs"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    setBusy(true)
                    try { setImg(await uploadSample(f)); toast.success('图已就绪，点保存生效') }
                    catch (err) { setSaveFail('图片上传失败：' + String((err as Error).message || err)) }
                    setBusy(false)
                  }} />
              )}
            </div>
          </div>
          {(img || item.缩略图 || item.原图) && (
            <div className="flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-2">
              <FocusPicker src={img || item.缩略图 || item.原图} value={focus ?? { x: 50, y: 35 }}
                onChange={(v) => { setFocus(v); setFocusDirty(true) }} />
              <div className="text-xs leading-5 text-muted-foreground">
                展示区域框选：图与卡片比例不一致时，在左侧预览里按住拖动画框，选住要重点展示的位置（人物脸部等）。
                <div>当前：横 {focus?.x ?? 50}% · 纵 {focus?.y ?? 35}%
                  {(focusDirty || focus) && (
                    <button type="button" className="ml-2 underline hover:text-foreground"
                      onClick={() => { setFocus(null); setFocusDirty(true) }}>恢复默认</button>
                  )}
                </div>
              </div>
            </div>
          )}
          <div>
            <div className="mb-1 text-xs text-muted-foreground">分类标签（维度:值；改动后将覆盖系统自动汇总的标签）</div>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => <TagChip key={t} tag={t} onRemove={() => setTags(tags.filter((x) => x !== t))} />)}
              {tags.length === 0 && <span className="text-xs text-muted-foreground">暂无标签，从下方分类里点选，或自己加</span>}
            </div>
            <div className="mt-2">
              <div className="mb-1 text-xs text-muted-foreground">按分类点选（先选分类，再点值；已选打 ✓）</div>
              <DimPicker groups={pickGroups} selected={new Set(tags)} onToggle={toggleTag} sub={SUB_OF[item.kind]} />
            </div>
            <div className="mt-2 flex gap-2">
              <select
                value={newDim}
                onChange={(e) => setNewDim(e.target.value)}
                className="h-9 w-24 shrink-0 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                {dims.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <Input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="值，如：男 / 站姿（支持 维度:值 写法）"
                className="h-9"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTag.trim()) { e.preventDefault(); void addTag() }
                }}
              />
              <Button variant="outline" className="shrink-0" title="同时自动加入预置标签库" onClick={() => void addTag()}>添加</Button>
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">描述 / 检索文本（参与相似搜索）</div>
            <Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-2">
            {item.来源 === '我的' ? (
              confirmDel ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-destructive">删除后不可恢复，确定？</span>
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
                    {busy ? <LoaderCircleIcon className="size-4 animate-spin" /> : <Trash2Icon className="size-4" />}
                    确认删除
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDel(false)}>取消</Button>
                </div>
              ) : (
                <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDel(true)}>
                  <Trash2Icon className="size-4" /> 删除此图
                </Button>
              )
            ) : <span />}
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose}>取消</Button>
              <Button onClick={save} disabled={busy}>
                {busy && <LoaderCircleIcon className="size-4 animate-spin" />}
                保存
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** 详情文本：我的条目=fields 逐项+长描述原文；原生=检索描述 */
declare const __AIGEN_BUILD__: string

function detailOf(it: UnifiedItem): string {
  if (it.来源 === '我的') {
    const e = it.raw as MyEntry | ExpressionEntry
    const rows = Object.entries(e.fields || {})
      .filter(([, v]) => v && String(v).trim() && String(v) !== e.name)
      .map(([k, v]) => `${k}：${v}`)
    const blob = typeof e.tags === 'string' ? e.tags.trim() : ''
    return [...rows, blob && !rows.some((r) => r.includes(blob.slice(0, 12))) ? blob : '', it.描述].filter(Boolean).join('\n')
  }
  return (it.描述 || '').trim()
}

function ViewerDialog({ items, index, onClose, onIndex }: {
  items: UnifiedItem[]; index: number; onClose: () => void; onIndex: (i: number) => void
}) {
  const item = items[index]
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') onIndex((index + 1) % items.length)
      if (e.key === 'ArrowLeft') onIndex((index - 1 + items.length) % items.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, items.length])
  if (!item) return null
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {item.名称}
          </DialogTitle>
        </DialogHeader>
        <ZoomViewport imageUrl={item.原图 || item.缩略图} alt={item.名称} className="h-[72dvh] rounded-[2px]" />
        <div className="flex flex-wrap gap-1.5">
          {item.标签.map((t) => <TagChip key={t} tag={t} />)}
        </div>
        {detailOf(item) && (
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
            {detailOf(item)}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function GalleryPage({ kind, title, description, toolbarExtra, onPick }: {
  kind: GalleryKind
  title: string
  description?: string
  toolbarExtra?: ReactNode
  onPick?: (item: UnifiedItem) => void
}) {
  const { data: merged, isLoading } = useQuery({
    queryKey: ['merged'],
    queryFn: () => loadMerged(),
  })
  const qc = useQueryClient()
  const studio = useStudio()
  const [source, setSource] = useState<SourceFilter>('active')
  /** 多重约束：维度 → 已选完整标签（维度间 AND，同维度 OR） */
  const [sel, setSel] = useState<Record<string, string[]>>({})
  const [openFacet, setOpenFacet] = useState('')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [editItem, setEditItem] = useState<UnifiedItem | null>(null)
  const [viewIndex, setViewIndex] = useState<number | null>(null)
  const [delArmed, setDelArmed] = useState('')
  const [diagMsg, setDiagMsg] = useState('')
  const [showAdult, setShowAdult] = useState(false) // 用户令：每次打开默认安全模式，18+ 不显示
  const [adultAsk, setAdultAsk] = useState(false)
  const [expanded, setExpanded] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  /** 乐观翻转：key→新归档态。点击瞬间即改画面，不等数据回传；落库失败回退 */
  const [flip, setFlip] = useState<Record<string, boolean>>({})
  const [quickOpen, setQuickOpen] = useState<Record<string, boolean>>({})

  const all = merged?.items[kind] ?? []
  /** 常用标签档：预置池现读现用（写入即失败会红字上报，绝不误显出厂值） */
  const poolQ = useQuery({ queryKey: ['tagpool'], queryFn: () => loadPool(true), retry: 1 })
  const poolAll = useMemo(() => {
    const base = all.filter((x) => showAdult || !isNsfwItem(kind, x))
    if (!Object.keys(flip).length) return base
    return base.map((x) => (flip[x.key] !== undefined ? { ...x, 归档: flip[x.key] } : x))
  }, [all, showAdult, kind, flip])
  const nsfwHidden = all.length - poolAll.length
  const nsfwTotal = useMemo(() => all.filter((x) => isNsfwItem(kind, x)).length, [all, kind])
  const stats = useMemo(() => {
    const live = poolAll.filter((x) => !x.归档)
    return {
      total: poolAll.length,
      native: live.filter((x) => x.来源 === '原生').length,
      mine: live.filter((x) => x.来源 === '我的').length,
      archived: poolAll.length - live.length,
    }
  }, [poolAll])

  /** 维度→值 分组（按使用数排序，含旧平铺→未分类） */
  const facetGroups = useMemo(() => {
    const counts = new Map<string, number>()
    for (const it of poolAll) if (!it.归档) for (const t of it.标签) counts.set(t, (counts.get(t) || 0) + 1)
    const g = new Map<string, { tag: string; val: string; n: number }[]>()
    for (const [t, n] of counts) {
      const { dim, val } = splitTag(t)
      if (!g.has(dim)) g.set(dim, [])
      g.get(dim)!.push({ tag: t, val, n })
    }
    for (const list of g.values()) list.sort((a, b) => b.n - a.n)
    return [...g.entries()].sort((a, b) =>
      (b[1].reduce((s, x) => s + x.n, 0) - a[1].reduce((s, x) => s + x.n, 0)) || a[0].localeCompare(b[0], 'zh'))
  }, [poolAll])

  const hotGroups = useMemo(() => {
    const m = new Map<string, { tag: string; n: number }[]>()
    for (const [d, list] of facetGroups) m.set(d, list.slice(0, 60))
    return m
  }, [facetGroups])

  /** 标签约束之外的基础集（来源页签+搜索词已生效） */
  const baseList = useMemo(() => {
    let list = poolAll
    if (source === 'archived') list = list.filter((x) => x.归档)
    else if (source === 'active') list = list.filter((x) => !x.归档)
    else if (source !== 'all') list = list.filter((x) => !x.归档)
    if (source === 'native') list = list.filter((x) => x.来源 === '原生')
    if (source === 'mine') list = list.filter((x) => x.来源 === '我的')
    const q = query.trim()
    if (q) {
      if (source === 'archived') list = searchByText(q, list, 500)
      else {
        const ql = q.toLowerCase()
        const m = (x: UnifiedItem) =>
          x.名称.toLowerCase().includes(ql) ||
          x.标签.some((t) => t.toLowerCase().includes(ql)) ||
          (x.描述 || '').toLowerCase().includes(ql)
        list = list.filter(m)
        if (list.length === 0) list = poolAll.filter((x) => x.归档 && m(x))
      }
    }
    // 入库时间新→旧（用户令 2026-11-17）：原生条目无 ts 记 0，稳定排序保持原目录序沉底；归档相关度搜索不重排
    if (!(source === 'archived' && q)) {
      const tsOf = (x: UnifiedItem) => Number((x.raw as { ts?: number }).ts) || 0
      list = [...list].sort((a, b) => tsOf(b) - tsOf(a))
    }
    return list
  }, [poolAll, source, query])

  /** `维度:其它`=该维度无任何标签的兜底桶 */
  const matchDim = (x: UnifiedItem, d: string, t: string) =>
    t === `${d}:其它` ? !x.标签.some((y) => y.startsWith(d + ':')) : x.标签.includes(t)
  const applySel = (list: UnifiedItem[], exceptDim?: string) =>
    list.filter((x) =>
      Object.entries(sel).every(([d, tags]) => d === exceptDim || tags.some((t) => matchDim(x, d, t))),
    )

  /** 逐级收窄的候选值：每个维度的值列表 = 满足其它所有维度约束后、该维度真实存在的值 */
  const facetLive = useMemo(() => {
    const m = new Map<string, { tag: string; val: string; n: number }[]>()
    for (const [d] of facetGroups) {
      const scoped = applySel(baseList, d)
      const counts = new Map<string, { val: string; n: number }>()
      for (const it of scoped)
        for (const t of it.标签) {
          const sp = splitTag(t)
          if (sp.dim !== d) continue
          const c = counts.get(t)
          if (c) c.n += 1
          else counts.set(t, { val: sp.val, n: 1 })
        }
      const miss = scoped.filter((x) => !x.标签.some((t) => t.startsWith(d + ':'))).length
      if (miss > 0) counts.set(`${d}:其它`, { val: '其它', n: miss })
      const arr = [...counts.entries()].map(([tag, v]) => ({ tag, val: v.val, n: v.n })).sort((a, b) => b.n - a.n)
      for (const t of sel[d] || [])
        if (!counts.has(t)) arr.push({ tag: t, val: splitTag(t).val, n: 0 })
      if (arr.length || sel[d]) m.set(d, arr)
    }
    return m
  }, [baseList, sel, facetGroups])

  const poolDims = useMemo(() => (poolQ.data?.[kind] ?? {}) as Record<string, string[]>, [poolQ.data, kind])
  /** 全站统一口径：某维度的可选值 = 逐级收窄在用量 ∪ 预置库 ∪ 已选（0 用量的库值灰显「预置」仍可点）；
   *  池读取失败时兜底并入出厂维度值，保证 国家/性别 等标准值永远可见（写回时会把兜底值正式入池） */
  const dimVals = useCallback((d: string) => {
    const seen = new Map<string, { tag: string; val: string; n: number }>()
    for (const x of facetLive.get(d) || []) seen.set(x.tag, x)
    const poolList = poolDims[d] || []
    const fallback = (DIMS[kind].find((x) => x.dim === d)?.values || []).map((v) => `${d}:${v}`)
    for (const t of fallback) if (!seen.has(t)) seen.set(t, { tag: t, val: splitTag(t).val, n: poolList.includes(t) || poolList.length === 0 ? 0 : -1 })
    for (const t of poolList) if (!seen.has(t)) seen.set(t, { tag: t, val: splitTag(t).val, n: 0 })
    for (const t of sel[d] || []) if (!seen.has(t)) seen.set(t, { tag: t, val: splitTag(t).val, n: 0 })
    return [...seen.values()].sort((a, b) => Math.max(b.n, 0) - Math.max(a.n, 0) || a.val.localeCompare(b.val, 'zh'))
  }, [facetLive, poolDims, sel, kind])
  /** 分类胶囊行 = 在用维度 ∪ 预置库维度（国家这类零在用但有库值的维度也常驻） */
  const facetDims = useMemo(() => {
    const names = facetGroups.map(([d]) => d)
    for (const d of Object.keys(poolDims)) if (!names.includes(d)) names.push(d)
    return names
  }, [facetGroups, poolDims])

  const selCount = useMemo(() => Object.values(sel).reduce((s, a) => s + a.length, 0), [sel])

  /** 常用标签档：常驻筛选行（人物库=国家/性别/年龄段；其余库=用量 top3 维度）。与分类区/编辑弹窗同用 dimVals 统一口径 */
  const quickDims = useMemo(() => {
    const fixed: Partial<Record<GalleryKind, string[]>> = { portrait: ['国家', '性别', '年龄段'] }
    const dims = fixed[kind] ?? facetGroups.slice(0, 3).map(([d]) => d)
    return dims.map((d) => ({ dim: d, vals: dimVals(d) })).filter((r) => r.vals.length > 0)
  }, [kind, facetGroups, dimVals])

  const toggleVal = (d: string, t: string) => {
    setSel((s) => {
      const cur = s[d] || []
      const nx = cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]
      const c = { ...s }
      if (nx.length) c[d] = nx
      else delete c[d]
      return c
    })
    setShown(PAGE)
  }

  const filtered = useMemo(() => applySel(baseList), [baseList, sel])

  const visible = filtered.slice(0, shown)
  const archHint =
    query.trim() !== '' && source !== 'archived' && filtered.length > 0 && filtered.every((x) => x.归档)

  const toggleArch = async (it: UnifiedItem) => {
    const was = !!it.归档
    const next = !was
    setFlip((f) => ({ ...f, [it.key]: next })) // 画面立即响应
    try {
      await setArchived(it, next)
      await qc.invalidateQueries({ queryKey: ['merged'] })
      toast.success(next ? '已归档' : '已还原到图库')
    } catch {
      toast.error('操作失败：请检查网络')
    } finally {
      setFlip((f) => { const n = { ...f }; delete n[it.key]; return n })
    }
  }

  const delAt = async (it: UnifiedItem) => {
    if (delArmed !== it.key) {
      setDelArmed(it.key)
      toast.warning(`再点一次红色垃圾桶，彻底删除「${it.名称}」（不可恢复）`)
      window.setTimeout(() => setDelArmed((k) => (k === it.key ? '' : k)), 4000)
      return
    }
    setDelArmed('')
    try {
      const ok = await deleteEntry(it)
      await qc.invalidateQueries({ queryKey: ['merged'] })
      if (ok) toast.success(`已删除「${it.名称}」`)
      else toast.error('未找到条目（可能已被删除）')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '删除失败')
    }
  }

  const useIt = (it: UnifiedItem) => {
    const raw = asNativeItem(it)
    if (it.kind === 'portrait') studio.togglePortrait(raw as PortraitItem)
    else if (it.kind === 'costume') studio.toggleCostume(raw as CostumeItem)
    else if (it.kind === 'pose') studio.togglePose(raw as PoseItem)
  }

  const sourceTabs: { k: SourceFilter; label: string; n: number }[] = [
    { k: 'all', label: '全部', n: stats.total },
    { k: 'active', label: '活跃', n: stats.total - stats.archived },
    { k: 'archived', label: '已归档', n: stats.archived },
  ]

  const openGroup: [string, { tag: string; val: string; n: number }[]] | undefined = openFacet
    ? [openFacet, dimVals(openFacet)]
    : undefined

  return (
    <>
      <PageHeader title={title} description={description} actions={
        <div className="flex items-center gap-2">
          {toolbarExtra}
          <Button size="sm" onClick={() => setNewOpen(true)}><PlusIcon className="size-4" /> 新增</Button>
        </div>
      } />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-[2px] bg-muted p-0.5">
          {sourceTabs.map((s) => (
            <button
              key={s.k}
              type="button"
              onClick={() => { setSource(s.k); setShown(PAGE) }}
              className={cn(
                'rounded-[2px] px-3 py-1 text-xs font-medium transition-colors',
                source === s.k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {s.label}（{s.n}）
            </button>
          ))}
        </div>
        <div className="relative min-w-40 max-w-sm flex-1">
          <SearchIcon className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setShown(PAGE) }}
            placeholder={source === 'archived' ? '按名称/描述搜相似照片…' : '搜索名称、标签、描述…'}
            className="pl-8"
          />
        </div>
      </div>

      {quickDims.length > 0 && (
        <div className="glass-card flex flex-col gap-1.5 rounded-[2px] border p-2.5">
          {poolQ.isError && <div className="text-xs text-destructive">预置标签库读取失败：下方仅列在用标签（重试请刷新）</div>}
          {quickDims.map(({ dim, vals }) => {
            // 默认收起，点维度名展开；已有选中的维度自动展开（不让筛选条件藏 blind）
            const open = quickOpen[dim] ?? (sel[dim]?.length || 0) > 0
            const picked = sel[dim]?.length || 0
            return (
            <div key={dim} className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQuickOpen((q) => ({ ...q, [dim]: !open }))}
                className={cn('flex w-14 shrink-0 items-center gap-0.5 text-left text-xs font-medium', picked ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
                title={open ? '收起' : '展开'}
              >
                <span className="truncate">{dim}</span>
                {picked > 0 && <span className="text-[10px]">·{picked}</span>}
                <ChevronDownIcon className={cn('size-3 shrink-0 transition-transform', open && 'rotate-180')} />
              </button>
              {open && vals.map(({ tag, val, n }) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleVal(dim, tag)}
                  className={cn(
                    'rounded-[2px] border px-2.5 py-0.5 text-xs',
                    sel[dim]?.includes(tag)
                      ? 'border-primary bg-primary text-primary-foreground'
                      : n === 0
                        ? 'border-dashed border-muted-foreground/40 bg-muted/30 text-muted-foreground/80 hover:text-foreground'
                        : 'border-transparent bg-muted/60 text-muted-foreground hover:text-foreground',
                  )}
                >
                  {val}{n > 0 && <span className="ml-1 text-[10px] opacity-70">{n}</span>}
                </button>
              ))}
            </div>
            )
          })}
        </div>
      )}

      {facetDims.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setSel({}); setOpenFacet('') }}
              className={cn('rounded-[2px] border px-2.5 py-0.5 text-xs', !selCount ? 'border-primary bg-primary/10 text-primary' : 'border-transparent bg-muted text-muted-foreground hover:text-foreground')}
            >
              全部
            </button>
            {facetDims.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setOpenFacet(openFacet === d ? '' : d)}
                className={cn(
                  'rounded-[2px] border px-2.5 py-0.5 text-xs',
                  sel[d]?.length
                    ? 'border-primary bg-primary text-primary-foreground'
                    : openFacet === d
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-transparent bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {sel[d]?.length ? `✓ ${d}·${sel[d].length}` : d}
                <span className="ml-1 text-[10px] opacity-60">{dimVals(d).length}</span>
              </button>
            ))}
            {selCount > 0 && (
              <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => setSel({})}>
                清空约束（{selCount}）
              </Button>
            )}
          </div>
          {selCount > 0 && (
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-primary/30 bg-primary/5 p-2">
              {Object.entries(sel).map(([d, tags]) =>
                tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleVal(d, t)}
                    title="点击取消该约束"
                    className="flex items-center gap-1 rounded-[2px] border border-primary bg-background px-2 py-0.5 text-xs text-primary"
                  >
                    <span className="opacity-60">{d}:</span>{splitTag(t).val}
                    <XIcon className="size-3" />
                  </button>
                )),
              )}
              <span className="self-center text-[10px] text-muted-foreground">↑ 多重约束逐级收窄，再点开其它分类继续选</span>
            </div>
          )}
          {openGroup && (
            <div className="rounded-lg bg-muted/30 p-2">
              <div className="flex flex-wrap gap-1.5">
                {openGroup[1].slice(0, 60).map(({ tag: t, val, n }) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleVal(openGroup[0], t)}
                    className={cn('rounded-[2px] border px-2 py-0.5 text-xs', sel[openGroup[0]]?.includes(t) ? 'border-primary bg-primary/10 text-primary' : n === 0 ? 'border-dashed border-muted-foreground/40 bg-background text-muted-foreground/80 hover:text-foreground' : 'border-transparent bg-background text-muted-foreground hover:text-foreground')}
                  >
                    {val}{n > 0 && <span className="ml-1 text-[10px] opacity-60">{n}</span>}
                  </button>
                ))}
                {openGroup[1].length === 0 && <span className="text-xs text-muted-foreground">当前约束下该分类没有可选值</span>}
                {openGroup[1].length > 60 && <span className="self-center text-[10px] text-muted-foreground">…仅列前 60，可用搜索定位</span>}
              </div>
              {(() => {
                const child = SUB_OF[kind]?.[openGroup[0]]
                if (!child) return null
                const cg = facetGroups.find(([d]) => d === child)
                if (!cg) return null
                return (
                  <>
                    <div className="mt-1.5 text-[10px] font-medium text-muted-foreground">└ {child}（{openGroup[0]} 下的二级分类）</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {cg[1].slice(0, 60).map(({ tag: t, val, n }) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleVal(child, t)}
                          className={cn('rounded-[2px] border px-2 py-0.5 text-xs', sel[child]?.includes(t) ? 'border-primary bg-primary/10 text-primary' : 'border-transparent bg-background text-muted-foreground hover:text-foreground')}
                        >
                          {val}<span className="ml-1 text-[10px] opacity-60">{n}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )
              })()}
            </div>
          )}
        </div>
      )}

      {nsfwTotal > 0 && (
        <div className={cn('flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs', showAdult ? 'border-red-500/40 bg-red-500/10' : 'border-red-500/25 bg-red-500/5')}>
          {showAdult ? (
            <>
              <span className="font-medium text-red-600 dark:text-red-400">🔞 18+ 内容已显示（{nsfwTotal} 条，卡片带红色 18+ 角标）</span>
              <Button size="sm" variant="outline" onClick={() => setShowAdult(false)}>重新隐藏</Button>
            </>
          ) : (
            <>
              <span>🔞 安全模式：本库 {nsfwHidden} 条 18+ 内容已隐藏（与原版口径一致：性感系/双人缠绵、内衣睡衣/性感穿搭等）</span>
              <Button size="sm" variant="outline" onClick={() => setAdultAsk(true)}>显示 18+</Button>
            </>
          )}
        </div>
      )}

      {merged && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span>数据核对：共 {stats.total} 条 · 已归档 {stats.archived}{nsfwTotal > 0 && !showAdult ? ` · 18+ 隐藏 ${nsfwHidden}` : ''} · 构建 {__AIGEN_BUILD__}</span>
          {merged.kvFail.length > 0 ? (
            <span className="text-red-500">云端库未连通：{merged.kvFail.map((k) => k.replace(/^(aigen|footprint)_/, '')).join('、')}（已自动重试仍失败）——「我的」计数不代表数据丢失，请按 Ctrl+F5 强刷或点右侧重新加载</span>
          ) : stats.mine === 0 ? (
            <span className="text-amber-600 dark:text-amber-400">注意：你导入的云端图库数据没有载入（列表比实际少）——先 Ctrl+F5 强刷，或点右侧「重新加载」；一直如此请截图反馈</span>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[11px]"
            onClick={() => { invalidateMerged(); void qc.invalidateQueries({ queryKey: ['merged'] }) }}
          >
            重新加载
          </Button>
          {(merged.kvFail.length > 0 || stats.mine === 0) && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 px-2 text-[11px]"
              onClick={() => {
                void (async () => {
                  setDiagMsg('检测中…')
                  const r = await kvLoadEx(CUSTOM_KEY)
                  const v = r.value as unknown
                  if (!v) { setDiagMsg(`诊断：netOk=${r.netOk}，value=${v === null ? 'null' : typeof v}`); return }
                  if (typeof v === 'string') { setDiagMsg(`诊断：netOk=true，但 value 是字符串 len=${v.length}，头 60 字：${v.slice(0, 60)}`); return }
                  const o = v as Record<string, unknown>
                  const parts = Object.keys(o).map((k) => {
                    const b = o[k]
                    if (!b || typeof b !== 'object') return `${k}:${typeof b}`
                    return `${k}:${Array.isArray(b) ? b.length : Object.keys(b).length}`
                  })
                  setDiagMsg(`诊断：连接正常，value 对象 { ${parts.join(' , ')} }`)
                })()
              }}
            >
              诊断
            </Button>
          )}
          {diagMsg && <span className="break-all text-[10px] opacity-80">{diagMsg}</span>}
        </div>
      )}

      {archHint && (
        <div className="rounded-[2px] border border-border bg-secondary px-3 py-1.5 text-xs text-foreground">
          未归档条目中没有匹配结果，以下 {filtered.length} 条来自<b>归档库</b>——差异不大的重复图此前被归档了，可在卡片上点「还原」
        </div>
      )}

      {isLoading && (
        <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
          <LoaderCircleIcon className="size-4 animate-spin" /> 正在加载图库…
        </div>
      )}

      {!isLoading && visible.length === 0 && (
        <EmptyState title={source === 'archived' ? '归档库还是空的' : '没有匹配的条目'} description={source === 'archived' ? '在图库卡片上点 ✕ 可把差异不大的照片归档到这里' : '试试更换标签或搜索词'} />
      )}

      {!isLoading && visible.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {visible.map((it, i) => (
            <div
              key={it.key}
              className={cn(
                'glass-card group relative flex flex-col overflow-hidden rounded-[2px] transition-shadow hover:shadow-md',
                it.归档 && 'opacity-75 grayscale-[60%] ring-1 ring-foreground/40',
              )}
            >
              <button
                type="button"
                className="relative block aspect-[3/4] w-full cursor-zoom-in"
                title="点击预览大图"
                onClick={() => (onPick ? onPick(it) : setViewIndex(i))}
              >
                {(it.缩略图 || it.原图)
                  ? <img src={it.缩略图 || it.原图} alt={it.名称} loading="lazy" decoding="async" className="size-full object-cover" style={it.焦點 ? { objectPosition: `${it.焦點.x}% ${it.焦點.y}%` } : undefined} />
                  : <div className="grid size-full place-items-center bg-muted text-xs text-muted-foreground">待补图</div>}
                {it.归档 && (
                  <span className="absolute top-1.5 left-1.5 rounded-[2px] bg-foreground/90 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.1em] text-background">已归档</span>
                )}
                {showAdult && isNsfwItem(kind, it) && (
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-red-600/95 px-1.5 py-0.5 text-[10px] font-bold text-white">18+</span>
                )}
              </button>
              <div className="flex flex-col gap-1 p-2">
                <div className="flex items-start gap-1">
                  <div className="line-clamp-1 flex-1 text-xs font-medium">{it.名称}</div>
                  {detailOf(it) && (
                    <button
                      type="button"
                      title="展开 / 收起详细人物说明"
                      className="shrink-0 rounded bg-muted px-1.5 text-[11px] leading-5 text-muted-foreground hover:text-foreground"
                      onClick={() => setExpanded(expanded === it.key ? '' : it.key)}
                    >
                      {expanded === it.key ? '−' : '+'}
                    </button>
                  )}
                </div>
                <div className="line-clamp-1 text-[10px] text-muted-foreground">
                  {it.标签.slice(0, 5).map((t) => { const { dim, val } = splitTag(t); return <span key={t} className="mr-1" title={t}><span className="opacity-50">{dim}:</span>{val}</span> }) || '—'}
                </div>
                {expanded === it.key && (
                  <div className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/50 p-1.5 text-[10px] leading-relaxed text-muted-foreground">
                    {detailOf(it)}
                  </div>
                )}
              </div>
              <div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                <Button size="icon" variant="secondary" className="size-7" title="预览大图"
                  onClick={() => { if (onPick) onPick(it); else setViewIndex(i) }}>
                  <EyeIcon className="size-3.5" />
                </Button>
                {it.kind !== 'expression' && (
                  <Button size="icon" variant="secondary" className="size-7" title="加入当前配方槽" onClick={() => useIt(it)}>
                    <StarIcon className="size-3.5" />
                  </Button>
                )}
                <Button size="icon" variant="secondary" className="size-7" title="编辑标签/名称" onClick={() => setEditItem(it)}>
                  <PencilIcon className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant={it.归档 ? 'secondary' : 'secondary'}
                  className={cn('size-7', it.归档 && 'bg-foreground text-background hover:bg-foreground/90')}
                  title={it.归档 ? '＋ 从归档库还原' : '✕ 归档（差异不大的照片）'}
                  onClick={() => void toggleArch(it)}
                >
                  {it.归档 ? <PlusIcon className="size-3.5" /> : <XIcon className="size-3.5" />}
                </Button>
                {it.来源 === '我的' && (
                  <Button
                    size="icon"
                    variant="secondary"
                    className={cn('size-7', delArmed === it.key && 'bg-destructive text-destructive-foreground')}
                    title="删除（我的条目，不可恢复）"
                    onClick={() => void delAt(it)}
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {filtered.length > shown && (
        <div className="flex justify-center py-4">
          <Button variant="outline" onClick={() => setShown((s) => s + PAGE)}>
            加载更多（还有 {filtered.length - shown} 条）
          </Button>
        </div>
      )}

      <AlertDialog open={adultAsk} onOpenChange={setAdultAsk}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>🔞 年龄确认与免责声明（NSFW 18+）</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-sm">
                <p>开启后，图库将显示包含成人向艺术参考的敏感分类（全身单人・性感系 / 双人缠绵 / 内衣・睡衣 / 性感穿搭等）：</p>
                <p>1. <strong className="text-foreground">年龄限制</strong>：未满 18 周岁的未成年人严禁浏览上述内容。</p>
                <p>2. <strong className="text-foreground">用途限制</strong>：仅供合法学习与创作参考，严禁用于深度伪造、换脸等违法用途。</p>
                <p>3. 默认每次打开页面都处于安全模式（18+ 隐藏）；本页的显示选择只维持到本次浏览，刷新后重新隐藏。</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>保持隐藏</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setShowAdult(true); setAdultAsk(false) }}>
              我已满 18 岁，显示
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <EditDialog item={editItem} hotGroups={hotGroups} onClose={() => setEditItem(null)} />
      <NewEntryDialog open={newOpen} kind={kind} onClose={() => setNewOpen(false)}
        onSaved={() => { setNewOpen(false); qc.invalidateQueries({ queryKey: ['merged'] }) }} />
      {viewIndex !== null && filtered[viewIndex] && (
        <ViewerDialog items={filtered} index={viewIndex} onClose={() => setViewIndex(null)} onIndex={setViewIndex} />
      )}
    </>
  )
}

/** 新增「我的」条目：名称必填，图可先不传（显示“待补图”，编辑时再传） */
/* 展示焦点框选：3:4 预览框内按住拖动选点，解决上传图比例与卡片不符导致的裁切错位 */


function NewEntryDialog({ open, kind, onClose, onSaved }: {
  open: boolean; kind: GalleryKind; onClose: () => void; onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [img, setImg] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [newTag, setNewTag] = useState('')
  const [newDim, setNewDim] = useState('自定义')
  const [dims, setDims] = useState<string[]>(['自定义'])
  const [poolGroups, setPoolGroups] = useState<Record<string, string[]>>({})
  const [focus, setFocus] = useState<{ x: number; y: number } | null>(null)
  const qc = useQueryClient()
  const mergedQ = useQuery({ queryKey: ['merged'], queryFn: () => loadMerged() })
  // 与编辑弹窗同一口径：热标签按维度分组（每维 top60）∪ 预置池（0 计数垫后），二级分类父补位，出厂顺序排列
  const hotGroups = useMemo(() => {
    const c = new Map<string, number>()
    for (const it of mergedQ.data?.items[kind] || []) for (const t of it.标签) c.set(t, (c.get(t) || 0) + 1)
    const g = new Map<string, { tag: string; n: number }[]>()
    for (const [t, n] of [...c.entries()].sort((a, b) => b[1] - a[1])) {
      const d = splitTag(t).dim
      if (!g.has(d)) g.set(d, [])
      if (g.get(d)!.length < 60) g.get(d)!.push({ tag: t, n })
    }
    return g
  }, [mergedQ.data, kind])
  const pickGroups = useMemo(() => {
    const m = new Map<string, { tag: string; n: number }[]>()
    const seen = new Set<string>()
    for (const [d, list] of hotGroups) {
      for (const { tag, n } of list) { seen.add(tag); if (!m.has(d)) m.set(d, []); m.get(d)!.push({ tag, n }) }
    }
    for (const [d, arr] of Object.entries(poolGroups)) {
      if (!m.has(d)) m.set(d, [])
      for (const tag of arr) if (!seen.has(tag)) { seen.add(tag); m.get(d)!.push({ tag, n: 0 }) }
    }
    const sub = SUB_OF[kind]
    for (const [parent, child] of Object.entries(sub)) {
      if (m.has(child) && !m.has(parent)) m.set(parent, [])
    }
    const order = DIMS[kind].map((x) => x.dim)
    return new Map([...m.entries()].sort((a, b) => {
      const ia = order.indexOf(a[0]); const ib = order.indexOf(b[0])
      return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib)
    }))
  }, [hotGroups, poolGroups, kind])
  useEffect(() => {
    if (open) {
      setName(''); setDesc(''); setImg(''); setErr(''); setTags([]); setNewTag(''); setFocus(null)
      loadPool(true).then((p) => {
        const g = p[kind] || {}
        setPoolGroups(g)
        setDims([...new Set([...Object.keys(g), ...hotGroups.keys(), '自定义'])])
        setNewDim(Object.keys(g)[0] || [...hotGroups.keys()][0] || '自定义')
      }).catch(() => setDims(['自定义']))
    }
  }, [open, kind, hotGroups])
  if (!open) return null
  const toggleTag = (t: string) => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))
  const addTag = async () => {
    const raw = newTag.trim()
    if (!raw) return
    const t = raw.includes(':') || raw.includes('：') ? normalizeTag(kind, raw) : `${newDim}:${raw}`
    if (!t) return
    if (!tags.includes(t)) setTags((x) => [...x, t])
    setNewTag('')
    try {
      await addPoolTag(kind, t)
      qc.invalidateQueries({ queryKey: ['tagpool'] })
    } catch { /* 池写失败不阻塞新增 */ }
  }
  const pickFile = async (f?: File) => {
    if (!f) return
    setBusy(true); setErr('')
    try { setImg(await uploadSample(f)) }
    catch (e) { setErr('图片上传失败：' + String((e as Error).message || e)) }
    setBusy(false)
  }
  const save = async () => {
    if (!name.trim()) { setErr('请填写名称'); return }
    setBusy(true); setErr('')
    try {
      await addMyEntry(kind, name.trim(), img, desc.trim() || undefined, tags, focus ?? undefined)
      toast.success('已新增条目' + (img ? '' : '（待补图：点卡片铅笔按钮编辑时上传）'))
      onSaved()
    } catch (e) { setErr(String((e as Error).message || e)) }
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[88dvh] max-w-md flex-col gap-0 overflow-hidden">
        <DialogHeader className="shrink-0"><DialogTitle>新增条目</DialogTitle></DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div><label className="mb-1 block text-sm font-medium">名称 *</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="如：四川·夜景街拍" /></div>
          <div><label className="mb-1 block text-sm font-medium">备注 / 分组（可选）</label>
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <div><label className="mb-1 block text-sm font-medium">参考图（可选，可先不传）</label>
            <div className="flex items-center gap-2">
              <Input type="file" accept="image/*" className="flex-1 text-xs" onChange={(e) => void pickFile(e.target.files?.[0])} />
              {img && <img src={img} alt="" className="size-14 rounded object-cover" />}
            </div>
            {img && (
              <div className="mt-2 flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-2">
                <FocusPicker src={img} value={focus ?? { x: 50, y: 35 }} onChange={setFocus} />
                <div className="text-xs leading-5 text-muted-foreground">
                  框选展示区域：图与卡片比例不一致时，在预览里按住拖动选住重点位置（如脸部）。不选=默认居中偏上。
                </div>
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">分类标签（与编辑弹窗一致：新增即入标签库）</label>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => <TagChip key={t} tag={t} onRemove={() => toggleTag(t)} />)}
              {tags.length === 0 && <span className="text-xs text-muted-foreground">暂无标签，从下方分类里点选，或自己加</span>}
            </div>
            <div className="mt-2">
              <div className="mb-1 text-xs text-muted-foreground">按分类点选（先选分类，再点值；已选打 ✓）</div>
              <DimPicker groups={pickGroups} selected={new Set(tags)} onToggle={toggleTag} sub={SUB_OF[kind]} />
            </div>
            <div className="mt-2 flex gap-2">
              <select
                value={newDim}
                onChange={(e) => setNewDim(e.target.value)}
                className="h-9 w-24 shrink-0 rounded-md border border-input bg-transparent px-2 text-xs"
              >
                {dims.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <Input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="值，如：男 / 站姿（支持 维度:值 写法）"
                className="h-9"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newTag.trim()) { e.preventDefault(); void addTag() }
                }}
              />
              <Button variant="outline" className="shrink-0" title="同时自动加入预置标签库" onClick={() => void addTag()}>添加</Button>
            </div>
          </div>
          {err && <p className="rounded-md bg-red-500/15 p-2 text-sm text-red-600">{err}</p>}
          <p className="text-xs text-muted-foreground">保存后仍可点铅笔按钮改标签；新增/选择的标签与其它条目同一标签库，处处一致。</p>
        </div>
        <div className="flex shrink-0 justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={() => void save()} disabled={busy}>{busy ? '保存中…' : '保存'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
