import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { DownloadIcon, EyeIcon, FilmIcon, FrameIcon, Link2Icon, PlusIcon, RotateCcwIcon, RotateCwIcon, Trash2Icon, TypeIcon, XIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ImageViewer } from '@/components/common/ImageViewer'
import { toast } from '@/lib/notifications'
import { addGen, loadVault } from '@/lib/genVault'
import { loadSceneLibrary } from '@/lib/sceneLib'
import { loadCharacters } from '@/lib/characterAssets'
import { loadMerged } from '@/lib/merged'
import { referenceImageUrl } from '@/lib/recipeImages'
import { useStudio } from '@/store/studioStore'
import { VIDEO_META, VIDEO_PROVIDER_IDS, addVideoRecord, generateVideo, loadVideoRecords, removeVideoRecord, type VideoRecord, type VideoResult } from '@/lib/videoGen'
import { compileCanvasScene, describeScene } from '@/lib/canvasScript'
import { readBoardToPrompt, planBoardFromCanvas, visionPlanLabel, type BoardPlan } from '@/lib/boardReader'
import { runCanvasPlan, type PipelineStepResult } from '@/lib/canvasPipeline'

export const Route = createFileRoute('/canvas-studio')({
  staticData: { title: '综合画布合成台' },
  component: CanvasStudio,
})

/** 画布上的一块元素：图片或文字框（坐标是画布坐标系，与缩放无关） */
interface CanvasNode {
  id: string
  kind: 'image' | 'text'
  url: string
  text: string
  fontSize: number
  color: string
  label: string
  x: number
  y: number
  w: number
  h: number
  rot: number
  z: number
}

/** 元素之间的连接线（箭头）；label 可选，双击线可改 */
interface CanvasLink {
  id: string
  from: string
  to: string
  label?: string
}

interface BoardState {
  items: CanvasNode[]
  links: CanvasLink[]
  pan: { x: number; y: number }
  zoom: number
}

const STORE_KEY = 'aigen_canvas_board_v1'
const MIN_ZOOM = 0.08
const MAX_ZOOM = 4

/** 素材来源：各图库统一成这个形状，供抽屉列表渲染（thumb 用于列表，url 用于画布与导出） */
interface SourceItem {
  key: string
  url: string
  thumb: string
  label: string
  from: string
}

type SourceTab = 'gen' | 'scene' | 'asset' | 'portrait' | 'costume' | 'pose' | 'expression'

const TABS: { key: SourceTab; name: string; hint: string }[] = [
  { key: 'gen', name: '生成记录', hint: '所有生成过的图（含已从工作区删掉的存档）' },
  { key: 'scene', name: '场景道具库', hint: '存盘的场景 / 道具合成图，按项目分组' },
  { key: 'asset', name: '人物资产库', hint: '角色锚点图（形象探索选定）' },
  { key: 'portrait', name: '人物原图', hint: '四库 · 人物（发型 / 面容参考）' },
  { key: 'costume', name: '服饰', hint: '四库 · 服饰（服装参考）' },
  { key: 'pose', name: '姿势', hint: '四库 · 姿势（动作参考）' },
  { key: 'expression', name: '表情', hint: '四库 · 表情（情绪参考）' },
]

const EMPTY_SOURCES: Record<SourceTab, SourceItem[] | null> = {
  gen: null, scene: null, asset: null, portrait: null, costume: null, pose: null, expression: null,
}

function uid() {
  return `cv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** 老数据没有 kind / links，读盘时补齐 */
function normalizeNode(raw: Partial<CanvasNode> & { url?: string }): CanvasNode {
  return {
    id: raw.id || uid(),
    kind: raw.kind === 'text' ? 'text' : 'image',
    url: raw.url || '',
    text: raw.text || '',
    fontSize: raw.fontSize || 28,
    color: raw.color || '#1a1a1a',
    label: raw.label || '',
    x: raw.x ?? 0,
    y: raw.y ?? 0,
    w: raw.w ?? 320,
    h: raw.h ?? 320,
    rot: raw.rot ?? 0,
    z: raw.z ?? 1,
  }
}

function loadBoard(): BoardState {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) throw new Error('empty')
    const p = JSON.parse(raw) as Partial<BoardState>
    return {
      items: Array.isArray(p.items) ? p.items.map((i) => normalizeNode(i as Partial<CanvasNode>)) : [],
      links: Array.isArray(p.links) ? p.links.filter((l) => l && l.from && l.to) : [],
      pan: p.pan && typeof p.pan.x === 'number' ? p.pan : { x: 0, y: 0 },
      zoom: typeof p.zoom === 'number' ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, p.zoom)) : 1,
    }
  } catch {
    return { items: [], links: [], pan: { x: 0, y: 0 }, zoom: 1 }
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

function nodeCenter(n: CanvasNode) {
  return { x: n.x + n.w / 2, y: n.y + n.h / 2 }
}

/** 从 a 的中心朝 b 的方向，落在 a 的矩形边框上的点 */
function edgePoint(a: CanvasNode, b: CanvasNode) {
  const c = nodeCenter(a)
  const t = nodeCenter(b)
  const dx = t.x - c.x
  const dy = t.y - c.y
  if (dx === 0 && dy === 0) return c
  const sx = dx === 0 ? Number.POSITIVE_INFINITY : a.w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Number.POSITIVE_INFINITY : a.h / 2 / Math.abs(dy)
  const s = Math.min(sx, sy)
  return { x: c.x + dx * s, y: c.y + dy * s }
}

/** 从 a 的中心朝任意点，落在 a 边框上的点（拉临时线用） */
function edgeToward(a: CanvasNode, p: { x: number; y: number }) {
  const c = nodeCenter(a)
  const dx = p.x - c.x
  const dy = p.y - c.y
  if (dx === 0 && dy === 0) return c
  const sx = dx === 0 ? Number.POSITIVE_INFINITY : a.w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Number.POSITIVE_INFINITY : a.h / 2 / Math.abs(dy)
  const s = Math.min(sx, sy)
  return { x: c.x + dx * s, y: c.y + dy * s }
}

/** 按字符折行（导出文字框用，中文按字断行即可） */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!para) { out.push(''); continue }
    let line = ''
    for (const ch of para) {
      const next = line + ch
      if (ctx.measureText(next).width > maxWidth && line) {
        out.push(line)
        line = ch
      } else {
        line = next
      }
    }
    if (line) out.push(line)
  }
  return out
}

function CanvasStudio() {
  const [board, setBoard] = useState<BoardState>(() => loadBoard())
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  /** 正在拉一条新连线：from = 起点元素，x/y = 指针的画布坐标 */
  const [linking, setLinking] = useState<{ from: string; x: number; y: number } | null>(null)
  /** 已选中的连线，可删可拖端点改接 */
  const [linkSel, setLinkSel] = useState<string | null>(null)
  /** 正在拖某条连线的端点（重接另一头） */
  const [linkDrag, setLinkDrag] = useState<{ id: string; end: 'from' | 'to'; x: number; y: number } | null>(null)
  /** 连线模式：打开后从任意元素拖到另一个元素即成一条箭头 */
  const [linkMode, setLinkMode] = useState(false)
  const [picking, setPicking] = useState(false)
  const [tab, setTab] = useState<SourceTab>('gen')
  const [sources, setSources] = useState<Record<SourceTab, SourceItem[] | null>>(EMPTY_SOURCES)
  const [loadingSrc, setLoadingSrc] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  /** 即将发给模型的首帧（点「预览首帧」可核对） */
  const [frameUrl, setFrameUrl] = useState('')
  /** 合成首帧时没画进去的素材（跨域等原因） */
  const [missedImgs, setMissedImgs] = useState<string[]>([])
  const [exporting, setExporting] = useState(false)
  /** 生成视频弹窗 */
  const { apiConfig, updateApiConfig } = useStudio()
  const [vidOpen, setVidOpen] = useState(false)
  const [vidPrompt, setVidPrompt] = useState('')
  const [vidDuration, setVidDuration] = useState(5)
  const [vidRatio, setVidRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9')
  const [vidBusy, setVidBusy] = useState(false)
  const [vidProgress, setVidProgress] = useState('')
  const [vidResult, setVidResult] = useState<VideoResult | null>(null)
  const [vidRecords, setVidRecords] = useState<VideoRecord[]>(() => loadVideoRecords())
  /** 「按画布编译」的结果说明：几镜、按什么顺序、几段全局设定 */
  const [scriptHint, setScriptHint] = useState('')
  /** 编译出的逐镜头说明（弹窗里给人核对用） */
  const [scriptLines, setScriptLines] = useState<string[]>([])
  /** 画板用途：ref = 只当参考（多模态读板 → 一句场景描述，首帧用主图）；frame = 直接当首帧 */
  const [boardUse, setBoardUse] = useState<'ref' | 'frame'>('ref')
  const [reading, setReading] = useState(false)
  /** 画布编排计划（读板得到的步骤链：合成静帧 → 再生成视频） */
  const [plan, setPlan] = useState<BoardPlan | null>(null)
  const [planModel, setPlanModel] = useState('')
  const [planBusy, setPlanBusy] = useState(false)
  const [runBusy, setRunBusy] = useState(false)
  const [runSteps, setRunSteps] = useState<PipelineStepResult[]>([])
  const [runText, setRunText] = useState('')
  const [pipelineVideo, setPipelineVideo] = useState('')
  /** 导出前的合成图预览（预览确认后再下载） */
  const [exportPreview, setExportPreview] = useState<{ url: string; w: number; h: number; name: string; bytes: number } | null>(null)
  const [exportZoom, setExportZoom] = useState('')

  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ mode: 'pan' | 'move' | 'resize'; id?: string; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number } | null>(null)

  const { items, links, pan, zoom } = board
  const patch = useCallback((next: Partial<BoardState>) => setBoard((b) => ({ ...b, ...next })), [])
  const setItems = useCallback((fn: (prev: CanvasNode[]) => CanvasNode[]) => setBoard((b) => ({ ...b, items: fn(b.items) })), [])
  const setLinks = useCallback((fn: (prev: CanvasLink[]) => CanvasLink[]) => setBoard((b) => ({ ...b, links: fn(b.links) })), [])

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
        list = vault.map((g) => ({
          key: `gen-${g.ts}-${g.image}`,
          url: referenceImageUrl(g.image),
          thumb: referenceImageUrl(g.thumb || g.image),
          label: g.prompt || g.model || '生成图',
          from: '生成记录',
        }))
      } else if (key === 'scene') {
        const lib = await loadSceneLibrary()
        list = lib.map((s) => ({
          key: `scn-${s.id}`,
          url: referenceImageUrl(s.image),
          thumb: referenceImageUrl(s.thumb || s.image),
          label: s.prop || s.prompt || '场景道具',
          from: s.project ? `场景道具库 · ${s.project}` : '场景道具库',
        }))
      } else if (key === 'asset') {
        const chars = await loadCharacters()
        list = chars
          .filter((c) => c.cover)
          .map((c) => ({
            key: `chr-${c.id}`,
            url: referenceImageUrl(c.cover || ''),
            thumb: referenceImageUrl(c.cover_thumb || c.cover || ''),
            label: c.name || '未命名角色',
            from: '人物资产库 · 锚点',
          }))
      } else {
        // 四库各成一栏，不再合并
        const merged = await loadMerged()
        const nameOf: Record<string, string> = { portrait: '人物', costume: '服饰', pose: '姿势', expression: '表情' }
        list = merged.items[key]
          .filter((i) => !i.归档 && i.缩略图)
          .map((i) => ({
            key: `lib-${key}-${i.key}`,
            url: referenceImageUrl(i.原图 || i.缩略图),
            thumb: referenceImageUrl(i.缩略图),
            label: i.名称 || nameOf[key],
            from: `四库 · ${nameOf[key]}`,
          }))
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
    const it: CanvasNode = {
      id: uid(), kind: 'image', url: src.url, text: '', fontSize: 28, color: '#1a1a1a',
      label: src.label, x: cx - iw / 2, y: cy - ih / 2, w: iw, h: ih, rot: 0, z,
    }
    // 轻微错位，连续添加不会完全叠在一起
    it.x += (items.length % 5) * 24
    it.y += (items.length % 5) * 18
    setItems((prev) => [...prev, it])
    setSelected(it.id)
    toast.success(`已加入画布：${src.label.slice(0, 18)}`)
  }, [items, pan, zoom, setItems])

  /** 加一个文字框（就地可编辑） */
  const addText = useCallback(() => {
    const stage = stageRef.current
    const rect = stage?.getBoundingClientRect()
    const cx = rect ? (rect.width / 2 - pan.x) / zoom : 0
    const cy = rect ? (rect.height / 2 - pan.y) / zoom : 0
    const z = Math.max(0, ...items.map((i) => i.z)) + 1
    const w = 360
    const h = 96
    const it: CanvasNode = {
      id: uid(), kind: 'text', url: '', text: '双击改文字', fontSize: 28, color: '#1a1a1a',
      label: '文字', x: cx - w / 2, y: cy - h / 2, w, h, rot: 0, z,
    }
    setItems((prev) => [...prev, it])
    setSelected(it.id)
    setEditing(it.id)
  }, [items, pan, zoom, setItems])

  const patchNode = useCallback((id: string, next: Partial<CanvasNode>) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...next } : i)))
  }, [setItems])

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

  // Delete 删除选中 / Esc 取消
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSelected(null); setLinking(null); setEditing(null); setLinkSel(null); setLinkDrag(null); return }
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      // 选中连线时，Delete 删线
      if (linkSel && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        setLinks((prev) => prev.filter((l) => l.id !== linkSel))
        setLinkSel(null)
        return
      }
      if (!selected) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        setItems((prev) => prev.filter((i) => i.id !== selected))
        setLinks((prev) => prev.filter((l) => l.from !== selected && l.to !== selected))
        setSelected(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, setItems, setLinks])

  const onStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    setSelected(null)
    setLinking(null)
    setLinkSel(null)
    dragRef.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y, ow: 0, oh: 0 }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    // 正在拉新连线 / 拖某条线的端点：临时线跟着指针走
    if (linking) {
      const p = toCanvas(e.clientX, e.clientY)
      setLinking({ ...linking, x: p.x, y: p.y })
      return
    }
    if (linkDrag) {
      const p = toCanvas(e.clientX, e.clientY)
      setLinkDrag({ ...linkDrag, x: p.x, y: p.y })
      return
    }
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

  const endDrag = (e?: React.PointerEvent) => {
    if (linking) {
      const p = e ? toCanvas(e.clientX, e.clientY) : { x: linking.x, y: linking.y }
      const target = nodeAt(p)
      if (target && target.id !== linking.from) commitLink(linking.from, target.id)
      setLinking(null)
    }
    if (linkDrag) {
      const p = e ? toCanvas(e.clientX, e.clientY) : { x: linkDrag.x, y: linkDrag.y }
      const target = nodeAt(p)
      const l = links.find((x) => x.id === linkDrag.id)
      if (target && l) {
        const nextFrom = linkDrag.end === 'from' ? target.id : l.from
        const nextTo = linkDrag.end === 'to' ? target.id : l.to
        if (nextFrom !== nextTo) {
          setLinks((prev) => prev.map((x) => (x.id === linkDrag.id ? { ...x, from: nextFrom, to: nextTo } : x)))
          toast.success('连线已改接')
        }
      }
      setLinkDrag(null)
    }
    dragRef.current = null
  }

  /** 客户端坐标 → 画布坐标 */
  const toCanvas = useCallback((clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom }
  }, [pan, zoom])

  /** 画布坐标落在哪个元素上（含旋转，后加的在上层优先） */
  const nodeAt = useCallback((pt: { x: number; y: number }) => {
    const ordered = [...items].sort((a, b) => b.z - a.z)
    for (const it of ordered) {
      const cx = it.x + it.w / 2
      const cy = it.y + it.h / 2
      const rad = (-it.rot * Math.PI) / 180
      const dx = pt.x - cx
      const dy = pt.y - cy
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad)
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad)
      if (Math.abs(lx) <= it.w / 2 && Math.abs(ly) <= it.h / 2) return it
    }
    return null
  }, [items])

  /** 落一条线；两端相同或已存在则不重复 */
  const commitLink = useCallback((from: string, to: string) => {
    if (!from || !to || from === to) return false
    if (links.some((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from))) {
      toast.info('这两块已经连过了')
      return false
    }
    setLinks((prev) => [...prev, { id: uid(), from, to }])
    toast.success('已连线')
    return true
  }, [links, setLinks])

  const startMove = (e: React.PointerEvent, it: CanvasNode) => {
    e.stopPropagation()
    if (editing === it.id) return
    // 连线模式：从这块拖出去，松手落在哪块就连到哪块
    if (linkMode) {
      const p = toCanvas(e.clientX, e.clientY)
      setLinking({ from: it.id, x: p.x, y: p.y })
      setSelected(it.id)
      return
    }
    setSelected(it.id)
    setLinkSel(null)
    setItems((prev) => {
      const top = Math.max(0, ...prev.map((i) => i.z))
      return prev.map((i) => (i.id === it.id && i.z < top ? { ...i, z: top + 1 } : i))
    })
    dragRef.current = { mode: 'move', id: it.id, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, ow: it.w, oh: it.h }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const startResize = (e: React.PointerEvent, it: CanvasNode) => {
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

  const byId = useMemo(() => {
    const m = new Map<string, CanvasNode>()
    for (const it of items) m.set(it.id, it)
    return m
  }, [items])

  /**
   * 把画布合成成一张 canvas（导出与「生成视频」首帧共用）。
   * frame 给了就只取这一块，否则取整张画布的外接框（视频首帧一直用整张画布）。
   */
  const composeCanvas = async (cap = 4096, frame?: { x: number; y: number; w: number; h: number }): Promise<HTMLCanvasElement> => {
    if (items.length === 0) throw new Error('画布还是空的，先从图库加素材')
    const corners = items.flatMap((it) => {
      const rad = (it.rot * Math.PI) / 180
      const cx = it.x + it.w / 2
      const cy = it.y + it.h / 2
      return [[-it.w / 2, -it.h / 2], [it.w / 2, -it.h / 2], [-it.w / 2, it.h / 2], [it.w / 2, it.h / 2]]
        .map(([dx, dy]) => [cx + dx * Math.cos(rad) - dy * Math.sin(rad), cy + dx * Math.sin(rad) + dy * Math.cos(rad)])
    })
    const minX = frame ? frame.x : Math.min(...corners.map((c) => c[0]))
    const minY = frame ? frame.y : Math.min(...corners.map((c) => c[1]))
    const maxX = frame ? frame.x + frame.w : Math.max(...corners.map((c) => c[0]))
    const maxY = frame ? frame.y + frame.h : Math.max(...corners.map((c) => c[1]))
    const pad = frame ? 0 : 24
    const missed: string[] = []
    const W = Math.round(maxX - minX + pad * 2)
    const H = Math.round(maxY - minY + pad * 2)
    const ratio = Math.min(1, cap / Math.max(W, H))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(W * ratio))
    canvas.height = Math.max(1, Math.round(H * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('画布不可用')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const ordered = [...items].sort((a, b) => a.z - b.z)

    ctx.scale(ratio, ratio)
    ctx.translate(-minX + pad, -minY + pad)
    ctx.strokeStyle = '#2f6fed'
    ctx.fillStyle = '#2f6fed'
    ctx.lineWidth = 3
    for (const l of links) {
      const a = byId.get(l.from)
      const b = byId.get(l.to)
      if (!a || !b) continue
      const p1 = edgePoint(a, b)
      const p2 = edgePoint(b, a)
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.lineTo(p2.x, p2.y)
      ctx.stroke()
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x)
      const head = 14
      ctx.beginPath()
      ctx.moveTo(p2.x, p2.y)
      ctx.lineTo(p2.x - head * Math.cos(ang - 0.4), p2.y - head * Math.sin(ang - 0.4))
      ctx.lineTo(p2.x - head * Math.cos(ang + 0.4), p2.y - head * Math.sin(ang + 0.4))
      ctx.closePath()
      ctx.fill()
    }

    for (const it of ordered) {
      ctx.save()
      ctx.translate(it.x + it.w / 2, it.y + it.h / 2)
      ctx.rotate((it.rot * Math.PI) / 180)
      if (it.kind === 'text') {
        ctx.fillStyle = it.color
        ctx.font = `${it.fontSize}px "Noto Sans SC", "PingFang SC", system-ui, sans-serif`
        ctx.textBaseline = 'top'
        const lines = wrapText(ctx, it.text, it.w)
        const lh = it.fontSize * 1.35
        lines.forEach((line, i) => {
          if ((i + 1) * lh > it.h + it.fontSize) return
          ctx.fillText(line, -it.w / 2, -it.h / 2 + i * lh)
        })
      } else {
        const img = await new Promise<HTMLImageElement | null>((resolve) => {
          const im = new Image()
          im.crossOrigin = 'anonymous'
          im.onload = () => resolve(im)
          im.onerror = () => resolve(null)
          im.src = it.url
        })
        if (img) ctx.drawImage(img, -it.w / 2, -it.h / 2, it.w, it.h)
        else missed.push(it.label || it.url.slice(0, 48))
      }
      ctx.restore()
    }
    setMissedImgs(missed)
    return canvas
  }

  /** 导出：先合成 → 弹预览确认 → 再真正下载（用户要求「预览再导出」） */
  const exportPng = async () => {
    setExporting(true)
    try {
      const canvas = await composeCanvas(4096)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
      if (!blob) throw new Error('导出失败')
      const url = URL.createObjectURL(blob)
      const name = `综合画布-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}-${canvas.width}x${canvas.height}.png`
      setExportPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url)
        return { url, w: canvas.width, h: canvas.height, name, bytes: blob.size }
      })
    } catch (e) {
      toast.error(`导出失败：${String((e as Error)?.message || e)}`)
    } finally {
      setExporting(false)
    }
  }

  /** 预览确认后真正下载 */
  const downloadPreview = () => {
    const p = exportPreview
    if (!p) return
    const a = document.createElement('a')
    a.href = p.url
    a.download = p.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    toast.success(`已导出 ${p.w}×${p.h} 合成图`)
    closeExportPreview()
  }

  const closeExportPreview = () => {
    setExportPreview((prev) => {
      if (prev) window.setTimeout(() => URL.revokeObjectURL(prev.url), 500)
      return null
    })
  }

  /** 参考模式用的首帧：画布上面积最大的那张图（含落在它框里的文字） */
  const subjectFrame = () => {
    const imgs = items.filter((i) => i.kind === 'image')
    if (imgs.length === 0) return undefined
    const host = [...imgs].sort((a, b) => b.w * b.h - a.w * a.h)[0]
    const inFrame = items.filter((i) => {
      if (i.kind !== 'text') return false
      const tx = i.x + i.w / 2
      const ty = i.y + i.h / 2
      return tx >= host.x && tx <= host.x + host.w && ty >= host.y && ty <= host.y + host.h
    })
    const x0 = Math.min(host.x, ...inFrame.map((i) => i.x))
    const y0 = Math.min(host.y, ...inFrame.map((i) => i.y))
    const x1 = Math.max(host.x + host.w, ...inFrame.map((i) => i.x + i.w))
    const y1 = Math.max(host.y + host.h, ...inFrame.map((i) => i.y + i.h))
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }

  /** 让多模态模型读画板：板当参考，产出一段真实场景描述，写进提示词 */
  const readBoard = async () => {
    if (items.length === 0) { toast.info('画布还是空的'); return }
    setReading(true)
    try {
      const c = await composeCanvas(1920)
      const img = c.toDataURL('image/jpeg', 0.92)
      const s = compileCanvasScene(items, links)
      const brief = [
        s.parts.length
          ? `素材：${s.parts.map((p) => `${p.where}「${p.name}」${p.desc ? `（${p.desc}）` : ''}`).join('；')}`
          : '',
        s.relations.length ? `关系：${s.relations.map((r) => `「${r.from}」→「${r.to}」=${r.label}`).join('；')}` : '',
        s.globals.length ? `整体设定：${s.globals.join('；')}` : '',
      ].filter(Boolean).join('\n')
      const out = await readBoardToPrompt({ image: img, brief: brief || '（用户只放了一张图，没有额外标注）', config: apiConfig })
      setVidPrompt(out.text)
      toast.success(`已读板（${out.model}）：提示词已换成一段真实场景描述，可再手改`)
    } catch (e) {
      toast.error(String((e as Error)?.message || e), { duration: 9000 })
    } finally {
      setReading(false)
    }
  }

  /** 画布清单（给读板模型看）：图片节点编号 img1/img2…、文字指令、箭头、左右顺序 */
  const buildPlanBrief = useCallback(() => {
    const imgs = items.filter((i) => i.kind === 'image')
    const urls: Record<string, string> = {}
    const idToAlias: Record<string, string> = {}
    imgs.forEach((it, i) => {
      const a = `img${i + 1}`
      urls[a] = it.url
      idToAlias[it.id] = a
    })
    const lines: string[] = []
    imgs.forEach((it, i) => {
      lines.push(`img${i + 1} = 素材图${it.label ? `（${it.label}）` : ''}，画布上 ${Math.round(it.w)}×${Math.round(it.h)}`)
    })
    items
      .filter((i) => i.kind === 'text')
      .forEach((t) => {
        const out = links.filter((l) => l.from === t.id).map((l) => idToAlias[l.to]).filter(Boolean)
        const inn = links.filter((l) => l.to === t.id).map((l) => idToAlias[l.from]).filter(Boolean)
        lines.push(`文字「${String(t.text || '').replace(/\n/g, ' ')}」 —— 指向 ${out.join('、') || '（无）'}；被 ${inn.join('、') || '（无）'} 指向`)
      })
    links
      .filter((l) => l.label && idToAlias[l.from] && idToAlias[l.to])
      .forEach((l) => lines.push(`箭头 ${idToAlias[l.from]} → ${idToAlias[l.to]}：${l.label}`))
    if (imgs.length) {
      lines.push(`从左到右顺序：${[...imgs].sort((a, b) => a.x - b.x).map((it) => idToAlias[it.id]).join(' → ')}`)
    }
    return { brief: lines.join('\n'), urls }
  }, [items, links])

  /** 读画布 → 得到可执行步骤链（合成静帧 → 生成视频），而不是一句场景描述 */
  const makePlan = async () => {
    if (!items.some((i) => i.kind === 'image')) { toast.info('画布上还没有图片素材'); return }
    setPlanBusy(true)
    try {
      const c = await composeCanvas(1920)
      const img = c.toDataURL('image/jpeg', 0.92)
      const { brief } = buildPlanBrief()
      const out = await planBoardFromCanvas({ image: img, brief, config: apiConfig })
      setPlan(out.plan)
      setPlanModel(out.model)
      setRunSteps([])
      setPipelineVideo('')
      toast.success(`已出计划（${out.model}）：${out.plan.steps.length} 步`)
    } catch (e) {
      toast.error(String((e as Error)?.message || e), { duration: 9000 })
    } finally {
      setPlanBusy(false)
    }
  }

  /** 执行计划：逐步合成 → 最后一步出视频 */
  const runPlan = async () => {
    if (!plan) return
    const { urls } = buildPlanBrief()
    setRunBusy(true)
    setRunSteps([])
    setPipelineVideo('')
    setRunText('')
    try {
      const out = await runCanvasPlan({
        plan,
        nodeUrls: urls,
        config: apiConfig,
        onStep: (r) => {
          setRunSteps((prev) => [...prev, r])
          // 画布编排出的每一张静帧也进「图片生成记录」（纯日志，删卡片不删记录）
          if (r.kind === 'image' && r.url) {
            void addGen({
              image: r.url,
              prompt: r.prompt,
              provider: 'canvas',
              model: r.model || 'pipeline',
              studio: 'canvas',
              kind: 'canvas',
            })
          }
        },
        onProgress: (t) => setRunText(t),
      })
      if (out.videoUrl) {
        setPipelineVideo(out.videoUrl)
        const first = out.steps.find((s) => s.kind === 'image')?.url || ''
        addVideoRecord({
          url: out.videoUrl,
          thumb: first,
          prompt: out.steps.map((s) => s.prompt).join(' → '),
          provider: apiConfig.videoModel.active,
          model: planModel,
        })
        setVidRecords(loadVideoRecords())
        toast.success('已生成视频')
      } else {
        toast.success('已按画布合成完成')
      }
    } catch (e) {
      toast.error(String((e as Error)?.message || e), { duration: 9000 })
    } finally {
      setRunBusy(false)
      setRunText('')
    }
  }


  /** 预览真正要发给模型的首帧（按 boardUse：参考模式=主图，首帧模式=整张画布） */
  const previewFrame = async () => {
    try {
      const c = await composeCanvas(1920, boardUse === 'ref' ? subjectFrame() : undefined)
      setFrameUrl(c.toDataURL('image/jpeg', 0.92))
    } catch (e) {
      toast.error(`合成首帧失败：${String((e as Error)?.message || e)}`)
    }
  }

  /** 把画布上的图 / 文字 / 箭头读成一张场景描述，并写成一段提示词 */
  const compileScript = useCallback(
    (apply: boolean) => {
      const s = compileCanvasScene(items, links)
      setScriptHint(items.length ? describeScene(s) : '')
      setScriptLines([
        ...s.parts.map(
          (p) => `「${p.name}」${p.where}${p.desc ? `：${p.desc}` : '（没有配文字）'}`,
        ),
        ...s.relations.map((r) => `关系：「${r.from}」→「${r.to}」= ${r.label}`),
        ...s.globals.map((g) => `全局设定：${g}`),
      ])
      if (apply) setVidPrompt(s.prompt)
      return s
    },
    [items, links],
  )

  /** 打开弹窗时自动读一次画布（提示词还空着才覆盖，改过的不动） */
  useEffect(() => {
    if (!vidOpen || items.length === 0) return
    const s = compileCanvasScene(items, links)
    setScriptHint(describeScene(s))
    setScriptLines([
      ...s.parts.map((p) => `「${p.name}」${p.where}${p.desc ? `：${p.desc}` : '（没有配文字）'}`),
      ...s.relations.map((r) => `关系：「${r.from}」→「${r.to}」= ${r.label}`),
      ...s.globals.map((g) => `全局设定：${g}`),
    ])
    setVidPrompt((prev) => (prev.trim() ? prev : s.prompt))
    // 只在打开弹窗那一刻读画布，之后用户怎么改画布都不覆盖输入框
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vidOpen])

  /** 用当前画布当首帧，调厂商视频模型生成一段视频 */
  const runVideo = async () => {
    if (items.length === 0) { toast.info('画布还是空的，先摆好素材再生成视频'); return }
    setVidBusy(true)
    setVidProgress('正在合成画布首帧…')
    setVidResult(null)
    try {
      // 首帧 = 整张画布（模型看到全部图与文字），提示词负责把版面与关系读给它听
      // 参考模式：首帧只用「主图」（面积最大的那张），画板其余素材交给提示词描述；
      // 首帧模式：整张画布
      const canvas = await composeCanvas(1920, boardUse === 'ref' ? subjectFrame() : undefined)
      if (missedImgs.length > 0) toast.info(`注意：${missedImgs.length} 张素材没画进首帧（跨域），模型看不到它们`)
      const first = canvas.toDataURL('image/jpeg', 0.92)
      const res = await generateVideo({
        config: apiConfig,
        provider: apiConfig.videoModel.active,
        prompt: vidPrompt,
        image: first,
        duration: vidDuration,
        ratio: vidRatio,
        onProgress: (t) => setVidProgress(t),
      })
      setVidResult(res)
      setVidRecords(addVideoRecord({
        url: res.url,
        provider: res.provider,
        model: res.model,
        prompt: vidPrompt,
        thumb: first.length < 120000 ? first : undefined,
      }))
      toast.success('视频生成完成，先下载保存（厂商链接会过期）')
      setVidProgress('')
    } catch (e) {
      const msg = String((e as Error)?.message || e)
      setVidProgress('')
      toast.error(msg.includes('已取消') ? '已取消生成' : `生成失败：${msg}`)
    } finally {
      setVidBusy(false)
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
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={addText}><TypeIcon className="size-3.5" />加文字框</Button>
        <Button
          size="sm"
          variant={linkMode ? 'default' : 'outline'}
          className="h-7 px-2 text-[11px]"
          title="打开后，从任意一块拖到另一块即可连线；也可以在任意一块上按住右边缘的小圆点拖出去"
          onClick={() => { setLinkMode((v) => !v); setLinking(null) }}
        ><Link2Icon className="size-3.5" />{linkMode ? '连线中…' : '连线'}</Button>
        {linkSel && (
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => {
            if (linkSel) setLinks((prev) => prev.filter((l) => l.id !== linkSel))
            setLinkSel(null)
          }}><Trash2Icon className="size-3.5" />删线</Button>
        )}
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
            {selectedItem.kind === 'text' && (
              <>
                <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => patchNode(selectedItem.id, { fontSize: Math.max(10, selectedItem.fontSize - 4) })}>字小</Button>
                <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => patchNode(selectedItem.id, { fontSize: Math.min(200, selectedItem.fontSize + 4) })}>字大</Button>
                <input
                  type="color"
                  value={selectedItem.color}
                  onChange={(e) => patchNode(selectedItem.id, { color: e.target.value })}
                  className="h-7 w-8 cursor-pointer rounded-[1px] border border-input bg-transparent"
                  title="文字颜色"
                />
              </>
            )}
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => {
              setItems((p) => p.filter((i) => i.id !== selected))
              setLinks((p) => p.filter((l) => l.from !== selected && l.to !== selected))
              setSelected(null)
            }}><Trash2Icon className="size-3.5" />删除</Button>
          </>
        ) : (
          <span className="text-[11px] text-muted-foreground">点选元素可旋转 / 删除 · 文字框双击改字 · 连线：选中元素后按住右侧蓝点拖到另一块，或开「连线」直接拖 · 点线可选中（拖两端改接、双击加说明、Delete 删）· 空白处拖动平移 · 滚轮缩放</span>
        )}
        <span className="mx-1 h-4 w-px bg-border" />
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={exporting} onClick={() => void exportPng()}><DownloadIcon className="size-3.5" />{exporting ? '导出中…' : '导出合成图'}</Button>
        <Button size="sm" variant="default" className="h-7 px-2 text-[11px]" onClick={() => setVidOpen(true)}><FilmIcon className="size-3.5" />生成视频</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => { if (window.confirm(`清空画布上 ${items.length} 块素材与 ${links.length} 条连线？（不可撤销）`)) { setItems(() => []); setLinks(() => []); setSelected(null); setEditing(null) } }}><Trash2Icon className="size-3.5" />清空画布</Button>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{items.length} 块素材 · {links.length} 条连线</span>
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
          {/* 连接线：画在元素下面 */}
          <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
            <defs>
              <marker id="cv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#2f6fed" />
              </marker>
            </defs>
            {links.map((l) => {
              const a = byId.get(l.from)
              const b = byId.get(l.to)
              if (!a || !b) return null
              const p1 = edgePoint(a, b)
              const p2 = edgePoint(b, a)
              const on = linkSel === l.id
              const mx = (p1.x + p2.x) / 2
              const my = (p1.y + p2.y) / 2
              return (
                <g key={l.id}>
                  <line
                    x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y}
                    stroke={on ? '#1d4ed8' : '#2f6fed'} strokeWidth={on ? 4 : 3} markerEnd="url(#cv-arrow)"
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => { e.stopPropagation(); setSelected(null); setLinkSel(l.id) }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      const next = window.prompt('给这条连线加个说明（留空则删除）', l.label || '')
                      if (next === null) return
                      setLinks((prev) => prev.map((x) => (x.id === l.id ? { ...x, label: next.trim() } : x)))
                    }}
                  />
                  {on && (
                    <>
                      <circle cx={p1.x} cy={p1.y} r={6} fill="#1d4ed8" stroke="#fff" strokeWidth={2}
                        className="pointer-events-auto cursor-move"
                        onPointerDown={(e) => { e.stopPropagation(); const p = toCanvas(e.clientX, e.clientY); setLinkDrag({ id: l.id, end: 'from', x: p.x, y: p.y }) }}
                      />
                      <circle cx={p2.x} cy={p2.y} r={6} fill="#1d4ed8" stroke="#fff" strokeWidth={2}
                        className="pointer-events-auto cursor-move"
                        onPointerDown={(e) => { e.stopPropagation(); const p = toCanvas(e.clientX, e.clientY); setLinkDrag({ id: l.id, end: 'to', x: p.x, y: p.y }) }}
                      />
                    </>
                  )}
                  {l.label ? (
                    <text x={mx} y={my - 6} textAnchor="middle" fontSize={14} fill="#1d4ed8"
                      className="pointer-events-none select-none" style={{ paintOrder: 'stroke', stroke: '#fff', strokeWidth: 4 }}>
                      {l.label}
                    </text>
                  ) : null}
                </g>
              )
            })}
            {/* 正在拉的临时连线 */}
            {linking && byId.get(linking.from) && (() => {
              const a = byId.get(linking.from)!
              const p1 = edgeToward(a, { x: linking.x, y: linking.y })
              return (
                <line x1={p1.x} y1={p1.y} x2={linking.x} y2={linking.y}
                  stroke="#2f6fed" strokeWidth={2.5} strokeDasharray="7 5" markerEnd="url(#cv-arrow)" />
              )
            })()}
            {linkDrag && (() => {
              const l = links.find((x) => x.id === linkDrag.id)
              if (!l) return null
              const a = byId.get(l.from)
              const b = byId.get(l.to)
              const p = { x: linkDrag.x, y: linkDrag.y }
              const from = linkDrag.end === 'from' ? (b ? edgeToward(b, p) : p) : (a ? edgeToward(a, p) : p)
              return <line x1={from.x} y1={from.y} x2={p.x} y2={p.y} stroke="#1d4ed8" strokeWidth={2.5} strokeDasharray="7 5" />
            })()}
          </svg>

          {items.map((it) => (
            <div
              key={it.id}
              onPointerDown={(e) => startMove(e, it)}
              onDoubleClick={() => { if (it.kind === 'text') { setSelected(it.id); setEditing(it.id) } }}
              className={`group absolute select-none ${selected === it.id ? 'ring-2 ring-primary' : 'ring-1 ring-border/50'} ${linkMode ? 'cursor-crosshair' : ''} ${linking?.from === it.id ? 'ring-2 ring-primary/70' : ''}`}
              style={{ left: it.x, top: it.y, width: it.w, height: it.h, zIndex: it.z, transform: `rotate(${it.rot}deg)` }}
            >
              {it.kind === 'text' ? (
                editing === it.id ? (
                  <textarea
                    autoFocus
                    value={it.text}
                    onChange={(e) => patchNode(it.id, { text: e.target.value })}
                    onBlur={() => setEditing(null)}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="h-full w-full resize-none rounded-[2px] border border-primary/60 bg-white/95 p-1 leading-[1.35] outline-none"
                    style={{ fontSize: it.fontSize, color: it.color }}
                  />
                ) : (
                  <div
                    className="h-full w-full overflow-hidden rounded-[2px] bg-white/70 p-1 leading-[1.35] whitespace-pre-wrap"
                    style={{ fontSize: it.fontSize, color: it.color }}
                  >{it.text}</div>
                )
              ) : (
                <img src={it.url} alt={it.label} draggable={false} className="pointer-events-none h-full w-full object-fill" />
              )}
              {selected === it.id && (
                <>
                  <div onPointerDown={(e) => startResize(e, it)} className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-primary" />
                  {it.kind === 'image' && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => { setPreviewUrl(it.url) }}
                      className="absolute -top-2.5 -left-2.5 rounded-sm bg-primary px-1 font-mono text-[9px] leading-4 text-primary-foreground"
                      title="看大图"
                    >看</button>
                  )}
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      const p = toCanvas(e.clientX, e.clientY)
                      setLinking({ from: it.id, x: p.x, y: p.y })
                    }}
                    className="absolute top-1/2 -right-2.5 size-4 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-white bg-[#2f6fed] shadow"
                    title="从这里拖到另一块即可连线"
                  />
                  {linking?.from === it.id && (
                    <span className="absolute -top-2.5 -right-2.5 rounded-sm bg-primary px-1 font-mono text-[9px] leading-4 text-primary-foreground">起点</span>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        {items.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
            <FrameIcon className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">这是一张无限画布</p>
            <p className="max-w-lg text-xs text-muted-foreground">点「添加素材」从生成记录 / 场景道具库 / 人物资产库 / 四库取图，点「加文字框」写说明；选中元素后拖右侧蓝点到另一块，或开「连线」直接拖，就得到一条箭头。拖动移动、右下角改尺寸、空白处平移、滚轮缩放，摆好后导出合成图。画布自动存盘，切菜单不会丢。</p>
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
            <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-3 py-2">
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
                      <img src={s.thumb || s.url} alt={s.label} loading="lazy" decoding="async" className="aspect-square w-full bg-muted object-cover" />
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

      {/* 导出预览：先看再存 */}
      <Dialog open={!!exportPreview} onOpenChange={(v) => { if (!v) closeExportPreview() }}>
        <DialogContent className="max-h-[96dvh] w-[94vw] max-w-[94vw] overflow-hidden sm:max-w-[min(1680px,94vw)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><DownloadIcon className="size-4" />导出预览</DialogTitle>
            <DialogDescription>
              {exportPreview ? `${exportPreview.w} × ${exportPreview.h} · PNG · ${(exportPreview.bytes / 1024 / 1024).toFixed(2)} MB` : ''}
              ，包含画布上全部图片、文字与箭头；确认无误再下载。
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[74dvh] overflow-auto rounded-[2px] border border-border/60 bg-muted/20">
            {exportPreview && (
              <img
                src={exportPreview.url}
                alt="导出预览"
                title="点击看原始尺寸"
                className="mx-auto block w-full max-w-none cursor-zoom-in"
                onClick={() => setExportZoom(exportPreview.url)}
              />
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="outline" onClick={closeExportPreview}>取消</Button>
            <Button size="sm" onClick={downloadPreview}><DownloadIcon className="size-3.5" />下载 PNG</Button>
          </div>
        </DialogContent>
      </Dialog>
      <ImageViewer open={!!exportZoom} onOpenChange={(v) => { if (!v) setExportZoom('') }} imageUrl={exportZoom} title="导出图（原始尺寸）" />
      <ImageViewer open={!!frameUrl} onOpenChange={(v) => { if (!v) setFrameUrl('') }} imageUrl={frameUrl} title="即将发给模型的首帧（整张画布）" />

      {/* 生成视频：当前画布当首帧 */}
      <Dialog open={vidOpen} onOpenChange={(v) => { if (!v && !vidBusy) setVidOpen(false) }}>
        <DialogContent className="max-h-[92dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><FilmIcon className="size-4" />按画布生成视频</DialogTitle>
            <DialogDescription>
              上方「画布编排」按箭头把画布当制作流程图跑：先合成静帧（人物穿衣 → 放进场景），再拿最后一帧生成视频。下方是单张参考模式：只把整张画布当参考、写一段场景描述、用主图当首帧。厂商 Key 与生图共用，视频模型在「系统环境设置 → 厂商卡 → 视频模型」里挑。
            </DialogDescription>
          </DialogHeader>

          {/* 画布编排：把画布当制作流程图 → 先合成静帧，再生成视频 */}
          <div className="rounded-[2px] border border-border/70 bg-muted/20 p-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-mono tracking-[0.04em] text-muted-foreground">画布编排</span>
              <Button size="sm" variant="default" className="h-6 px-2 text-[11px]" disabled={planBusy || runBusy} onClick={() => void makePlan()}>
                <EyeIcon className="size-3" />{planBusy ? '读画布…' : '按画布出计划'}
              </Button>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={!plan || planBusy || runBusy} onClick={() => void runPlan()}>
                <FilmIcon className="size-3" />{runBusy ? '执行中…' : '执行计划'}
              </Button>
              {planModel && <span className="text-muted-foreground">读板模型 {planModel}</span>}
              {runText && <span className="text-muted-foreground">{runText}</span>}
            </div>
            <div className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
              读板用：{visionPlanLabel(apiConfig)}　只用视觉对话模型（qwen-vl / gpt-4o / gemini-flash），生图与视频型号已被排除；一家失败会自动换下一家。
            </div>
            {plan ? (
              <>
                {plan.summary && <p className="mt-1 text-[11px] text-muted-foreground">理解：{plan.summary}</p>}
                <ol className="mt-1.5 space-y-1.5">
                  {plan.steps.map((s, i) => (
                    <li key={i} className="rounded-[2px] border border-border/50 bg-background/70 p-1.5">
                      <div className="mb-1 flex items-center gap-1.5 text-[11px]">
                        <span className="rounded-[1px] bg-foreground px-1 text-background">{i + 1}</span>
                        <span className="font-medium">{s.kind === 'video' ? '生成视频' : '合成静帧'}</span>
                        <span className="text-muted-foreground">{s.refs.join(' + ') || '（无参考图）'}</span>
                        {s.note && <span className="text-muted-foreground">· {s.note}</span>}
                      </div>
                      <textarea
                        value={s.prompt}
                        rows={2}
                        onChange={(e) => {
                          const next = { ...plan, steps: plan.steps.map((x, j) => (j === i ? { ...x, prompt: e.target.value } : x)) }
                          setPlan(next)
                        }}
                        className="w-full resize-y rounded-[2px] border border-input bg-transparent px-1.5 py-1 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      />
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="mt-1 text-[11px] text-muted-foreground">
                点「按画布出计划」：模型会读整张画布（图 + 文字 + 箭头），把它翻译成步骤链，例如「让人物穿上这套服装 → 把她放进这个场景 → 让场景动起来」。每步提示词都能手改。
              </p>
            )}
            {runSteps.length > 0 && (
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {runSteps.map((r) => (
                  <div key={r.index} className="overflow-hidden rounded-[1px] border border-border/50">
                    {r.kind === 'video' ? (
                      <video src={r.url} controls className="aspect-video w-full bg-black object-contain" />
                    ) : (
                      <img src={r.url} alt={`step ${r.index + 1}`} className="aspect-square w-full bg-muted object-cover" />
                    )}
                    <div className="truncate p-1 text-[10px] text-muted-foreground">{r.index + 1}. {r.kind === 'video' ? '视频' : r.model || '静帧'}</div>
                  </div>
                ))}
              </div>
            )}
            {pipelineVideo && (
              <div className="mt-2">
                <a href={pipelineVideo} target="_blank" rel="noreferrer" className="text-[11px] underline">打开成片（厂商链接约 24 小时有效，请先下载）</a>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                {VIDEO_PROVIDER_IDS.map((p) => {
                  const on = apiConfig.videoModel.active === p
                  const hasKey = Boolean(apiConfig.providers[p]?.apiKey?.trim())
                  return (
                    <button
                      key={p}
                      type="button"
                      title={hasKey ? `用 ${VIDEO_META[p].name} 生成` : `${VIDEO_META[p].name} 还没配 Key（到系统环境设置里填）`}
                      onClick={() => updateApiConfig({ videoModel: { ...apiConfig.videoModel, active: p } })}
                      className={`rounded-[1px] border px-1.5 py-0.5 font-mono transition-colors ${
                        on ? 'border-foreground bg-foreground text-background' : 'border-border/60 hover:bg-muted'
                      } ${hasKey ? '' : 'opacity-60'}`}
                    >
                      {VIDEO_META[p].name.replace(/（.*/, '')}
                    </button>
                  )
                })}
                <span className="rounded-[1px] border border-border/60 px-1.5 py-0.5 font-mono">
                  {apiConfig.videoModel[apiConfig.videoModel.active]?.model || VIDEO_META[apiConfig.videoModel.active]?.models[0]}
                </span>
                <span className="text-muted-foreground">
                  {boardUse === 'ref' ? '首帧 = 画布里面积最大的那张图（其余素材只作为参考读给模型）' : `首帧 = 整张画布（${items.length} 块素材都在画面里）`}
                </span>
                {missedImgs.length > 0 && (
                  <span className="text-red-600">有 {missedImgs.length} 张图没画进首帧：{missedImgs.join('、')}</span>
                )}
              </div>
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">画板用途</span>
                {(
                  [
                    { k: 'ref' as const, t: '参考（AI 读板 → 真实场景）' },
                    { k: 'frame' as const, t: '首帧（成片=画板版式）' },
                  ]
                ).map((m) => (
                  <button
                    key={m.k}
                    type="button"
                    onClick={() => setBoardUse(m.k)}
                    className={`rounded-[1px] border px-1.5 py-0.5 ${boardUse === m.k ? 'border-foreground bg-foreground text-background' : 'border-border/60 hover:bg-muted'}`}
                  >
                    {m.t}
                  </button>
                ))}
              </div>
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <Button
                  size="sm"
                  variant="default"
                  className="h-6 px-2 text-[11px]"
                  disabled={reading}
                  onClick={() => void readBoard()}
                >
                  <EyeIcon className="size-3" />{reading ? '读板中…' : '让 AI 读板'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => {
                    const s = compileScript(true)
                    toast.success(
                      `已读画布：${s.stats.images} 块图${s.stats.texts ? ` · ${s.stats.texts} 段文字` : ''}${s.relations.length ? ` · ${s.relations.length} 条关系` : ''}`,
                    )
                  }}
                >
                  <TypeIcon className="size-3" />硬拼清单
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => void previewFrame()}
                >
                  <FrameIcon className="size-3" />预览首帧
                </Button>
                <span className="text-muted-foreground">
                  {scriptHint || '读画布：每块图的位置（左/中/右、上/下）、落在它里面的文字、箭头表示的关系；没归属的文字 = 全局设定'}
                </span>
              </div>
              <textarea
                value={vidPrompt}
                onChange={(e) => setVidPrompt(e.target.value)}
                rows={5}
                placeholder="描述怎么动：镜头缓缓推进，人物轻轻转头微笑，头发与衣角随风微动，光线自然，画面稳定"
                className="w-full resize-y rounded-[2px] border border-input bg-transparent px-2 py-1.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span>时长</span>
                {[5, 10, 15].map((d) => (
                  <button key={d} type="button" onClick={() => setVidDuration(d)}
                    className={`rounded-[1px] border px-2 py-0.5 ${vidDuration === d ? 'border-foreground bg-foreground text-background' : 'border-border/60'}`}>
                    {d} 秒
                  </button>
                ))}
                <span className="text-muted-foreground/70">按原值发给模型；某家只认固定档位时自动取最接近的那一档（如 Veo 4/6/8、可灵 5/10）</span>
                <span className="ml-2">比例</span>
                {(['16:9', '9:16', '1:1'] as const).map((r) => (
                  <button key={r} type="button" onClick={() => setVidRatio(r)}
                    className={`rounded-[1px] border px-2 py-0.5 font-mono ${vidRatio === r ? 'border-foreground bg-foreground text-background' : 'border-border/60'}`}>
                    {r}
                  </button>
                ))}
              </div>
              {scriptLines.length > 0 && (
                <details className="mt-2 rounded-[2px] border border-border/60 bg-muted/30 px-2 py-1.5 text-[11px]">
                  <summary className="cursor-pointer text-muted-foreground">画布读出来的内容（{scriptLines.length} 条，点开核对）</summary>
                  <ol className="mt-1 space-y-0.5">
                    {scriptLines.map((line, i) => (
                      <li key={`${i}-${line.slice(0, 12)}`} className="leading-snug text-foreground/80">{line}</li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
            <div className="flex flex-col justify-end gap-2">
              <Button size="sm" className="h-8" disabled={vidBusy} onClick={() => void runVideo()}>
                {vidBusy ? '生成中…' : vidResult ? '再生成一条' : '开始生成'}
              </Button>
              {vidResult && (
                <Button size="sm" variant="outline" className="h-8" asChild>
                  <a href={vidResult.url} target="_blank" rel="noreferrer" download>下载这段视频</a>
                </Button>
              )}
            </div>
          </div>

          {vidBusy && (
            <div className="rounded-[2px] border border-dashed border-border/70 px-3 py-2 text-xs text-muted-foreground">
              {vidProgress || '已提交，等厂商出片…'} 一般 1–3 分钟，别关这个弹窗。
            </div>
          )}

          {vidResult && (
            <div className="rounded-[2px] border border-border/60 p-2">
              <video src={vidResult.url} controls playsInline className="max-h-[46dvh] w-full rounded-[2px] bg-black" />
              <p className="mt-1 text-[11px] text-muted-foreground">
                {VIDEO_META[vidResult.provider]?.name} · {vidResult.model} · 厂商链接一般 24 小时后失效，满意就先下载。
              </p>
            </div>
          )}

          {vidRecords.length > 0 && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <h4 className="text-xs font-semibold">最近生成的视频（{vidRecords.length}）</h4>
                <span className="text-[10px] text-muted-foreground">只在本机记录，删掉不影响厂商那边</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {vidRecords.map((r) => (
                  <div key={r.id} className="rounded-[1px] border border-border/50 p-1">
                    <video src={r.url} muted playsInline preload="metadata" controls className="h-24 w-full rounded-[1px] bg-black" />
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="truncate font-mono text-[9px] text-muted-foreground">{r.model}</span>
                      <button type="button" className="text-[10px] text-muted-foreground hover:text-destructive"
                        onClick={() => setVidRecords(removeVideoRecord(r.id))}>删除</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
