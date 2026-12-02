/// 三张抽卡挑选弹窗：3 张均已入生成库，点选一张作为当前生成结果。
import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DrawResult } from '@/lib/drawMode'

export function DrawPickerDialog({ open, images, errors, onPick, onClose }: {
  open: boolean
  images: DrawResult[]
  errors: string[]
  onPick: (img: DrawResult) => void
  onClose: () => void
}) {
  const [sel, setSel] = useState(0)
  useEffect(() => { if (open) setSel(0) }, [open])
  const pick = () => { if (images[sel]) onPick(images[sel]) }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl sm:max-w-5xl">
        <DialogHeader><DialogTitle className="text-sm">抽卡完成 · 挑一张作为当前结果</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">
          {images.length} 张成功{errors.length ? `，${errors.length} 张失败` : ''}。这些图均已存入图片生成记录，选中的这张会成为当前生成结果。
        </p>
        <div className={cn('grid gap-3', images.length > 1 ? 'grid-cols-3' : 'grid-cols-1')}>
          {images.map((im, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSel(i)}
              className={cn(
                'relative overflow-hidden rounded-[2px] border-2 transition',
                sel === i ? 'border-primary ring-2 ring-primary/30' : 'border-transparent hover:border-muted-foreground/30',
              )}
            >
              <img src={im.imageUrl} alt={`抽卡 ${i + 1}`} className="aspect-[3/4] w-full object-cover" loading="lazy" decoding="async" />
              <span className={cn('absolute left-2 top-2 rounded-[2px] px-2 py-0.5 text-[10px] font-semibold', sel === i ? 'bg-primary text-primary-foreground' : 'bg-black/50 text-white')}>{i + 1}</span>
            </button>
          ))}
        </div>
        {errors.length > 0 && <p className="text-xs text-destructive">失败原因：{errors[0]}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>关闭</Button>
          <Button onClick={pick} disabled={!images.length}>使用选中的这张</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}