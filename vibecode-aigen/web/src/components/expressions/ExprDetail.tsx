// 表情案例详情弹窗：大图（动态表演多步骤切换）+ 全字段 + 复制中英文 + 发送到生成台
import { useEffect, useState } from 'react'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, WandSparklesIcon } from 'lucide-react'
import { type ExprCase } from '@/lib/expressionLib'
import { toast } from '@/lib/notifications'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

async function copyText(t: string, label: string) {
  if (!t.trim()) { toast.warning(label + '为空'); return }
  try { await navigator.clipboard.writeText(t); toast.success(label + '已复制') }
  catch { toast.error('复制失败，请手动选择文本') }
}

export function ExprDetail({ item, onClose, onSend }: { item: ExprCase; onClose: () => void; onSend: (c: ExprCase[], lang: 'zh' | 'en') => void }) {
  const [step, setStep] = useState(0)
  const [copied, setCopied] = useState('')
  const [imgErr, setImgErr] = useState(false)
  const img = item.steps[Math.min(step, item.steps.length - 1)]?.img || ''
  useEffect(() => { setImgErr(false) }, [img])
  useEffect(() => {
    if (item.steps.length < 2) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setStep((s) => (s + item.steps.length - 1) % item.steps.length)
      if (e.key === 'ArrowRight') setStep((s) => (s + 1) % item.steps.length)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [item.steps.length])
  const doCopy = (t: string, key: string, label: string) => { void copyText(t, label); setCopied(key); setTimeout(() => setCopied(''), 1200) }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[97dvh] max-w-[1240px] flex-col gap-0 overflow-hidden sm:max-w-[1240px]">
        <DialogHeader className="shrink-0"><DialogTitle className="flex items-center gap-2">{item.name}<Badge variant="outline">{item.cat || '未分类'}</Badge></DialogTitle></DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div className="relative h-[76dvh] overflow-hidden rounded-md bg-black/30">
            {img && !imgErr
              ? <img src={img} alt={item.name} onError={() => setImgErr(true)} className="size-full object-contain" />
              : <div className="grid size-full place-items-center px-4 text-center text-sm text-muted-foreground">
                  {img
                    ? <span>图片加载失败，<a href={img} target="_blank" rel="noreferrer" className="underline">点这里直接打开</a>（路径 {img}）</span>
                    : <span>暂无图片，请在编辑中上传参考图</span>}
                </div>}
            {item.steps.length > 1 && (
              <>
                <button type="button" aria-label="上一张" onClick={() => setStep((s) => (s + item.steps.length - 1) % item.steps.length)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 grid size-9 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"><ChevronLeftIcon className="size-5" /></button>
                <button type="button" aria-label="下一张" onClick={() => setStep((s) => (s + 1) % item.steps.length)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 grid size-9 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75"><ChevronRightIcon className="size-5" /></button>
                <span className="absolute right-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-white">{step + 1}/{item.steps.length}</span>
              </>
            )}
            {item.steps.length > 1 && (
              <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-black/55 px-2 py-1">
                {item.steps.map((s, i) => (
                  <button key={i} onClick={() => setStep(i)} className={'size-2.5 rounded-full ' + (i === step ? 'bg-white' : 'bg-white/35')} title={s.label || '步骤' + (i + 1)} />
                ))}
              </div>
            )}
          </div>
          {item.steps[step]?.label && <p className="text-sm text-muted-foreground">步骤{step + 1}：{item.steps[step].label}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => doCopy(item.promptZh, 'zh', '中文提示词')}>{copied === 'zh' ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}复制中文提示词</Button>
            <Button size="sm" variant="outline" onClick={() => doCopy(item.promptEn, 'en', '英文提示词')}>{copied === 'en' ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}复制英文提示词</Button>
            <Button size="sm" onClick={() => { onSend([item], 'zh'); onClose() }}><WandSparklesIcon className="size-4" />发送到生成台</Button>
          </div>
          {item.promptZh && <section><h4 className="mb-1 text-sm font-medium">中文提示词</h4><p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-sm">{item.promptZh}</p></section>}
          {item.promptEn && <section><h4 className="mb-1 text-sm font-medium">英文提示词</h4><p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-sm">{item.promptEn}</p></section>}
          <section className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <div><span className="text-muted-foreground">作者：</span>{item.author || '—'}</div>
            {item.notes && <div><span className="text-muted-foreground">备注：</span>{item.notes}</div>}
          </section>
          <div className="flex justify-end"><Button size="sm" variant="ghost" onClick={() => window.open(img, '_blank')}>查看原图</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
