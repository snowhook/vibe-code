/// 批量生成共用：结果网格（只展示）+ 手动勾选后才入生成库 + 单张下载/放大。
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookmarkPlusIcon, CheckIcon, DownloadIcon, LoaderIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { addGen } from '@/lib/genVault'
import { capturePromptCase } from '@/lib/prompts'
import { uploadSample } from '@/lib/promptcats'
import { downloadFileName } from '@/lib/fileNaming'
import { PROVIDER_META } from '@/services/aiGenerator'
import { ImageViewer } from '@/components/common/ImageViewer'
import type { BatchResult } from '@/lib/batchPool'
import type { ImageProviderId } from '@/types/gallery'

export function BatchResults({ results, running, progress, onClear }: {
  results: BatchResult[]
  running: boolean
  progress: { done: number; total: number } | null
  onClear: () => void
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [zoom, setZoom] = useState<BatchResult | null>(null)
  const [caseBusy, setCaseBusy] = useState<string | null>(null)
  const qc = useQueryClient()

  /** 与全自由生成台同款：把这张图+提示词+模型收进提示词案例库（同提示词只追加样例） */
  const saveCase = async (r: BatchResult) => {
    if (!r.imageUrl || caseBusy) return
    setCaseBusy(r.id)
    try {
      const blob = await (await fetch(r.imageUrl)).blob()
      const type = blob.type || 'image/jpeg'
      const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
      const url = await uploadSample(new File([blob], `gen-${Date.now()}.${ext}`, { type }))
      const res = await capturePromptCase({ text: r.prompt, sampleUrl: url, model: r.model, type: 'static' })
      if (!res.ok) toast.error(res.reason || '写入案例库失败：网络问题，可稍后重试')
      else if (res.reason === 'already') toast.warning('这张已经在案例库里了')
      else if (res.created) toast.success(`已新建案例「${res.title || ''}」`)
      else toast.success(`已并入案例「${res.title || ''}」（追加 1 张样例）`)
      if (res.ok) void qc.invalidateQueries({ queryKey: ['prompts'] })
    } catch (e) {
      toast.error(String((e as Error)?.message || '收进案例库失败'))
    } finally {
      setCaseBusy(null)
    }
  }

  const done = results.filter((r) => r.status === 'done' && r.imageUrl)
  const selectable = done.filter((r) => !saved.has(r.id))
  const selCount = selectable.filter((r) => selected.has(r.id)).length

  const toggle = (id: string) => setSelected((prev) => {
    const n = new Set(prev)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })
  const selectAll = () => setSelected(new Set(selectable.map((r) => r.id)))
  const clearSel = () => setSelected(new Set())

  const saveSelected = async () => {
    const targets = done.filter((r) => selected.has(r.id) && !saved.has(r.id))
    if (!targets.length) return
    setSaving(true)
    const okIds: string[] = []
    for (const r of targets) {
      const ok = await addGen({ image: r.imageUrl!, prompt: r.prompt, provider: r.provider, model: r.model, studio: 'custom' })
      if (ok) okIds.push(r.id)
    }
    setSaved((prev) => new Set([...prev, ...okIds]))
    setSelected((prev) => { const n = new Set(prev); okIds.forEach((id) => n.delete(id)); return n })
    setSaving(false)
    if (okIds.length === targets.length) toast.success(`已存入图片生成记录 ${okIds.length} 张`)
    else toast.warning(`存入 ${okIds.length}/${targets.length} 张（部分网络失败）`)
  }

  if (!results.length) return null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold">
          结果 {done.length}/{results.length}
          {running && progress ? `（生成中 ${progress.done}/${progress.total}）` : ''}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={!selectable.length} onClick={selectAll}>全选</Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={!selCount} onClick={clearSel}>清空选择</Button>
          <Button size="sm" className="h-7 px-2 text-[11px]" disabled={!selCount || saving} onClick={() => void saveSelected()}>
            {saving ? <LoaderIcon className="size-3 animate-spin" /> : <CheckIcon className="size-3" />} 存入图片生成记录（{selCount}）
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" disabled={running} onClick={() => { onClear(); setSelected(new Set()); setSaved(new Set()) }}>
            <Trash2Icon className="size-3" /> 清空
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {results.map((r) => {
          const isSaved = saved.has(r.id)
          const isSel = selected.has(r.id)
          const meta = PROVIDER_META[r.provider as ImageProviderId]
          return (
            <div key={r.id} className={cn('glass-card relative flex flex-col overflow-hidden rounded-[2px] border', isSel && 'ring-2 ring-primary')}>
              <div className="relative aspect-square w-full bg-muted/30">
                {r.status === 'done' && r.imageUrl ? (
                  <button type="button" className="block size-full" onClick={() => setZoom(r)} aria-label="放大查看">
                    <img src={r.imageUrl} alt={r.label} className="size-full object-cover" loading="lazy" decoding="async" />
                  </button>
                ) : r.status === 'error' ? (
                  <div className="flex size-full items-center justify-center p-2 text-center text-[11px] text-destructive">{r.error || '生成失败'}</div>
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground">
                    <LoaderIcon className="size-5 animate-spin" />
                    <span className="text-[11px]">{r.status === 'running' ? '生成中…' : '排队中…'}</span>
                  </div>
                )}
                {r.status === 'done' && r.imageUrl && !isSaved && (
                  <button
                    type="button"
                    aria-label={isSel ? '取消选择' : '选择入库'}
                    className={cn('absolute left-1.5 top-1.5 flex size-6 items-center justify-center rounded-md border text-white', isSel ? 'border-primary bg-primary' : 'border-white/70 bg-black/40')}
                    onClick={() => toggle(r.id)}
                  >
                    {isSel && <CheckIcon className="size-4" />}
                  </button>
                )}
                {isSaved && <span className="absolute left-1.5 top-1.5 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white">已入库</span>}
                {r.status === 'done' && r.imageUrl && (
                  <a
                    className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-md bg-black/40 text-white"
                    href={r.imageUrl}
                    download={downloadFileName({ model: r.model, provider: String(r.provider), src: r.imageUrl })}
                    aria-label="下载原图"
                    title="下载原图"
                  >
                    <DownloadIcon className="size-3.5" />
                  </a>
                )}
              </div>
              <div className="flex flex-col gap-0.5 p-2">
                <span className="truncate text-[11px] font-medium" title={r.label}>{r.label}</span>
                <span className="flex items-center gap-1 text-[10px] text-muted-foreground" title={`${meta?.name ?? r.provider} · ${r.model}`}>
                  <span className="shrink-0 rounded bg-muted px-1 py-px text-[9px] font-medium">{meta?.shortName ?? r.provider}</span>
                  <span className="truncate">{r.model || r.sublabel || '—'}</span>
                </span>
                {r.status === 'done' && r.imageUrl && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-1 h-6 w-full px-1.5 text-[10px]"
                    disabled={caseBusy !== null}
                    title="把这张图和提示词、模型收进提示词案例库；同一条提示词再出图只会追加样例"
                    onClick={() => void saveCase(r)}
                  >
                    {caseBusy === r.id ? <LoaderIcon className="size-3 animate-spin" /> : <BookmarkPlusIcon className="size-3" />}
                    {caseBusy === r.id ? '收进案例库…' : '加入提示词案例库'}
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <ImageViewer imageUrl={zoom?.imageUrl || ''} open={Boolean(zoom)} onOpenChange={(o) => { if (!o) setZoom(null) }} downloadName={zoom ? downloadFileName({ model: zoom.model, provider: String(zoom.provider), src: zoom.imageUrl }) : undefined} />
    </div>
  )
}