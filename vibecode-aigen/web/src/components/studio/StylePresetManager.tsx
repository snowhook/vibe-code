// 画风预设管理：内置 12 种只读展示 + 自定义增删改（localStorage）
import { useMemo, useState } from 'react'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/lib/notifications'
import { STYLE_PRESETS } from '@/services/aiGenerator'
import { loadCustomStyles, newStyleId, removeCustomStyle, upsertCustomStyle, type CustomStyle } from '@/lib/styles'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const emptyDraft = (): CustomStyle => ({ id: '', label: '', prompt: '', photo: false })

export function StylePresetManager({ open, onOpenChange }: Props) {
  const [list, setList] = useState<CustomStyle[]>(() => loadCustomStyles())
  const [draft, setDraft] = useState<CustomStyle | null>(null)

  const startNew = () => setDraft({ ...emptyDraft(), id: newStyleId() })
  const startEdit = (s: CustomStyle) => setDraft({ ...s })

  const save = async () => {
    if (!draft) return
    if (!draft.label.trim() || !draft.prompt.trim()) {
      toast.error('名称和风格描述都要填')
      return
    }
    const next = upsertCustomStyle({ ...draft, label: draft.label.trim(), prompt: draft.prompt.trim() })
    setList(next)
    setDraft(null)
    toast.success('已保存画风预设')
  }

  const del = (id: string) => {
    if (!window.confirm('删除这个自定义画风？已生成记录不受影响。')) return
    setList(removeCustomStyle(id))
    if (draft?.id === id) setDraft(null)
  }

  const built = useMemo(() => Object.entries(STYLE_PRESETS), [])

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setDraft(null); onOpenChange(v) }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>画风预设管理</DialogTitle>
          <DialogDescription>
            内置 {built.length} 种不可改；自定义画风保存在本浏览器，生成台「画风」下拉里直接选。
          </DialogDescription>
        </DialogHeader>

        {!draft ? (
          <div className="space-y-3">
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {list.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">还没有自定义画风，点下面按钮新建。</p>}
              {list.map((s) => (
                <div key={s.id} className="glass-card flex items-start gap-2 rounded-lg border p-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">
                      ✨ {s.label}
                      {s.photo && <span className="ml-2 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-600 dark:text-sky-300">摄影风格</span>}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{s.prompt}</p>
                  </div>
                  <Button size="icon" variant="ghost" className="size-7" onClick={() => startEdit(s)} aria-label="编辑"><PencilIcon className="size-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="size-7 text-destructive" onClick={() => del(s.id)} aria-label="删除"><Trash2Icon className="size-3.5" /></Button>
                </div>
              ))}
            </div>

            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">查看内置画风（{built.length}）</summary>
              <ul className="mt-2 grid gap-1 pl-1 text-muted-foreground">
                {built.map(([k, v]) => <li key={k}>{v.label}<span className="ml-1 opacity-60">{k}</span></li>)}
              </ul>
            </details>

            <Button onClick={startNew}><PlusIcon className="size-4" />新建自定义画风</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>名称</Label>
              <Input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="例如：水墨国风" maxLength={24} />
            </div>
            <div className="space-y-1.5">
              <Label>风格描述（会拼进出图提示词）</Label>
              <Textarea rows={5} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} placeholder="例如：中国水墨画风格，留白构图，墨色浓淡层次，宣纸质感…" />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={!!draft.photo} onCheckedChange={(v) => setDraft({ ...draft, photo: v })} />
              按摄影风格处理（与内置「写实/杂志/胶片」相同的真实感指令逻辑）
            </label>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDraft(null)}>返回列表</Button>
              <Button onClick={save}>保存</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export { StylePresetManager as default }
