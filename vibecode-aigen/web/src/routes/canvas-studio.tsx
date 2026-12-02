import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { DownloadIcon, FrameIcon, PlusIcon, RotateCcwIcon, RotateCwIcon, Trash2Icon, XIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ImageViewer } from '@/components/common/ImageViewer'
import { toast } from '@/lib/notifications'
import { loadVault } from '@/lib/genVault'
import { loadSceneLibrary } from '@/lib/sceneLib'
import { loadCharacters } from '@/lib/characterAssets'
import { loadMerged } from '@/lib/merged'
import { referenceImageUrl } from '@/lib/recipeImages'

export const Route = createFileRoute('/canvas-studio')({
  staticData: { title: '综合画布合成台' },
  component: CanvasStudio,
})

/** 画布上的一块素材（坐标是画布坐标系，与缩放无关） */
interface CanvasItem {
  id: string
  url: string
  label: string
  x: number
  y: number
  w: number
  h: number
  rot: number
  z: number
}

interface BoardState {
  items: CanvasItem[]
  pan: { x: number; y: number }
  zoom: number
}

const STORE_KEY = 'aigen_canvas_board_v1'
const MIN_ZOOM = 0.08
const MAX_ZOOM = 4

/** 素材来源：各图库统一成这个形状，供抽屉列表渲染 */
interface SourceItem {
  key: string
  url: string
  label: string
  from: string
}

type SourceTab = 'gen' | 'scene' | 'asset' | 'gallery'

const TABS: { key: SourceTab; name: string; hint: string }[] = [
  { key: 'gen', name: '生成库', hint: '所有生成过的图（含已从工作区删掉的存档）' },
  { key: 'scene', name: '场景道具库', hint: '存盘的场景 / 道具合成图，按项目分组' },
  { key: 'asset', name: '人物资产库', hint: '角色锚点图（形象探索选定）' },
  { key: 'gallery', name: '四库', hint: '人物 / 服饰 / 姿势 / 表情原生图库' },
]

function uid() {
  return `cv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function loadBoard(): BoardState {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) throw new Error('empty')
    const p = JSON.parse(raw) as Partial<BoardState>
    return {
      items: Array.isArray(p.items) ? p.items : [],
      pan: p.pan && typeof p.pan.x === 'number' ? p.pan : { x: 0, y: 0 },
      zoom: typeof p.zoom === 'number' ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, p.zoom)) : 1,
    }
  } catch {
    return { items: [], pan: { x: 0, y: 0 }, zoom: 1 }
  }
}

/** 图片自然宽高（导出与等比摆放都要用） */
function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth || 1024, h: img.naturalHeight || 1024 })
    img.onerror = () => resolve({ w: 1024, h: 1024 })
    img.src = url
  })
}

function CanvasStudio() {
  const [board, setBoard] = useState<BoardState>(() => loadBoard())
  const [selected, setSelected] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [tab, setTab] = useState<SourceTab>('gen')
  const [sources, setSources] = useState<Record<SourceTab, SourceItem[] | null>>({ gen: null, scene: null, asset: null, gallery: null })
  const [loadingSrc, setLoadingSrc] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [exporting, setExporting] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ mode: 'pan' | 'move' | 'resize'; id?: string; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number } | null>(null)

  const { items, pan, zoom } = board
  const patch = useCallback((next: Partial<BoardState>) => setBoard((b) => ({ ...b, ...next })), [])
  const setItems = useCallback((fn: (prev: CanvasItem[]) => CanvasItem[]) => setBoard((b) => ({ ...b, items: fn(b.items) })), [])

  // 自动存盘（切菜单 / 刷新都不丢）
  useEffect(() => {
    const t = window.setTimeout(() => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(board)) } catch { /* 配额满就放弃，画布不阻塞 */ }
    }, 400)
    return () => window.clearTimeout(t)
  }, [board])

  // 素材库按需加载（第一次打开某个 tab 才拉数据）
  const loadSource = useCallback(async (key: SourceTab) => {
    if (sources[key]) return
    setLoadingSrc(true)
    try {
      let list: SourceItem[] = []
      if (key === 'gen') {
        const vault = await loadVault()
        list = vault.map((g) => ({ key: `gen-${g.ts}-${g.image}`, url: referenceImageUrl(g.image), label: g.prompt || g.model || '生成图', from: '生成库' }))
      } else if (key === 'scene') {
        const lib = await loadSceneLibrary()
        list = lib.map((s) => ({ key: `scn-${s.id}`, url: referenceImageUrl(s.image), label: s.prop || s.prompt || '场景道具', from: s.project ? `场景道具库 · ${s.project}` : '场景道具库' }))
      } else if (key === 'asset') {
        const chars = await loadCharacters()
        list = chars
          .filter((c) => c.cover)
          .map((c) => ({ key: `chr-${c.id}`, url: referenceImageUrl(c.cover_thumb || c.cover || ''), label: c.name || '未命名角色', from: '人物资产库 · 锚点' }))
      } else {
        const merged = await loadMerged()
        const kinds = [['portrait', '人物'], ['costume', '服饰'], ['pose', '姿势'], ['expression', '表情']] as const
        list = kinds.flatMap(([k, name]) => merged.items[k]
          .filter((i) => !i.归档 && i.缩略图)
          .map((i) => ({ key: `lib-${k}-${i.key}`, url: referenceImageUrl(i.缩略图), label: i.名称 || name, from: `四库 · ${name}` })))
      }
      setSources((s) => ({ ...s, [key]: list }))
    } catch (e) {
      toast.error(`素材读取失败：${String((e as Error)?.message || e)}`)
    } finally {
      setLoadingSrc(false)
    }
  }, [sources])

  useEffect(() => {
    if (picking) void loadSource(tab)
  }, [picking, tab, loadSource])

  /** 把素材放进画布可视区中心（按自然比例缩放，最长边 520 画布单位） */
  const addItem = useCallback(async (src: SourceItem) => {
    const { w, h } = await imageSize(src.url)
    const stage = stageRef.current
    const rect = stage?.getBoundingClientRect()
    const cx = rect ? (rect.width / 2 - pan.x) / zoom : 0
    const cy = rect ? (rect.height / 2 - pan.y) / zoom : 0
    const scale = Math.min(520 / w, 520 / h, 1)
    const iw = Math.round(w * scale)
    const ih = Math.round(h * scale)
    const z = Math.max(0, ...items.map((i) => i.z)) + 1
    const it: CanvasItem = { id: uid(), url: src.url, label: src.label, x: cx - iw / 2, y: cy - ih / 2, w: iw, h: ih, rot: 0, z }
    // 轻微错位，连续添加不会完全叠在一起
    it.x += (items.length % 5) * 24
    it.y += (items.length % 5) * 18
    setItems((prev) => [...prev, it])
    setSelected(it.id)
    toast.success(`已加入画布：${src.label.slice(0, 18)}`)
  }, [items, pan, zoom, setItems])

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    setBoard((b) => {
      const rect = stageRef.current?.getBoundingClientRect()
      const px = cx ?? (rect ? rect.width / 2 : 0)
      const py = cy ?? (rect ? rect.height / 2 : 0)
      const z2 = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, b.zoom * factor))
      const k = z2 / b.zoom
      return { ...b, zoom: z2, pan: { x: px - (px - b.pan.x) * k, y: py - (py - b.pan.y) * k } }
    })
  }, [])

  // 滚轮缩放（以指针为锚点）
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1
      zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // Delete 删除选中
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        setItems((prev) => prev.filter((i) => i.id !== selected))
        setSelected(null)
      }
      if (e.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, setItems])

  const onStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    setSelected(null)
    dragRef.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y, ow: 0, oh: 0 }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (d.mode === 'pan') {
      patch({ pan: { x: d.ox + dx, y: d.oy + dy } })
      return
    }
    if (!d.id) return
    if (d.mode === 'move') {
      setItems((prev) => prev.map((i) => (i.id === d.id ? { ...i, x: d.ox + dx / zoom, y: d.oy + dy / zoom } : i)))
    } else {
      const w = Math.max(40, d.ow + dx / zoom)
      const h = Math.max(40, d.oh + dy / zoom)
      setItems((prev) => prev.map((i) => (i.id === d.id ? { ...i, w, h } : i)))
    }
  }

  const endDrag = () => { dragRef.current = null }

  const startMove = (e: React.PointerEvent, it: CanvasItem) => {
    e.stopPropagation()
    setSelected(it.id)
    setItems((prev) => {
      const top = Math.max(0, ...prev.map((i) => i.z))
      return prev.map((i) => (i.id === it.id && i.z < top ? { ...i, z: top + 1 } : i))
    })
    dragRef.current = { mode: 'move', id: it.id, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w, oh: it.h }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const startResize = (e: React.PointerEvent, it: CanvasItem) => {
    e.stopPropagation()
    setSelected(it.id)
    dragRef.current = { mode: 'resize', id: it.id, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w, oh: it.h }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const selectedItem = items.find((i) => i.id === selected) || null

  const nudge = (field: 'rot' | 'z', delta: number) => {
    if (!selectedItem) return
    setItems((prev) => prev.map((i) => (i.id === selectedItem.id ? { ...i, [field]: (i[field] as number) + delta } : i)))
  }

  /** 导出：按所有素材的包围盒合成一张 PNG */
  const exportPng = async () => {
    if (items.length === 0) { toast.info('画布还是空的，先从图库加素材'); return }
    setExporting(true)
    try {
      // 旋转后的四角参与包围盒计算
      const corners = items.flatMap((it) => {
        const rad = (it.rot * Math.PI) / 180
        const cx = it.x + it.w / 2
        const cy = it.y + it.h / 2
        return [[-it.w / 2, -it.h / 2], [it.w / 2, -it.h / 2], [-it.w / 2, it.h / 2], [it.w / 2, it.h / 2]]
          .map(([dx, dy]) => [cx + dx * Math.cos(rad) - dy * Math.sin(rad), cy + dx * Math.sin(rad) + dy * Math.cos(rad)])
      })
      const minX = Math.min(...corners.map((c) => c[0]))
      const minY = Math.min(...corners.map((c) => c[1]))
      const maxX = Math.max(...corners.map((c) => c[0]))
      const maxY = Math.max(...corners.map((c) => c[1]))
      const pad = 24
      const W = Math.round(maxX - minX + pad * 2)
      const H = Math.round(maxY - minY + pad * 2)
      const cap = 4096
      const ratio = Math.min(1, cap / Math.max(W, H))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(W * ratio))
      canvas.height = Math.max(1, Math.round(H * ratio))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('画布不可用')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const ordered = [...items].sort((a, b) => a.z - b.z)
      for (const it of ordered) {
        const img = await new Promise<HTMLImageElement | null>((resolve) => {
          const im = new Image()
          im.crossOrigin = 'anonymous'
          im.onload = () => resolve(im)
          im.onerror = () => resolve(null)
          im.src = it.url
        })
        if (!img) continue
        ctx.save()
        ctx.scale(ratio, ratio)
        ctx.translate(it.x + it.w / 2 - minX + pad, it.y + it.h / 2 - minY + pad)
        ctx.rotate((it.rot * Math.PI) / 180)
        ctx.drawImage(img, -it.w / 2, -it.h / 2, it.w, it.h)
        ctx.restore()
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
      if (!blob) throw new Error('导出失败')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `综合画布-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}-${canvas.width}x${canvas.height}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 8000)
      toast.success(`已导出 ${canvas.width}×${canvas.height} 合成图`)
    } catch (e) {
      toast.error(`导出失败：${String((e as Error)?.message || e)}`)
    } finally {
      setExporting(false)
    }
  }

  const fitView = () => {
    if (items.length === 0) { setBoard((b) => ({ ...b, pan: { x: 0, y: 0 }, zoom: 1 })); return }
    const rect = stageRef.current?.getBoundingClientRect()
    const minX = Math.min(...items.map((i) => i.x))
    const minY = Math.min(...items.map((i) => i.y))
    const maxX = Math.max(...items.map((i) => i.x + i.w))
    const maxY = Math.max(...items.map((i) => i.y + i.h))
    const vw = rect?.width ?? 1200
    const vh = rect?.height ?? 700
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((vw - 80) / (maxX - minX), (vh - 80) / (maxY - minY))))
    setBoard((b) => ({ ...b, zoom: z, pan: { x: (vw - (maxX - minX) * z) / 2 - minX * z, y: (vh - (maxY - minY) * z) / 2 - minY * z } }))
  }

  const tabItems = useMemo(() => sources[tab], [sources, tab])

  return (
    <div className="flex h-[calc(100dvh-var(--app-header-h,68px)-1.5rem)] min-h-[560px] flex-col gap-2">
      {/* 工具条 */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-border/50 bg-background/70 px-2 py-1.5">
        <span className="mr-1 flex items-center gap-1.5 font-mono text-[10px] tracking-[0.16em] text-muted-foreground"><FrameIcon className="size-3.5" />CANVAS</span>
        <Button size="sm" className="h-7 px-2 text-[11px]" onClick={() => setPicking(true)}><PlusIcon className="size-3.5" />添加素材</Button>
        <span className="mx-1 h-4 w-px bg-border" />
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => zoomAt(1 / 1.2)}><ZoomOutIcon className="size-3.5" /></Button>
        <span className="min-w-12 text-center font-mono text-[11px] text-muted-foreground">{Math.round(zoom * 100)}%</span>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => zoomAt(1.2)}><ZoomInIcon className="size-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={fitView}>适应画布</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setBoard((b) => ({ ...b, pan: { x: 0, y: 0 }, zoom: 1 }))}>100%</Button>
        <span className="mx-1 h-4 w-px bg-border" />
        {selectedItem ? (
          <>
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => nudge('rot', -5)}><RotateCcwIcon className="size-3.5" />-5°</Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => nudge('rot', 5)}><RotateCwIcon className="size-3.5" />+5°</Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => { setItems((p) => p.filter((i) => i.id !== selected)); setSelected(null) }}><Trash2Icon className="size-3.5" />删除</Button>
          </>
        ) : (
          <span className="text-[11px] text-muted-foreground">点选素材可旋转 / 删除 · 空白处拖动平移 · 滚轮缩放 · Delete 删除</span>
        )}
        <span className="mx-1 h-4 w-px bg-border" />
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={exporting} onClick={() => void exportPng()}><DownloadIcon className="size-3.5" />{exporting ? '导出中…' : '导出合成图'}</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => { if (window.confirm(`清空画布上 ${items.length} 块素材？（不可撤销）`)) { setItems(() => []); setSelected(null); } }}><Trash2Icon className="size-3.5" />清空画布</Button>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{items.length} 块素材</span>
      </div>

      {/* 无限画布 */}
      <div
        ref={stageRef}
        onPointerDown={onStagePointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative flex-1 cursor-grab overflow-hidden rounded-[2px] border border-border/60 bg-[radial-gradient(circle_at_1px_1px,rgba(120,120,120,0.28)_1px,transparent_0)] [background-size:22px_22px] active:cursor-grabbing"
      >
        <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          {items.map((it) => (
            <div
              key={it.id}
              onPointerDown={(e) => startMove(e, it)}
              className={`absolute select-none ${selected === it.id ? 'ring-2 ring-primary' : 'ring-1 ring-border/50'}`}
              style={{ left: it.x, top: it.y, width: it.w, height: it.h, zIndex: it.z, transform: `rotate(${it.rot}deg)` }}
            >
              <img src={it.url} alt={it.label} draggable={false} className="pointer-events-none h-full w-full object-fill" />
              {selected === it.id && (
                <>
                  <div onPointerDown={(e) => startResize(e, it)} className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-primary" />
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => { setPreviewUrl(it.url) }}
                    className="absolute -top-2.5 -left-2.5 rounded-sm bg-primary px-1 font-mono text-[9px] leading-4 text-primary-foreground"
                    title="看大图"
                  >看</button>
                </>
              )}
            </div>
          ))}
        </div>
        {items.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
            <FrameIcon className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">这是一张无限画布</p>
            <p className="max-w-md text-xs text-muted-foreground">点「添加素材」从生成库 / 场景道具库 / 人物资产库 / 四库取图；拖动移动、右下角改尺寸、空白处平移、滚轮缩放，摆好后导出合成图。画布自动存盘，切菜单不会丢。</p>
          </div>
        )}
      </div>

      {/* 素材抽屉 */}
      {picking && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" onClick={() => setPicking(false)}>
          <div className="flex h-[82dvh] w-full max-w-5xl flex-col rounded-[2px] bg-background shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
              <h3 className="mr-auto text-sm font-semibold">从图库取素材</h3>
              <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setPicking(false)}><XIcon className="size-4" /></Button>
            </div>
            <div className="flex flex-wrap gap-1 border-b border-border/60 px-3 py-2">
              {TABS.map((t) => (
                <button key={t.key} type="button" onClick={() => setTab(t.key)}
                  className={`rounded-[1px] px-2.5 py-1 font-mono text-[11px] tracking-[0.04em] ${tab === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                  {t.name}
                </button>
              ))}
              <span className="ml-2 self-center text-[11px] text-muted-foreground">{TABS.find((t) => t.key === tab)?.hint}</span>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {loadingSrc || tabItems === null ? (
                <Skeleton className="h-full min-h-40 rounded-[2px]" />
              ) : tabItems.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">这个库里还没有图。</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {tabItems.map((s) => (
                    <button key={s.key} type="button" onClick={() => void addItem(s)}
                      className="group overflow-hidden rounded-[1px] border border-border/50 text-left transition hover:-translate-y-0.5 hover:shadow-md">
                      <img src={s.url} alt={s.label} loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                      <div className="p-1">
                        <div className="truncate text-[10px] font-medium">{s.label}</div>
                        <div className="truncate text-[9px] text-muted-foreground">{s.from}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ImageViewer open={!!previewUrl} onOpenChange={(v) => { if (!v) setPreviewUrl('') }} imageUrl={previewUrl} title="素材大图" />
    </div>
  )
}
