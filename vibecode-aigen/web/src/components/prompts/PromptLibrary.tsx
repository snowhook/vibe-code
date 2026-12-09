import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ColumnsIcon, CopyIcon, CpuIcon, LayersIcon, PencilIcon, PlusIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { deletePrompt, loadPrompts, savePrompt, PROMPTS_KEY, type PromptEntry, type PromptType } from '@/lib/prompts'
import { loadCats, DEFAULT_CATS } from '@/lib/promptcats'
import { kvLoadEx } from '@/lib/kv'
import { toast } from '@/lib/notifications'
declare const __AIGEN_BUILD__: string
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState } from '@/components/common/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { CatManager } from './CatManager'
import { PromptEditDialog } from './PromptEditDialog'

export function PromptLibrary({ type, initialCat }: { type: PromptType; initialCat?: string }) {
  const { data, isError } = useQuery({ queryKey: ['prompts'], queryFn: () => loadPrompts() })
  const { data: catTree, isError: catError, error: catErr } = useQuery({ queryKey: ['promptcats'], queryFn: () => loadCats(), retry: 1 })
  const qc = useQueryClient()
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState(initialCat || '')
  const [sub, setSub] = useState('')
  // 侧栏按分类菜单通过 URL search(?cat=) 驱动：切换菜单项时同步本页筛选
  useEffect(() => { setCat(initialCat || ''); setSub('') }, [initialCat])
  const [edit, setEdit] = useState<PromptEntry | null>(null)
  const [creating, setCreating] = useState(false)
  const [managing, setManaging] = useState(false)
  const [zoom, setZoom] = useState<{ url: string; model?: string; title?: string } | null>(null)
  const [compare, setCompare] = useState<{ samples: string[]; sampleModels?: Record<string, string>; title: string } | null>(null)
  const [dense, setDense] = useState(false)
  // 紧排时每张图的高度（dvh）；用户要求"紧排也要大一些"，默认定 46，可现场调
  const [denseH, setDenseH] = useState(46)
  // 对比弹窗里勾选参与对比的样例（打开时默认全选）
  const [picked, setPicked] = useState<string[]>([])
  const [diag, setDiag] = useState('')
  const cats = catTree?.[type] || (catError ? DEFAULT_CATS[type] : [])

  const list = useMemo(() => {
    let arr = Object.values(data || {}).filter((p) => p.type === type)
    if (cat) arr = arr.filter((p) => p.cat === cat)
    if (sub) arr = arr.filter((p) => p.sub === sub)
    const q = query.trim().toLowerCase()
    if (q) arr = arr.filter((p) => p.title.toLowerCase().includes(q) || p.text.toLowerCase().includes(q) || p.tags.some((t) => t.includes(q)))
    return arr.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.ts - a.ts)
  }, [data, type, cat, sub, query])

  return (
    <>
      <PageHeader
        title={type === 'static' ? (cat ? `提示词案例库 · ${cat}` : '提示词案例库') : '动态视频提示词'}
        description={`存服务器的共享库 · 共 ${Object.keys(data || {}).length} 条 · 构建 ${__AIGEN_BUILD__}`}
        actions={
          <>
            <Input className="w-40" placeholder="搜索…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Button size="sm" variant="outline" onClick={() => setManaging(true)}><LayersIcon className="size-4" />分类管理</Button>
            <Button size="sm" onClick={() => setCreating(true)}><PlusIcon className="size-4" />新增</Button>
          </>
        }
      />
      {catError && (
        <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs text-red-600 dark:text-red-300">
          分类树云端读取失败（已回退出厂分类）：{String((catErr as Error)?.message || catErr || '未知错误')}
        </div>
      )}
      {cats.length > 0 && (
        <div className="mb-3 flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            <FilterPill active={!cat} onClick={() => { setCat(''); setSub('') }}>全部类型</FilterPill>
            {cats.map((c) => <FilterPill key={c.name} active={cat === c.name} onClick={() => { setCat(cat === c.name ? '' : c.name); setSub('') }}>{c.name}</FilterPill>)}
          </div>
          {cat && cats.find((c) => c.name === cat)?.subs.length ? (
            <div className="flex flex-wrap gap-1.5 pl-1">
              <FilterPill active={!sub} onClick={() => setSub('')}>全部</FilterPill>
              {cats.find((c) => c.name === cat)!.subs.map((s) => <FilterPill key={s} active={sub === s} onClick={() => setSub(sub === s ? '' : s)}>{s}</FilterPill>)}
            </div>
          ) : null}
        </div>
      )}
      {(isError || list.length === 0) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <span>{isError ? '提示词库读取异常。' : '当前筛选下没有条目；若列表整体为空，点诊断看云端。'} 先按 Ctrl+F5 强刷并核对标题行构建号。</span>
          <Button size="sm" variant="outline" onClick={async () => {
            setDiag('检测中…')
            try {
              const r = await kvLoadEx(PROMPTS_KEY)
              const v = r.value as { items?: Record<string, unknown> } | string | null
              const obj = typeof v === 'string' ? JSON.parse(v) : v
              setDiag(`netOk=${r.netOk}；value=${v === null ? 'NULL(键为空)' : typeof v}；items=${Object.keys(obj?.items || {}).length} 条`)
            } catch (e) { setDiag(`诊断本身失败：${String((e as Error)?.message || e)}`) }
          }}>诊断</Button>
          {diag && <span className="font-mono text-[11px] text-foreground/80">{diag}</span>}
        </div>
      )}
      {list.length === 0 && !isError && <EmptyState title="没有符合条件的提示词" description="换个分类/关键词，或点「新增」写一条" />}
      <div className="grid gap-3 md:grid-cols-2">
        {list.map((p) => (
          <div key={p.id} className="glass-card flex flex-col gap-2 rounded-[2px] border p-3">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.title}</span>
              <button type="button" className={cn('shrink-0', p.favorite ? 'text-amber-500' : 'text-muted-foreground')} title="收藏"
                onClick={async () => { await savePrompt({ ...p, favorite: !p.favorite }); qc.invalidateQueries({ queryKey: ['prompts'] }) }}>
                <StarIcon className="size-4" fill={p.favorite ? 'currentColor' : 'none'} />
              </button>
              <Button size="icon" variant="ghost" className="size-7" title="复制"
                onClick={() => { navigator.clipboard.writeText(p.text).then(() => toast.success('已复制')) }}>
                <CopyIcon className="size-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="size-7" title="编辑" onClick={() => setEdit(p)}>
                <PencilIcon className="size-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="size-7" title="删除"
                onClick={async () => { await deletePrompt(p.id); qc.invalidateQueries({ queryKey: ['prompts'] }) }}>
                <Trash2Icon className="size-3.5" />
              </Button>
            </div>
            {(p.cat || p.model || p.tags.length > 0) && (
              <div className="flex flex-wrap gap-1.5">
                {p.cat && <Badge className="text-[10px]">{p.cat}{p.sub ? ' · ' + p.sub : ''}</Badge>}
                {p.model && !p.sampleModels && (
                  <Badge variant="secondary" className="gap-1 font-mono text-[10px] tabular-nums" title="生成模型备注">
                    <CpuIcon className="size-3" />{p.model}
                  </Badge>
                )}
                {p.tags.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}
              </div>
            )}
            <p className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{p.text}</p>
            {p.samples?.length ? (
              <div className="flex flex-wrap items-start gap-2">
                {p.samples.map((u) => {
                  const m = p.sampleModels?.[u]
                  return (
                    <figure key={u} className="m-0 w-[72px]">
                      <img src={u} alt="样例" loading="lazy" decoding="async"
                        className="size-[72px] cursor-zoom-in rounded-[2px] border object-cover"
                        onClick={() => setZoom({ url: u, model: m, title: p.title })} />
                      {m && (
                        <figcaption className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground" title={m}>{m}</figcaption>
                      )}
                    </figure>
                  )
                })}
                {p.samples.length > 1 && (
                  <button
                    type="button"
                    title="并排放大对比这几张，标注各自的生成模型"
                    onClick={() => {
                      setCompare({ samples: p.samples!, sampleModels: p.sampleModels, title: p.title })
                      setPicked([...(p.samples || [])])
                    }}
                    className="flex h-[72px] w-[72px] flex-col items-center justify-center gap-1 rounded-[2px] border border-dashed border-border bg-card text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
                  >
                    <ColumnsIcon className="size-4" />
                    <span className="font-mono text-[10px] leading-none">对比 {p.samples.length}</span>
                  </button>
                )}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {(edit || creating) && (
        <PromptEditDialog item={edit} type={type} cats={cats.length ? cats : DEFAULT_CATS[type]} defaultCat={cat} defaultSub={sub} onClose={() => { setEdit(null); setCreating(false) }} />
      )}
      <CatManager open={managing} onOpenChange={setManaging} type={type} />
      <Dialog open={!!compare} onOpenChange={(o) => !o && setCompare(null)}>
        <DialogContent className="max-w-[1400px] gap-0 border-border bg-card p-0 sm:max-w-[1400px]">
          {compare && (() => {
            // 按张数排布：列数固定成 1/2/3/4 列，图片高度按"行数"算，保证 12 张也不用滚动
            const all = compare.samples
            const sel = picked.filter((u) => all.includes(u))
            const use = sel.length ? sel : all
            const n = use.length
            const cols = n <= 1 ? 1 : n <= 2 ? n : n <= 4 ? 2 : n <= 9 ? 3 : 4
            const rows = Math.ceil(n / cols)
            // 96dvh 里减去标题栏与内边距，再按行均分；每行多扣 7dvh 给两行标注（模型名独占一行），保证标注不被裁
            const imgDvh = Math.max(10, Math.min(62, Math.floor(90 / rows) - 7))
            return (
              <div className="flex max-h-[96dvh] flex-col overflow-hidden">
                <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border py-2.5 pr-11 pl-4">
                  <span className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground">COMPARE</span>
                  <span className="text-sm font-semibold">多图对比 · {n} 张</span>
                  {all.length > use.length && (
                    <span className="font-mono text-[10px] text-muted-foreground">（共 {all.length} 张，已选 {use.length}）</span>
                  )}
                  <span className="truncate text-xs text-muted-foreground">{compare.title}</span>
                  <div className="ml-auto flex items-center gap-1 self-center">
                    {([[false, '网格'], [true, '紧排']] as const).map(([value, label]) => (
                      <button
                        key={label}
                        type="button"
                        title={value ? '紧排：每张按自身比例紧挨着排，左右不留白' : '网格：等宽列等比缩放，最好比尺度'}
                        aria-pressed={dense === value}
                        onClick={() => setDense(value)}
                        className={cn(
                          'rounded-[2px] border px-2 py-0.5 font-mono text-[11px] tracking-[0.06em] transition-colors',
                          dense === value
                            ? 'border-foreground bg-foreground font-bold text-background'
                            : 'border-border text-muted-foreground hover:bg-secondary hover:text-foreground',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                    {dense && (
                      <div className="ml-1 flex items-center gap-1">
                        <button
                          type="button"
                          title="缩小"
                          onClick={() => setDenseH((h) => Math.max(24, h - 6))}
                          className="rounded-[2px] border border-border px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          −
                        </button>
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{denseH}</span>
                        <button
                          type="button"
                          title="放大"
                          onClick={() => setDenseH((h) => Math.min(76, h + 6))}
                          className="rounded-[2px] border border-border px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-4 py-2">
                  <span className="mr-1 font-mono text-[10px] tracking-[0.16em] text-muted-foreground">选图</span>
                  {all.map((u, i) => {
                    const on = sel.includes(u)
                    return (
                      <button
                        key={u}
                        type="button"
                        title={on ? `第 ${i + 1} 张：点击排除` : `第 ${i + 1} 张：点击加入`}
                        aria-pressed={on}
                        onClick={() => setPicked((prev) => (on ? prev.filter((x) => x !== u) : [...prev, u]))}
                        className={cn(
                          'h-6 w-6 rounded-[2px] border font-mono text-[10px] tabular-nums transition-colors',
                          on
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border text-muted-foreground hover:bg-secondary hover:text-foreground',
                        )}
                      >
                        {String(i + 1).padStart(2, '0')}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => setPicked([...all])}
                    className="ml-1 rounded-[2px] border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    全选
                  </button>
                  <button
                    type="button"
                    onClick={() => setPicked((prev) => all.filter((u) => !prev.includes(u)))}
                    className="rounded-[2px] border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    反选
                  </button>
                  {use.length < all.length && (
                    <span className="ml-1 font-mono text-[10px] text-muted-foreground">只对比选中的 {use.length} 张</span>
                  )}
                </div>
                {dense ? (
                  <div className="flex min-h-0 flex-1 flex-wrap content-start gap-2 overflow-y-auto p-3">
                    {use.map((u) => {
                      const i = all.indexOf(u)
                      const m = compare.sampleModels?.[u]
                      return (
                        <figure
                          key={u}
                          className="relative m-0 shrink-0 overflow-hidden rounded-[2px] border border-border bg-background"
                          style={{ height: `${denseH}dvh` }}
                        >
                          <button
                            type="button"
                            title="点击看大图"
                            className="block h-full cursor-zoom-in"
                            onClick={() => setZoom({ url: u, model: m, title: compare.title })}
                          >
                            <img src={u} alt={`样例 ${i + 1}`} className="block h-full w-auto max-w-none object-contain" />
                          </button>
                          <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1.5 border-t border-border bg-background/88 px-1.5 py-1 backdrop-blur-[2px]">
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground" title={m || '未记录'}>{m || '未记录'}</span>
                          </figcaption>
                        </figure>
                      )
                    })}
                  </div>
                ) : (
                  <div
                    className="grid min-h-0 flex-1 content-start items-start gap-2 overflow-y-auto p-3"
                    style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
                  >
                    {use.map((u) => {
                      const i = all.indexOf(u)
                      const m = compare.sampleModels?.[u]
                      return (
                        <figure key={u} className="m-0 flex min-w-0 flex-col rounded-[2px] border border-border bg-background">
                          <button
                            type="button"
                            title="点击看大图"
                            className="flex cursor-zoom-in items-center justify-center overflow-hidden rounded-[1px] bg-transparent p-1"
                            onClick={() => setZoom({ url: u, model: m, title: compare.title })}
                          >
                            <img
                              src={u}
                              alt={`样例 ${i + 1}`}
                              className="mx-auto w-auto max-w-full rounded-[1px] object-contain"
                              style={{ maxHeight: `${imgDvh}dvh` }}
                            />
                          </button>
                          <figcaption className="flex shrink-0 flex-col gap-0.5 border-t border-border px-2 py-2">
                            <span className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground">MODEL · {String(i + 1).padStart(2, '0')}</span>
                            <span className="truncate font-mono text-xs leading-snug text-foreground" title={m || '未记录'}>{m || '未记录'}</span>
                          </figcaption>
                        </figure>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })()}
        </DialogContent>
      </Dialog>
      <Dialog open={!!zoom} onOpenChange={(o) => !o && setZoom(null)}>
        <DialogContent className="max-w-[1240px] border-none bg-transparent shadow-none sm:max-w-[1240px]">
          {zoom && (
            <figure className="m-0 flex flex-col gap-2">
              <img src={zoom.url} alt="样例大图" className="max-h-[88dvh] w-full rounded-[2px] object-contain" />
              <figcaption className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 self-start rounded-[2px] border border-border bg-card px-2.5 py-1.5">
                <span className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground">MODEL</span>
                <span className="font-mono text-[12px] text-foreground">{zoom.model || '未记录'}</span>
                {zoom.title && <span className="truncate text-xs text-muted-foreground">{zoom.title}</span>}
              </figcaption>
            </figure>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function FilterPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('rounded-[2px] border px-2.5 py-0.5 text-xs transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground hover:bg-muted')}>
      {children}
    </button>
  )
}
