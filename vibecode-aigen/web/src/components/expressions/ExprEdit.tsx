// 表情案例编辑弹窗：名称/分类/中英提示词 + 多图上传（拖放，动态=多步骤）+ 每张可选构图焦点
import { useRef, useState } from 'react'
import { ImagePlusIcon, Trash2Icon, UploadCloudIcon } from 'lucide-react'
import { saveExprCase, newExprId, COPYRIGHTS, type ExprCase, type ExprStep } from '@/lib/expressionLib'
import { uploadSample } from '@/lib/promptcats'
import { toast } from '@/lib/notifications'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FocusPicker } from '@/components/common/FocusPicker'

export function ExprEdit({ item, cats, onClose }: { item: ExprCase | null; cats: string[]; onClose: () => void }) {
  const blank: ExprCase = { id: newExprId(), name: '', cat: cats[0] || '', desc: '', promptZh: '', promptEn: '', srcSite: '', srcUrl: '', author: '', copyright: COPYRIGHTS[0], notes: '', steps: [], ts: Date.now() }
  const [c, setC] = useState<ExprCase>(item ? { ...item, steps: item.steps.map((s) => ({ ...s })) } : blank)
  const [busy, setBusy] = useState(false)
  const [savedOk, setSavedOk] = useState(false)
  const [saveFail, setSaveFail] = useState('')
  const [drag, setDrag] = useState(false)
  const [openStep, setOpenStep] = useState(-1)
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (p: Partial<ExprCase>) => setC((x) => ({ ...x, ...p }))

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    for (const f of Array.from(files)) {
      try { const url = await uploadSample(f); setC((x) => ({ ...x, steps: [...x.steps, { img: url }] })) }
      catch (e) { toast.error((f.name || '图片') + '：' + (e instanceof Error ? e.message : '上传失败')) }
    }
    setBusy(false)
    if (fileRef.current) fileRef.current.value = ''
  }
  const delStep = (i: number) => setC((x) => ({ ...x, steps: x.steps.filter((_, k) => k !== i) }))
  const setStep = (i: number, p: Partial<ExprStep>) => setC((x) => ({ ...x, steps: x.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) }))

  const save = async () => {
    if (!c.name.trim()) { setSaveFail('表情名称必填'); return }
    if (!c.steps.length) { setSaveFail('至少上传一张参考图片'); return }
    setBusy(true); setSaveFail('')
    const ok = await saveExprCase({ ...c, name: c.name.trim(), desc: c.promptZh.trim() || c.desc, ts: Date.now() })
    setBusy(false)
    if (ok) { setSavedOk(true); setTimeout(onClose, 650) } else setSaveFail('保存失败：网络问题，请重试')
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="flex max-h-[88dvh] max-w-2xl flex-col overflow-hidden">
        <DialogHeader className="shrink-0"><DialogTitle>{item ? '编辑表情案例' : '新增表情案例'}</DialogTitle></DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="表情名称（如：强忍眼泪）" value={c.name} onChange={(e) => set({ name: e.target.value })} />
            <select className="h-9 rounded-md border bg-background px-2 text-sm" value={c.cat} onChange={(e) => set({ cat: e.target.value })}>
              {cats.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <Textarea rows={4} placeholder="中文提示词（描述眉毛/眼睛/嘴部/整体面部状态，可直接用于 AI 出图）" value={c.promptZh} onChange={(e) => set({ promptZh: e.target.value })} />
          <Textarea rows={3} placeholder="英文提示词 Photorealistic portrait, …" value={c.promptEn} onChange={(e) => set({ promptEn: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="作者（可选）" value={c.author} onChange={(e) => set({ author: e.target.value })} />
            <Input placeholder="备注（可选）" value={c.notes} onChange={(e) => set({ notes: e.target.value })} />
          </div>
          <div
            className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-primary/40 bg-primary/5 p-4 text-sm text-muted-foreground transition-colors hover:bg-primary/10"
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files) }}
            onClick={() => fileRef.current?.click()}
          >
            <UploadCloudIcon className="size-6 text-primary" />
            <span>{drag ? '松开即上传' : '点击或拖放上传参考图片（静态表情 1 张；动态表演按顺序多张 = 变化步骤）'}</span>
            {busy && <span className="ml-2 text-primary">处理中…</span>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />
          {c.steps.map((s, i) => (
            <div key={i} className="space-y-2 rounded-md border p-2">
              <div className="flex items-center gap-2">
                <div className="relative shrink-0" onClick={() => setOpenStep(openStep === i ? -1 : i)}>
                  <img src={s.img} alt="" className="size-14 rounded object-cover" style={{ objectPosition: `${s.fx ?? 50}% ${s.fy ?? 35}%` }} />
                  <span className="absolute -right-1 -top-1 rounded-[2px] bg-primary px-1 text-[9px] font-semibold text-primary-foreground">📤{i + 1}</span>
                </div>
                <Input className="h-8 flex-1" placeholder={c.steps.length > 1 ? `步骤${i + 1}说明（如：中性→皱眉）` : '图片说明（可选）'} value={s.label || ''} onChange={(e) => setStep(i, { label: e.target.value })} />
                <Button size="sm" variant={openStep === i ? 'default' : 'outline'} onClick={() => setOpenStep(openStep === i ? -1 : i)}>选焦点</Button>
                <Button size="icon" variant="ghost" onClick={() => delStep(i)}><Trash2Icon className="size-4 text-destructive" /></Button>
              </div>
              {openStep === i && (
                <div className="flex items-center gap-2 rounded bg-muted/40 p-2">
                  <FocusPicker src={s.img} value={{ x: s.fx ?? 50, y: s.fy ?? 35 }} onChange={(v) => setStep(i, { fx: v.x, fy: v.y })} />
                  <p className="text-xs text-muted-foreground">在框内拖动，决定这张图在卡片/预览里的展示取景位置（人脸偏上就把圆点拖到上方）。默认 50% / 35%。<br />原始图片本身不会被裁剪。</p>
                </div>
              )}
            </div>
          ))}
          {savedOk && <div className="rounded-md bg-emerald-500/15 p-2 text-sm text-emerald-600">✓ 已保存，正在关闭…</div>}
          {saveFail && <div className="rounded-md bg-red-500/15 p-2 text-sm text-red-500">{saveFail}</div>}
        </div>
        <div className="flex shrink-0 justify-end gap-2 pt-1">
          <Button variant="outline" onClick={onClose} disabled={busy}>取消</Button>
          <Button onClick={() => void save()} disabled={busy}><ImagePlusIcon className="size-4" />保存案例</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
