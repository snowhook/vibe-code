import { useRef, type ReactNode } from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { DownloadIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ZoomViewport, type ZoomViewportProps } from './ZoomViewport'
import { downloadFileName } from '@/lib/fileNaming'

interface ImageViewerProps extends ZoomViewportProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  /** 副标题：一般放「生成模型 · 厂商」，等宽字显示在标题下方 */
  meta?: string
  children?: ReactNode
  downloadName?: string
  /** 下载落点：项目目录 / 全局目录（不传就只走全局目录与浏览器默认） */
  downloadProjectId?: string
  downloadProject?: string
  /** 大尺寸查看区（看细节）：更高更宽，适合设定板/资产大图 */
  large?: boolean
}

export function ImageViewer({ open, onOpenChange, title = '图片大图预览', meta, downloadName, downloadProjectId, downloadProject, large, ...viewportProps }: ImageViewerProps) {
  const returnFocus = useRef<HTMLElement | null>(null)
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-black/60" />
      <DialogPrimitive.Content aria-describedby={undefined}
        onOpenAutoFocus={() => { returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null }}
        onCloseAutoFocus={(event) => { if (returnFocus.current?.isConnected) { event.preventDefault(); returnFocus.current.focus() } }}
        onEscapeKeyDown={(event) => { event.preventDefault(); event.stopPropagation(); onOpenChange(false) }}
        className={`fixed top-1/2 left-1/2 z-[101] flex -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-[2px] bg-background p-3 text-foreground shadow-xl outline-none sm:p-4 ${large ? 'h-[96dvh] w-[98vw] max-w-[1800px]' : 'h-[92dvh] w-[96vw] max-w-6xl'}`}>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="mr-auto min-w-0">
            <DialogPrimitive.Title className="truncate text-lg font-semibold">{title}</DialogPrimitive.Title>
            {meta && (
              <p className="mt-0.5 truncate font-mono text-[11px] tracking-[0.06em] text-muted-foreground" title={meta}>{meta}</p>
            )}
          </div>
          {viewportProps.imageUrl && !viewportProps.children && <Button asChild variant="outline" className="min-h-11"><a href={viewportProps.imageUrl} download={downloadName || downloadFileName({ src: viewportProps.imageUrl })} data-dl-project-id={downloadProjectId || undefined} data-dl-project={downloadProject || undefined}><DownloadIcon className="size-4" />下载原图</a></Button>}
          <DialogPrimitive.Close asChild><Button variant="ghost" className="min-h-11 min-w-11" aria-label="关闭图片预览"><XIcon className="size-4" /></Button></DialogPrimitive.Close>
        </div>
        <ZoomViewport {...viewportProps} className="min-h-0 flex-1" />
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
}
