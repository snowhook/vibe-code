/// 场景道具库：场景台里点「存盘」的成品图（`scene_items` 表）。
/// 可按项目分组看，也可以全部平铺；这里删除=从库中移除（生成库那边的自动日志不受影响）。
import { useEffect, useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { BoxIcon, DownloadIcon, FolderIcon, LayoutGridIcon, LoaderIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { ImageViewer } from '@/components/common/ImageViewer'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { downloadFileName } from '@/lib/fileNaming'
import { downloadImage } from '@/lib/projectFolder'
import { loadSceneLibrary, removeSceneItem, type SceneItem } from '@/lib/sceneLib'
import { addBoardExtra } from '@/lib/sceneStore'

export const Route = createFileRoute('/scene-library')({
  staticData: { title: '场景道具库' },
  component: SceneLibrary,
})

const NO_PROJECT = '未分项目'

function SceneLibrary() {
  const [items, setItems] = useState<SceneItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [grouped, setGrouped] = useState(true)
  const [zoom, setZoom] = useState<SceneItem | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  const load = async () => {
    setLoading(true); setErr('')
    try {
      setItems(await loadSceneLibrary())
    } catch (e) {
      setErr(String((e as Error).message || e))
    } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  const groups = useMemo(() => {
    const map = new Map<string, SceneItem[]>()
    for (const it of items) {
      const k = (it.project || '').trim() || NO_PROJECT
      const arr = map.get(k) || []
      arr.push(it); map.set(k, arr)
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] === NO_PROJECT ? 1 : b[0] === NO_PROJECT ? -1 : a[0].localeCompare(b[0], 'zh')))
  }, [items])

  const del = async (it: SceneItem) => {
    if (!window.confirm(`从场景道具库删除「${it.prop || '未命名'}」这张？\n（图片生成记录里的自动存档不受影响）`)) return
    setDeleting(it.id)
    const ok = await removeSceneItem(it.id)
    setDeleting(null)
    if (!ok) return toast.error('删除失败，稍后再试')
    setItems((cur) => cur.filter((x) => x.id !== it.id))
    toast.success('已从场景道具库删除')
  }

  const card = (it: SceneItem) => (
    <div key={it.id} className="glass-card flex flex-col gap-1 rounded-[2px] border p-1.5">
      <div className="relative aspect-square w-full overflow-hidden rounded-[2px] bg-muted/40">
        <button type="button" className="block size-full" onClick={() => setZoom(it)} title="点击放大">
          <img src={it.thumb || it.image} alt={it.prop || '场景道具'} className="size-full object-cover" loading="lazy" decoding="async" />
        </button>
      </div>
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate text-[11px] font-medium" title={it.prop || ''}>{it.prop || '未命名'}</p>
        <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-primary" title="加入场景台画板（回场景道具台点「合成一张」）"
          onClick={() => { addBoardExtra({ image: it.image, label: it.prop || it.prompt.slice(0, 18) || '道具', model: it.model, provider: String(it.provider || ''), project: it.project }); toast.success('已加入画板，回场景道具台合成') }}>
          <LayoutGridIcon className="size-3" />
        </button>
        <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="下载原图（进项目目录或下载目录）"
          onClick={() => void downloadImage({ url: it.image, model: it.model, provider: String(it.provider || ''), ts: it.ts, project: it.project, projectId: it.project_id })}>
          <DownloadIcon className="size-3" />
        </button>
        <button type="button" disabled={deleting === it.id} className="rounded p-0.5 text-muted-foreground hover:text-destructive" title="从场景道具库删除"
          onClick={() => void del(it)}>
          {deleting === it.id ? <LoaderIcon className="size-3 animate-spin" /> : <Trash2Icon className="size-3" />}
        </button>
      </div>
      <p className="line-clamp-2 text-[10px] leading-snug text-muted-foreground" title={it.prompt}>{it.prompt}</p>
      <p className="truncate text-[10px] text-muted-foreground/80" title={`${it.provider} · ${it.model}`}>{it.provider} · {it.model}</p>
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="场景道具库"
        description="场景道具生成台里点「存盘」的成品都在这。可按项目分组翻，也可以全部平铺；这里的删除只动本库，图片生成记录里的自动存档另存一份。"
        actions={
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setGrouped((g) => !g)}>
              {grouped ? <LayoutGridIcon className="size-3" /> : <FolderIcon className="size-3" />}
              {grouped ? '全部平铺' : '按项目分组'}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => void load()} disabled={loading}>
              {loading ? <LoaderIcon className="size-3 animate-spin" /> : <RefreshCwIcon className="size-3" />} 刷新
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <BoxIcon className="size-3.5" />
        共 {items.length} 张 · {groups.length} 个项目分组
        <span className="text-muted-foreground/70">（存盘位置：场景道具生成台 → 结果卡 💾）</span>
      </div>

      {err && <div className="rounded-[2px] border border-destructive/40 bg-destructive/5 p-2 text-[11px] text-destructive">读取失败：{err}</div>}

      {loading && !items.length ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-muted-foreground"><LoaderIcon className="size-4 animate-spin" /> 读取中…</div>
      ) : !items.length ? (
        <div className="glass-card rounded-[2px] border border-dashed p-10 text-center">
          <p className="text-sm font-medium">库里还没有东西</p>
          <p className="mt-1 text-[11px] text-muted-foreground">去「场景道具生成台」生成几张，点结果卡上的 💾 存盘，就会出现在这里。</p>
        </div>
      ) : grouped ? (
        <div className="flex flex-col gap-5">
          {groups.map(([name, list]) => (
            <section key={name} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <FolderIcon className="size-3.5 text-muted-foreground" />
                <span className="text-xs font-semibold">{name}</span>
                <span className="text-[11px] text-muted-foreground">{list.length} 张</span>
              </div>
              <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5')}>{list.map(card)}</div>
            </section>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{items.map(card)}</div>
      )}

      <ImageViewer
        imageUrl={zoom?.image || ''}
        open={Boolean(zoom)}
        onOpenChange={(o) => { if (!o) setZoom(null) }}
        downloadName={zoom ? downloadFileName({ src: zoom.image, model: zoom.model, provider: String(zoom.provider || ''), project: zoom.project }) : undefined}
        downloadProject={zoom?.project}
      />
    </div>
  )
}
