// 构图焦点选择框：在 3:4 预览里拖动选点（object-position 百分比），图库/表情库共用
import { useRef } from 'react'

export type FocusPoint = { x: number; y: number }

export function FocusPicker({ src, value, onChange, className }: {
  src: string; value: FocusPoint; onChange: (v: FocusPoint) => void; className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const set = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    onChange({
      x: Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))),
      y: Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))),
    })
  }
  return (
    <div ref={ref}
      className={`relative aspect-[3/4] w-28 shrink-0 cursor-crosshair touch-none overflow-hidden rounded-lg border border-border/60 select-none ${className || ''}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e) }}
      onPointerMove={(e) => { if (e.buttons === 1) set(e) }}>
      <img src={src} alt="" draggable={false} className="size-full object-cover" style={{ objectPosition: `${value.x}% ${value.y}%` }} />
      <div className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,.6)]"
        style={{ left: `${value.x}%`, top: `${value.y}%` }} />
    </div>
  )
}
