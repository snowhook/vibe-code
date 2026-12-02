import { createFileRoute } from '@tanstack/react-router'
import { LoaderCircleIcon, PencilIcon, PlusIcon, XIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@/lib/notifications'
import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { GalleryKind } from '@/types/gallery'
import { loadMerged, removeTagFromAll, renameDim, renameTag, tagUsage } from '@/lib/merged'
import { addPoolTag, loadPool, removePoolTag } from '@/lib/tagpool'
import { DIMS, splitTag } from '@/lib/tagdims'

export const Route = createFileRoute('/tags')({
  staticData: { title: '标签分类' },
  component: TagManager,
})

const KIND_LABELS: Record<GalleryKind, string> = {
  portrait: '人物库', costume: '服饰库', pose: '姿势库', expression: '表情库',
}

function SectionCard({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="rounded-[2px] border bg-card p-4">
      <h2 className="mb-0.5 text-sm font-semibold">{title}</h2>
      {desc && <p className="mb-3 text-xs text-muted-foreground">{desc}</p>}
      {children}
    </section>
  )
}

/** 一行：维度名 + 值胶囊（换行排，不横滚）；右侧可挂整分类操作 */
function DimRow({ dim, children, dimAction }: { dim: string; children: ReactNode; dimAction?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border/40 py-2 last:border-b-0 md:flex-row md:items-start md:gap-3">
      <div className="flex w-24 shrink-0 items-center gap-1 pt-0.5 text-xs font-medium text-muted-foreground">
        <span>{dim}</span>
        {dimAction}
      </div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function PoolDim({ kind, dim, tags, onChanged, dimAction }: {
  kind: GalleryKind; dim: string; tags: string[]; usage?: { tag: string; n: number }[]; onChanged: () => void; dimAction?: ReactNode
}) {
  const [val, setVal] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    const v = val.trim()
    if (!v) return
    setBusy(true)
    try {
      const r = await addPoolTag(kind, `${dim}:${v}`)
      if (r === 'ok') { setVal(''); onChanged(); toast.success(`已加入标签库：${dim}:${v}`) }
      else if (r === 'dup') toast.info(`「${v}」已在 ${dim} 标签库里了，无需重复添加`)
      else if (r === 'invalid') toast.error('这个值按规则不入库（纯英文/数字或超长值——你之前要求英文标一律不显示）')
      else toast.error('保存失败：网络问题（侧栏版本非最新时先 Ctrl+F5）')
    } finally { setBusy(false) }
  }
  const rm = async (t: string) => {
    setBusy(true)
    try { await removePoolTag(kind, t); onChanged() } finally { setBusy(false) }
  }
  return (
    <DimRow dim={dim} dimAction={dimAction}>
      {tags.map((t) => (
        <span key={t} className="flex items-center gap-1 rounded-[2px] bg-muted px-2 py-0.5 text-xs">
          {splitTag(t).val}
          <button type="button" disabled={busy} onClick={() => void rm(t)} className="text-muted-foreground hover:text-destructive">
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      <span className="flex items-center gap-1">
        <Input
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder="+ 新值"
          className="h-6 w-24 text-xs"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add() } }}
        />
      </span>
    </DimRow>
  )
}

function TagManager() {
  const qc = useQueryClient()
  const [kind, setKind] = useState<GalleryKind>('portrait')
  const [newDim, setNewDim] = useState('')
  const [busy, setBusy] = useState('')
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null)

  const { data: merged } = useQuery({ queryKey: ['merged'], queryFn: () => loadMerged() })
  const { data: pool, isLoading: poolLoading, refetch: refetchPool } = useQuery({
    queryKey: ['tagpool'], queryFn: () => loadPool(true),
  })

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['merged'] })
    await refetchPool()
  }

  /** 在用标签 → 维度分组 */
  const usageGroups = useMemo(() => {
    if (!merged) return [] as [string, { tag: string; n: number }[]][]
    const counts = tagUsage(kind)
    const g = new Map<string, { tag: string; n: number }[]>()
    for (const [t, n] of counts) {
      const { dim } = splitTag(t)
      if (!g.has(dim)) g.set(dim, [])
      g.get(dim)!.push({ tag: t, n })
    }
    for (const list of g.values()) list.sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'zh'))
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh'))
  }, [merged, kind])

  const poolByDim = useMemo(() => {
    const g = pool?.[kind] ?? {}
    const usageMap = new Map(usageGroups)
    const dims = new Set<string>([...Object.keys(g), ...usageMap.keys(), ...DIMS[kind].map((x) => x.dim)])
    const order = DIMS[kind].map((x) => x.dim)
    return [...dims]
      .sort((a, b) => {
        const ia = order.indexOf(a); const ib = order.indexOf(b)
        return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib) || a.localeCompare(b, 'zh')
      })
      .map((d) => [d, g[d] ?? [], usageMap.get(d) ?? []] as const)
  }, [pool, kind, usageGroups])

  const doRename = async () => {
    if (!renaming) return
    const rawTo = renaming.to.trim()
    if (!rawTo) { setRenaming(null); return }
    const to = rawTo.includes(':') ? rawTo : `${splitTag(renaming.from).dim}:${rawTo}`
    if (to === renaming.from) { setRenaming(null); return }
    setBusy('rename')
    try {
      const n = await renameTag(kind, renaming.from, to)
      await refresh()
      toast.success(n ? `「${renaming.from}」→「${to}」，已应用到 ${n} 条` : `没有条目使用「${renaming.from}」`)
      setRenaming(null)
    } catch {
      toast.error('操作失败：请检查网络')
    } finally { setBusy('') }
  }

  const doRemove = async (t: string) => {
    if (!window.confirm(`从${KIND_LABELS[kind]}所有条目移除标签「${t}」？\n（原生条目将固化快照，不再跟随自动汇总）`)) return
    setBusy(`rm-${t}`)
    try {
      const n = await removeTagFromAll(kind, t)
      await refresh()
      toast.success(`已从 ${n} 条移除「${t}」`)
    } catch {
      toast.error('操作失败：请检查网络')
    } finally { setBusy('') }
  }

  const doDim = async (dim: string) => {
    const target = window.prompt(
      `标签分类「${dim}」整分类处理：\n· 输入目标分类名 = 把本分类全部标签并入它（已有分类即合并）\n· 留空并确定 = 从所有条目删除本分类的全部标签`,
      '',
    )
    if (target === null) return
    const to = target.trim()
    if (to === dim) { toast.info('目标分类与原名相同'); return }
    if (!to && !window.confirm(`确认从${KIND_LABELS[kind]}所有条目删除分类「${dim}」的全部标签？\n（原生条目将固化快照）`)) return
    setBusy('dim-op')
    try {
      const n = await renameDim(kind, dim, to || undefined)
      await refresh()
      toast.success(n
        ? (to ? `已把「${dim}」并入「${to}」（${n} 条）` : `已删除分类「${dim}」（${n} 条）`)
        : `没有条目在使用分类「${dim}」`)
    } catch {
      toast.error('操作失败：请检查网络')
    } finally { setBusy('') }
  }

  const dimBtn = (dim: string) => (
    <button
      type="button"
      disabled={busy === 'dim-op'}
      title="整分类：并入其它分类 / 删除整个分类"
      onClick={() => void doDim(dim)}
      className="rounded p-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
    >⇆</button>
  )

  const addDim = async () => {
    const d = newDim.trim()
    if (!d || poolByDim.some(([x]) => x === d)) { setNewDim(''); return }
    setBusy('dim')
    try {
      await addPoolTag(kind, `${d}:示例`)
      // 只留维度壳：把占位值删掉
      await removePoolTag(kind, `${d}:示例`)
      setNewDim('')
      await refresh()
    } finally { setBusy('') }
  }

  return (
    <>
      <PageHeader title="标签分类" description="标签统一为「维度:值」记法（如 性别:男）。预置池决定编辑弹窗里的分类点选；改名/移除会批量写回本库条目（原生条目固化快照，覆盖自动汇总）。" />

      <div className="flex rounded-[2px] bg-muted p-0.5 w-fit">
        {(Object.keys(KIND_LABELS) as GalleryKind[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              'rounded-[2px] px-4 py-1.5 text-xs font-medium transition-colors',
              kind === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {KIND_LABELS[k]}
          </button>
        ))}
      </div>

      <SectionCard title={`预置池（${KIND_LABELS[kind]}）`} desc="编辑图片标签时可按分类点选的维度与值；点 × 移除，输入框回车新增。">
        {poolLoading ? (
          <div className="text-xs text-muted-foreground">载入中…</div>
        ) : (
          <div>
            {poolByDim.map(([dim, tags, ul]) => (
              <PoolDim key={dim} kind={kind} dim={dim} tags={tags} usage={ul} dimAction={dimBtn(dim)} onChanged={() => void refresh()} />
            ))}
            <div className="mt-2 flex gap-2">
              <Input value={newDim} onChange={(e) => setNewDim(e.target.value)} placeholder="新维度名，如：国家" className="h-8 max-w-44 text-xs"
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addDim() } }} />
              <Button size="sm" variant="outline" disabled={busy === 'dim'} onClick={() => void addDim()}>
                <PlusIcon className="size-3.5" /> 加维度
              </Button>
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard title={`在用标签（${usageGroups.reduce((s, [, l]) => s + l.length, 0)} 个 / ${usageGroups.length} 个分类）`} desc="数字=使用条目数；改名为已有值即合并（填不带前缀的值会自动沿用原维度）。">
        {!merged ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" /> 正在加载合并库…
          </div>
        ) : (
          <div>
            {usageGroups.map(([dim, list]) => (
              <DimRow key={dim} dim={dim} dimAction={dimBtn(dim)}>
                {list.slice(0, 40).map(({ tag, n }) => (
                  <span key={tag} className="flex items-center gap-0.5 rounded-[2px] bg-muted/70 py-0.5 pl-2 pr-0.5 text-xs">
                    {splitTag(tag).val}
                    <span className="mr-0.5 text-[10px] tabular-nums text-muted-foreground">{n}</span>
                    <button type="button" className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground" title="改名 / 合并" onClick={() => setRenaming({ from: tag, to: '' })}>
                      <PencilIcon className="size-3" />
                    </button>
                    <button type="button" disabled={busy === `rm-${tag}`} className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-destructive" title="从全部条目移除" onClick={() => void doRemove(tag)}>
                      <XIcon className="size-3" />
                    </button>
                  </span>
                ))}
                {list.length > 40 && <span className="self-center text-[10px] text-muted-foreground">…共 {list.length} 个值</span>}
              </DimRow>
            ))}
          </div>
        )}
      </SectionCard>

      {renaming && (
        <Dialog open onOpenChange={(o) => !o && setRenaming(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>标签「{renaming.from}」改名为…</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              value={renaming.to}
              onChange={(e) => setRenaming({ ...renaming, to: e.target.value })}
              placeholder="新值或 维度:值（填已有=合并）"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void doRename() } }}
            />
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {usageGroups.filter(([d]) => d === splitTag(renaming.from).dim).flatMap(([, l]) => l)
                .filter(({ tag }) => tag !== renaming.from).slice(0, 60)
                .map(({ tag, n }) => (
                  <button key={tag} type="button" onClick={() => setRenaming({ ...renaming, to: tag })} className="rounded-[2px] bg-muted px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground">
                    {splitTag(tag).val}<span className="ml-1 text-[10px] opacity-60">{n}</span>
                  </button>
                ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRenaming(null)}>取消</Button>
              <Button disabled={busy === 'rename' || !renaming.to.trim()} onClick={() => void doRename()}>
                {busy === 'rename' && <LoaderCircleIcon className="size-4 animate-spin" />}
                应用到全部条目
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
