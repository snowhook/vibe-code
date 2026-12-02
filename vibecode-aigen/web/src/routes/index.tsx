import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowRightIcon,
  BoxIcon,
  CheckIcon,
  ClockIcon,
  FrameIcon,
  ImagePlusIcon,
  ImagesIcon,
  LayersIcon,
  LibraryBigIcon,
  PersonStandingIcon,
  ShirtIcon,
  ShuffleIcon,
  SparklesIcon,
  UserRoundIcon,
  WandSparklesIcon,
  XIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { PageHeader } from '@/components/common/PageHeader'
import { StatCard } from '@/components/common/StatCard'
import { ImageViewer } from '@/components/common/ImageViewer'
import { TagChip } from '@/components/gallery/GalleryPage'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'
import { loadMerged } from '@/lib/merged'
import { loadCharacters, type CharacterAsset } from '@/lib/characterAssets'
import { loadVault, type GenItem } from '@/lib/genVault'
import { referenceImageUrl } from '@/lib/recipeImages'
import type { UnifiedItem } from '@/types/gallery'

export const Route = createFileRoute('/')({
  staticData: { title: '首页' },
  component: DashboardPage,
})

const KIND_LABEL: Record<UnifiedItem['kind'], string> = {
  portrait: '人物', costume: '服饰', pose: '姿势', expression: '表情',
}

function GalleryLinkCard({ to, emoji, title, count, thumbs }: { to: string; emoji: string; title: string; count: number; thumbs: string[] }) {
  return (
    <Link to={to} className="group flex flex-col justify-between rounded-[2px] glass-card border border-border/50 p-4 transition hover:-translate-y-0.5 hover:shadow-lg">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">{emoji} {title}</h2>
        <Badge variant="secondary">{count.toLocaleString('zh-CN')}</Badge>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {thumbs.map((src, i) => (
          <img key={i} src={src} alt="" loading="lazy" decoding="async" className="aspect-3/4 w-full rounded-lg bg-background object-cover" />
        ))}
      </div>
      <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary opacity-0 transition group-hover:opacity-100">
        进入 <ArrowRightIcon className="size-3" />
      </span>
    </Link>
  )
}

/** 生成台入口大按钮 */
function StudioCta({ to, icon, title, desc, primary, disabled }: { to: string; icon: React.ReactNode; title: string; desc: string; primary?: boolean; disabled?: boolean }) {
  const inner = (
    <div
      className={
        primary
          ? 'flex items-center gap-3 rounded-[2px] bg-foreground px-5 py-4 text-left text-background transition'
          : 'flex items-center gap-3 rounded-[2px] border border-border bg-card px-5 py-4 text-left transition hover:border-foreground ' + (disabled ? 'opacity-70' : '')
      }
    >
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-[2px] ${primary ? 'bg-background/15' : 'bg-secondary text-foreground'}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold sm:text-[15px]">{title}</span>
        <span className={`block truncate text-xs ${primary ? 'text-background/70' : 'text-muted-foreground'}`}>{desc}</span>
      </span>
      <ArrowRightIcon className={`ml-auto size-4 shrink-0 ${primary ? 'text-background/70' : 'text-muted-foreground'}`} />
    </div>
  )
  if (disabled) {
    return (
      <button type="button" className="cursor-pointer" onClick={() => toast.info('视频生成台在二期动工，敬请期待')}>{inner}</button>
    )
  }
  return <Link to={to}>{inner}</Link>
}

/** 缩略图卡片（随机/最新共用）：点击=预览 */
function ThumbCard({ it, picked, onOpen }: { it: UnifiedItem; picked?: boolean; onOpen: () => void }) {
  return (
    <div
      onClick={onOpen}
      className="group relative cursor-pointer overflow-hidden rounded-[2px] bg-background ring-1 ring-border/40 transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative aspect-4/5 overflow-hidden">
        <img src={referenceImageUrl(it.缩略图)} alt={it.名称} loading="lazy" decoding="async" className="h-full w-full object-cover transition group-hover:scale-105" style={it.焦點 ? { objectPosition: `${it.焦點.x}% ${it.焦點.y}%` } : undefined} />
        <span className="absolute right-1.5 bottom-1.5 flex size-6 items-center justify-center rounded-full text-white shadow transition group-hover:bg-primary group-hover:text-white">
          {picked ? <CheckIcon className="size-3.5" /> : <ArrowRightIcon className="size-3.5" />}
        </span>
      </div>
      <div className="p-1.5">
        <div className="truncate text-[11px] font-medium">{it.名称}</div>
        <div className="truncate text-[10px] text-muted-foreground">{it.标签.slice(0, 3).join(' · ')}</div>
      </div>
    </div>
  )
}

/** 人物资产库的锚点卡：形象探索里点靶心选定的那张人物图 */
function CharAnchorCard({ c, onOpen }: { c: CharacterAsset; onOpen: () => void }) {
  const src = referenceImageUrl(c.cover_thumb || c.cover || '')
  return (
    <div onClick={onOpen} className="group relative cursor-pointer overflow-hidden rounded-[2px] bg-background ring-1 ring-border/40 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative aspect-4/5 overflow-hidden">
        <img src={src} alt={c.name} loading="lazy" decoding="async" className="h-full w-full object-cover transition group-hover:scale-105" />
        <span className="absolute top-1.5 left-1.5 rounded bg-emerald-600/85 px-1 py-0.5 font-mono text-[9px] leading-none text-white">锚点</span>
      </div>
      <div className="p-1.5">
        <div className="truncate text-[11px] font-medium">{c.name || '未命名角色'}</div>
        <div className="truncate text-[10px] text-muted-foreground">人物资产 · 形象探索</div>
      </div>
    </div>
  )
}

/** 预览弹窗：大图 + 标签 + 投配方槽 */
function PreviewDialog({ it, onClose, onPick }: { it: UnifiedItem | null; onClose: () => void; onPick: (it: UnifiedItem) => void }) {
  return (
    <Dialog open={!!it} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="glass-card max-w-4xl">
        {it && (
          <>
            <div className="flex items-start justify-between gap-2 pr-8">
              <DialogTitle className="text-base">{it.名称}</DialogTitle>
              <Badge variant="secondary">{KIND_LABEL[it.kind]}</Badge>
            </div>
            <img
              src={referenceImageUrl(it.原图 || it.缩略图)}
              alt={it.名称}
              className="max-h-[70dvh] w-full rounded-[2px] bg-muted object-contain"
            />
            {it.标签.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {it.标签.slice(0, 24).map((t) => <TagChip key={t} tag={t} />)}
              </div>
            )}
            {it.描述 && <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{it.描述}</p>}
            <div className="flex justify-end gap-2">
              {it.kind !== 'expression' && (
                <Button size="sm" onClick={() => onPick(it)}>
                  <SparklesIcon className="size-3.5" />
                  加入配方槽
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={onClose}>
                <XIcon className="size-3.5" />
                关闭
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** 生成图展览：最新 / 随机两种模式，点击看大图 */
function VaultShowcase() {
  const { data } = useQuery({ queryKey: ['vault'], queryFn: () => loadVault(true) })
  const [mode, setMode] = useState<'latest' | 'random'>('latest')
  const [nonce, setNonce] = useState(0)
  const [open, setOpen] = useState<GenItem | null>(null)
  const items = data || []

  const shown = useMemo(() => {
    const live = items.filter((x) => !x.arch && x.image)
    if (mode === 'latest') return [...live].sort((a, b) => b.ts - a.ts).slice(0, 12)
    // 随机：用 nonce 作种子的确定性洗牌（点「换一批」递增 nonce 重洗），避免渲染期 Math.random
    const arr = [...live]
    let seed = nonce + 1
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr.slice(0, 12)
  }, [items, mode, nonce])

  return (
    <section className="rounded-[2px] glass-card border border-border/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-base">
          <span className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground">01</span>
          生成图展览
          <span className="text-xs font-normal text-muted-foreground">出图存档精选（{items.filter((x) => !x.arch).length} 条）</span>
        </h2>
        <div className="flex items-center gap-1.5">
          <div className="flex rounded-[2px] border border-border p-0.5">
            <button type="button" onClick={() => setMode('latest')}
              className={`flex items-center gap-1 rounded-[1px] px-3 py-1 font-mono text-[11px] tracking-[0.06em] transition-colors ${mode === 'latest' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              <ClockIcon className="size-3" /> 最新
            </button>
            <button type="button" onClick={() => { setMode('random'); setNonce((n) => n + 1) }}
              className={`flex items-center gap-1 rounded-[1px] px-3 py-1 font-mono text-[11px] tracking-[0.06em] transition-colors ${mode === 'random' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              <ShuffleIcon className="size-3" /> 随机
            </button>
          </div>
          {mode === 'random' && (
            <Button variant="outline" size="sm" onClick={() => setNonce((n) => n + 1)}>
              <ShuffleIcon className="size-3.5" /> 换一批
            </Button>
          )}
          <Button variant="ghost" size="sm" asChild>
            <Link to="/gen-vault">进入图片生成记录<ArrowRightIcon className="size-3.5" /></Link>
          </Button>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="mt-4 text-xs text-muted-foreground">还没有生成记录——去任一生成台出图后会自动存入这里。</p>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
          {shown.map((x) => (
            <button key={x.id} type="button" onClick={() => setOpen(x)}
              className="group relative cursor-zoom-in overflow-hidden rounded-[2px] bg-background ring-1 ring-border/40 transition hover:-translate-y-0.5 hover:shadow-md">
              <img src={x.thumb || x.image} alt="" loading="lazy" decoding="async"
                className="aspect-square w-full object-cover transition group-hover:scale-105"
                style={{ objectPosition: `${x.focus?.x ?? 50}% ${x.focus?.y ?? 35}%` }} />
              <span className="absolute right-1.5 bottom-1.5 rounded-[2px] bg-black/45 px-1.5 py-0.5 text-[10px] text-white backdrop-blur">{x.provider}</span>
            </button>
          ))}
        </div>
      )}
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="glass-card max-w-3xl">
          {open && (
            <>
              <DialogTitle className="pr-8 text-sm">{open.provider} · {open.model}</DialogTitle>
              <img src={open.image} alt="" className="max-h-[78dvh] w-full rounded-[2px] bg-muted object-contain" />
              <p className="line-clamp-4 whitespace-pre-wrap break-all text-xs leading-relaxed text-muted-foreground">{open.prompt}</p>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" asChild><Link to="/gen-vault">去生成记录</Link></Button>
                <Button size="sm" variant="outline" onClick={() => setOpen(null)}><XIcon className="size-3.5" /> 关闭</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function DashboardPage() {
  const { data } = useQuery({ queryKey: ['merged'], queryFn: () => loadMerged() })
  const { data: chars } = useQuery({ queryKey: ['home-char-assets'], queryFn: () => loadCharacters() })
  const { recipe, togglePortrait } = useStudio()
  const [preview, setPreview] = useState<UnifiedItem | null>(null)
  const [charPreview, setCharPreview] = useState<CharacterAsset | null>(null)

  const counts = useMemo(() => {
    if (!data) return null
    const c = (items: UnifiedItem[]) => ({
      total: items.length,
      mine: items.filter((i) => i.来源 === '我的').length,
      arch: items.filter((i) => i.归档).length,
    })
    return {
      pose: c(data.items.pose),
      costume: c(data.items.costume),
      portrait: c(data.items.portrait),
      expression: c(data.items.expression),
      grand: data.items.pose.length + data.items.costume.length + data.items.portrait.length + data.items.expression.length,
    }
  }, [data])

  const latest = useMemo(() => {
    if (!data) return []
    const all = (['portrait', 'costume', 'pose', 'expression'] as const).flatMap((k) => data.items[k])
    const ts = (i: UnifiedItem) => Number((i.raw as { ts?: number }).ts || 0)
    return all.filter((i) => !i.归档 && ts(i) > 0).sort((a, b) => ts(b) - ts(a)).slice(0, 10)
  }, [data])

  /** 人物资产库的「形象锚点」：只取在形象探索里点靶心选定的人物图 */
  const latestChars = useMemo(() => {
    return (chars || [])
      .filter((c) => c.cover && c.cover_from === 'lookdev')
      .sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0))
      .slice(0, 12)
  }, [chars])

  /** 最新入库人物：四库条目 + 人物资产库锚点，按时间混排 */
  const latestMixed = useMemo(() => {
    const tsOf = (i: UnifiedItem) => Number((i.raw as { ts?: number }).ts || 0)
    const rows = [
      ...latest.map((it) => ({ key: `lib-${it.key}`, ts: tsOf(it), lib: it, char: null as CharacterAsset | null })),
      ...latestChars.map((c) => ({ key: `char-${c.id}`, ts: Number(c.ts || 0), lib: null as UnifiedItem | null, char: c })),
    ]
    return rows.sort((a, b) => b.ts - a.ts).slice(0, 10)
  }, [latest, latestChars])

  const previewThumbs = useMemo(() => {
    if (!data) return { pose: [], costume: [], portrait: [], expression: [] }
    // 预览=最新入库的有图条目（ts 倒序）；无图的文字条目（表情库待补图）跳过
    const th = (k: keyof typeof data.items) => data.items[k]
      .filter((i) => !i.归档 && i.缩略图)
      .sort((a, b) => Number((b.raw as { ts?: number }).ts || 0) - Number((a.raw as { ts?: number }).ts || 0))
      .slice(0, 4).map((i) => referenceImageUrl(i.缩略图))
    return { pose: th('pose'), costume: th('costume'), portrait: th('portrait'), expression: th('expression') }
  }, [data])

  const pickToRecipe = (it: UnifiedItem) => {
    if (it.raw && it.kind === 'portrait') {
      togglePortrait(it.raw as Parameters<typeof togglePortrait>[0])
      toast.success(recipe.portrait?.id === it.id ? '已从配方移除' : '已加入人物配方槽')
    } else {
      setPreview(it)
      toast.info('请在生成台的对应槽位选取')
    }
  }

  if (!data || !counts) return <Skeleton className="h-[520px] rounded-[2px]" />

  return (
    <>
      <PageHeader kicker="OVERVIEW / 图库总览" title="AI人物生成平台" description="原生图库 + 我的图库统一口径 · 分类标签 · 归档 · 生成" />

      {/* 生成图展览（最新 / 随机）——首页最上方 */}
      <VaultShowcase />

      {/* 最新入库人物 */}
      <section className="rounded-[2px] glass-card border border-border/50 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold sm:text-base">
            <span className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground">02</span>
            最新入库人物
            <span className="text-xs font-normal text-muted-foreground">最近入库 10 位（四库条目 + 人物资产库「形象锚点」混排）</span>
          </h2>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/asset-library">人物资产库<ArrowRightIcon className="size-3.5" /></Link>
          </Button>
        </div>
        {latestMixed.length === 0 ? (
          <p className="mt-4 text-xs text-muted-foreground">暂无带时间戳的入库条目（原生条目不计）。</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5 lg:grid-cols-10">
            {latestMixed.map((row) => (row.char
              ? <CharAnchorCard key={row.key} c={row.char} onOpen={() => setCharPreview(row.char)} />
              : row.lib ? <ThumbCard key={row.key} it={row.lib} onOpen={() => setPreview(row.lib)} /> : null))}
          </div>
        )}
      </section>

      {/* 生成台入口（功能按钮） */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StudioCta to="/studio" primary icon={<WandSparklesIcon className="size-6" />} title="三要素合成台" desc="人物+服饰+姿势三槽配方 + 多厂商出图，点这里开画" />
        <StudioCta to="/custom-studio" icon={<ImagePlusIcon className="size-6" />} title="结构化生成台" desc="按要素词库勾选拼提示词出图" />
        <StudioCta to="/free-studio" icon={<SparklesIcon className="size-6" />} title="全自由生成台" desc="自由提示词+参考图+全参数" />
        <StudioCta to="/consistency-studio" icon={<UserRoundIcon className="size-6" />} title="人物资产生成台" desc="同人物多组/单组一致性出图（二期）" />
        <StudioCta to="/batch-studio" icon={<ImagesIcon className="size-6" />} title="AI图片批量生成" desc="多组配方排队批量出图（二期）" />
        <StudioCta to="/prompts/static" icon={<LibraryBigIcon className="size-6" />} title="提示词案例库" desc="写实摄影 / 电影胶片 / 国风古韵… 分类案例与样例图" />
        <StudioCta to="/scene-studio" icon={<BoxIcon className="size-6" />} title="场景道具生成台" desc="场景多图拼合 + 精修链 + 画板合成" />
        <StudioCta to="/canvas-studio" icon={<FrameIcon className="size-6" />} title="综合画布合成台" desc="无限画布：从各图库直接取素材自由拼版，导出成品" />
      </div>

      {/* 核心指标（合并口径） */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="总条目" value={counts.grand.toLocaleString('zh-CN')} icon={<LayersIcon />} desc={`已归档 ${counts.pose.arch + counts.costume.arch + counts.portrait.arch + counts.expression.arch} 条`} />
        <StatCard title="人物库" value={counts.portrait.total.toLocaleString('zh-CN')} icon={<UserRoundIcon />} desc={`归档 ${counts.portrait.arch} 条`} />
        <StatCard title="服饰库" value={counts.costume.total.toLocaleString('zh-CN')} icon={<ShirtIcon />} desc={`归档 ${counts.costume.arch} 条`} />
        <StatCard title="姿势库" value={counts.pose.total.toLocaleString('zh-CN')} icon={<PersonStandingIcon />} desc={`归档 ${counts.pose.arch} 条`} />
      </div>

      {/* 图库入口 */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
        <GalleryLinkCard to="/characters" emoji="👤" title="人物库" count={counts.portrait.total} thumbs={previewThumbs.portrait} />
        <GalleryLinkCard to="/costumes" emoji="👗" title="服饰库" count={counts.costume.total} thumbs={previewThumbs.costume} />
        <GalleryLinkCard to="/poses" emoji="🕺" title="姿势库" count={counts.pose.total} thumbs={previewThumbs.pose} />
        <GalleryLinkCard to="/expressions" emoji="😀" title="表情库" count={counts.expression.total} thumbs={previewThumbs.expression} />
      </div>

      <PreviewDialog it={preview} onClose={() => setPreview(null)} onPick={(it) => { pickToRecipe(it); setPreview(null) }} />

      <ImageViewer
        open={!!charPreview}
        onOpenChange={(v) => { if (!v) setCharPreview(null) }}
        imageUrl={charPreview ? referenceImageUrl(charPreview.cover || '') : ''}
        title={charPreview?.name || '人物形象锚点'}
        meta={`人物资产库 · 形象探索锚点${charPreview?.project_id ? ' · ' + charPreview.project_id : ''}`}
        downloadName={charPreview ? `${charPreview.name || 'character'}-anchor.png` : undefined}
      />

      <footer className="rounded-[2px] border border-border/60 bg-muted/50 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <strong className="text-foreground">⚠️ 免责声明：</strong>
        原生姿势与现实服饰参考源自 X 创作者{' '}
        <a href="https://x.com/giaaibusi" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">ギア (@giaaibusi)</a>{' '}
        公开分享；二次元服装来自 たき AI · CharaDB；omilic 导入条目收录自其站点。素材{' '}
        <strong className="text-foreground">仅供个人学习与合法艺术创作使用，严禁违法违规或侵害他人肖像权</strong>。{' '}
        <Link to="/disclaimer" className="font-medium text-primary underline">查看完整免责与使用说明 →</Link>
      </footer>
    </>
  )
}
