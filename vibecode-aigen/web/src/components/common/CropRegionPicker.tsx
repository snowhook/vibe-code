/// 细节裁切框选：框在屏幕上固定大小，拖动它对准部位即可。
/// 放大图片只改变「框住的原图范围」——先放大到看清细节，框自然只圈住那一小块。
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { type DetailBox } from '@/lib/detailPicker'

type Props = {
  src: string
  box: DetailBox | null
  onChange: (box: DetailBox) => void
  className?: string
}

/** 选框在屏幕上的边长（CSS 像素）——固定值，随放大自动对应更小的原图区域 */
const BOX_PX = 240

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

export function CropRegionPicker({ src, box, onChange, className }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<HTMLDivElement | null>(null)
  const [nat, setNat] = useState({ w: 0, h: 0 })
  const [fitW, setFitW] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null)

  // 适配宽度：只在挂载/换图/窗口尺寸变化时量一次（用观察器盯滚动容器会因滚动条抖动）
  useLayoutEffect(() => {
    const measure = () => {
      const el = viewRef.current
      if (!el) return
      setFitW(Math.max(80, el.clientWidth - 10))
    }
    measure()
    const id = window.setTimeout(measure, 60)
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener('resize', measure)
    }
  }, [src])

  useEffect(() => {
    setZoom(1)
    setNat({ w: 0, h: 0 })
  }, [src])

  const pxW = nat.w || 1
  const pxH = nat.h || 1
  const maxZoom = Math.max(1, fitW > 0 ? pxW / fitW : 1)
  const z = Math.min(Math.max(1, zoom), maxZoom)
  const viewW = Math.round(fitW * z)
  const viewH = Math.round(fitW * (pxH / pxW) * z)

  // 框尺寸由「屏幕固定边长」换算成原图比例：放大后同一块屏幕区域对应的原图范围更小
  const boxLive = useRef(box)
  boxLive.current = box
  const cbLive = useRef(onChange)
  cbLive.current = onChange

  useEffect(() => {
    if (!nat.w || !viewW || !viewH) return
    const w = Math.min(1, BOX_PX / viewW)
    const h = Math.min(1, BOX_PX / viewH)
    const b = boxLive.current
    const cx = b ? b.x + b.w / 2 : 0.5
    const cy = b ? b.y + b.h / 2 : 0.5
    const next = { x: clamp01(Math.min(1 - w, cx - w / 2)), y: clamp01(Math.min(1 - h, cy - h / 2)), w, h }
    if (b && Math.abs(b.w - w) < 0.0005 && Math.abs(b.x - next.x) < 0.0005 && Math.abs(b.y - next.y) < 0.0005) return
    cbLive.current(next)
  }, [z, viewW, viewH, nat.w])

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current
      const b = boxLive.current
      if (!d || !b) return
      const el = wrapRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const nx = clamp01(Math.min(1 - b.w, d.x + (e.clientX - d.px) / r.width))
      const ny = clamp01(Math.min(1 - b.h, d.y + (e.clientY - d.py) / r.height))
      cbLive.current({ ...b, x: nx, y: ny })
    }
    const onUp = () => setDragging(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragging])

  return (
    <div className={className}>
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
        <span>缩放</span>
        <button className="rounded border border-input px-1.5 disabled:opacity-40" disabled={z <= 1} onClick={() => setZoom((v) => Math.max(1, Math.round((v - 0.25) * 100) / 100))}>−</button>
        <span className="w-12 text-center tabular-nums">{Math.round((z / maxZoom) * 100)}%</span>
        <button className="rounded border border-input px-1.5 disabled:opacity-40" disabled={z >= maxZoom} onClick={() => setZoom((v) => Math.min(maxZoom, Math.round((v + 0.25) * 100) / 100))}>＋</button>
        <span>100% = 原图 1:1（不能再大）</span>
        {box && <span className="ml-auto tabular-nums">框住约 {Math.round(box.w * pxW)}×{Math.round(box.h * pxH)} px</span>}
      </div>

      <div ref={viewRef} className="max-h-[56dvh] overflow-auto rounded-[2px] border border-input bg-muted p-1">
        <div
          ref={wrapRef}
          className="relative mx-auto touch-none select-none"
          style={{ width: viewW || undefined, height: viewH || undefined }}
        >
          <img
            src={src}
            alt="待框选"
            draggable={false}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="block h-full w-full select-none"
          />
          {box && (
            <div
              className="absolute cursor-move border-2 border-amber-500 bg-amber-400/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]"
              style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
              onPointerDown={(e) => {
                e.preventDefault()
                dragRef.current = { px: e.clientX, py: e.clientY, x: box.x, y: box.y }
                setDragging(true)
              }}
            />
          )}
        </div>
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground">
        把框拖到部位上就行（框大小固定）：想圈得更小/更准，先按 ＋ 放大图片，框住的原图范围会跟着变小。
        百分比与 px 都相对【整张原图】· v1123q
      </p>
    </div>
  )
}
