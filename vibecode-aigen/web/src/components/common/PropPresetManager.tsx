/// 道具预置管理弹窗：增加 / 改名 / 改描述 / 删除预置条目（写回云端 prop_presets）。
/// 人物资产台与场景道具台共用同一份库，两边看到的是同一批预置。
import { useEffect, useState } from 'react'
import { PlusIcon, SaveIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/lib/notifications'
import { dedupPresets, savePropPresets, type PropPreset, type PropPresetVers } from '@/lib/propPresets'

export function PropPresetManager({ open, onOpenChange, presets, vers, onSaved }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  /** 当前生效的预置（含内置种子） */
  presets: PropPreset[]
  /** 两个云端 doc 的版本号（CAS） */
  vers: PropPresetVers
  onSaved: (next: PropPreset[], vers: PropPresetVers) => void
}) {
  const [draft, setDraft] = useState<PropPreset[]>([])
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    if (open) { setDraft(presets.map((p) => ({ ...p }))); setQ('') }
  }, [open, presets])

  const patch = (i: number, p: Partial<PropPreset>) => setDraft((cur) => cur.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const del = (i: number) => setDraft((cur) => cur.filter((_, j) => j !== i))

  const save = async () => {
    const clean = dedupPresets(draft)
    if (!clean.length) return toast.error('至少保留一条预置')
    setBusy(true)
    const nv = await savePropPresets(clean, vers)
    setBusy(false)
    if (!nv) return toast.error('保存失败（可能别处刚改过），关掉重开再试')
    onSaved(clean, nv)
    onOpenChange(false)
    toast.success(`已保存 ${clean.length} 条预置（${new Set(clean.map((p) => p.name)).size} 个道具）`)
  }

  const kw = q.trim()
  const shown = draft.map((p, i) => ({ p, i })).filter(({ p }) => !kw || p.name.includes(kw) || p.detail.includes(kw))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>管理道具预置</DialogTitle>
        </DialogHeader>
        <p className="text-[11px] text-muted-foreground">
          一个道具可以挂多条描述变体（同一件东西的不同写法师）。删掉的条目会记进「已删」清单，下次加载内置预置也不会再冒出来。
          改动同时作用于人物资产台与场景道具台。
        </p>
        <div className="flex items-center gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="筛选：道具名或描述里的词" className="h-7 text-[11px]" />
          <span className="shrink-0 text-[11px] text-muted-foreground">{shown.length}/{draft.length} 条</span>
        </div>
        <div className="max-h-[52dvh] space-y-1.5 overflow-y-auto pr-1">
          {shown.map(({ p, i }) => (
            <div key={i} className="flex items-center gap-1.5">
              <Input value={p.name} onChange={(e) => patch(i, { name: e.target.value })} placeholder="道具名" className="h-7 w-40 shrink-0 text-[11px]" />
              <Input value={p.detail} onChange={(e) => patch(i, { detail: e.target.value })} placeholder="描述（会写进提示词）" className="h-7 text-[11px]" />
              <button type="button" onClick={() => del(i)} className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive" title="删除该条预置">
                <Trash2Icon className="size-3" />
              </button>
            </div>
          ))}
          {!shown.length && <div className="py-6 text-center text-[11px] text-muted-foreground">没有匹配的预置</div>}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => { setDraft((cur) => [{ name: '', detail: '' }, ...cur]); setQ('') }}>
            <PlusIcon className="size-3" /> 添加预置
          </Button>
          <span className="text-[11px] text-muted-foreground">新增条目排在最上面</span>
          <Button size="sm" className="ml-auto h-7 px-3 text-[11px]" disabled={busy} onClick={() => void save()}>
            <SaveIcon className="size-3" /> 保存到云端
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
