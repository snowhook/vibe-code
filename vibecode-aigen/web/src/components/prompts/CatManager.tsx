import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LayersIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { addCat, addSub, loadCats, removeCat, removeSub, type CatNode } from '@/lib/promptcats'
import type { PromptType } from '@/lib/prompts'
import { toast } from '@/lib/notifications'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** 类型分类管理：一级/二级均可增删（量大时做二级归类），写云端 KV 共享 */
export function CatManager({ open, onOpenChange, type }: { open: boolean; onOpenChange: (o: boolean) => void; type: PromptType }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['promptcats'], queryFn: () => loadCats(true), enabled: open })
  const cats: CatNode[] = data?.[type] || []
  const [newCat, setNewCat] = useState('')
  const [subDraft, setSubDraft] = useState<Record<string, string>>({})
  const busy = useRef(false)
  const run = async (fn: () => Promise<boolean>, okMsg: string) => {
    if (busy.current) return
    busy.current = true
    const ok = await fn()
    busy.current = false
    if (ok) { toast.success(okMsg); qc.invalidateQueries({ queryKey: ['promptcats'] }) } else toast.error('操作失败：网络问题，或名称重复')
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] max-w-xl flex-col overflow-hidden">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><LayersIcon className="size-4" />类型分类管理（{type === 'static' ? '图片' : '视频'}）</DialogTitle></DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
          {cats.map((c) => <CatRow key={c.name} type={type} cat={c} run={run} subDraft={subDraft[c.name] || ''} setSubDraft={(v) => setSubDraft({ ...subDraft, [c.name]: v })} />)}
        </div>
        <DialogFooter className="flex gap-2">
          <Input placeholder="新一级分类名称，如「暗黑哥特」" value={newCat} onChange={(e) => setNewCat(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && newCat.trim()) { void run(() => addCat(type, newCat), '已加入一级分类'); setNewCat('') } }} />
          <Button disabled={!newCat.trim()} onClick={() => { void run(() => addCat(type, newCat), '已加入一级分类'); setNewCat('') }}>
            <PlusIcon className="size-4" />添加
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CatRow({ type, cat, run, subDraft, setSubDraft }: {
  type: PromptType; cat: CatNode; run: (fn: () => Promise<boolean>, m: string) => Promise<void>; subDraft: string; setSubDraft: (v: string) => void
}) {
  return (
    <div className="rounded-lg border p-2.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm font-semibold">{cat.name}</span>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" title="删除该一级分类（用它写的提示词不受影响，回到未归类）"
          onClick={() => void run(() => removeCat(type, cat.name), '已删除分类')}>
          <Trash2Icon className="size-3.5" />
        </Button>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {cat.subs.map((s) => (
          <Badge key={s} variant="outline" className="gap-1 pr-1 text-[11px]">{s}
            <button type="button" className="text-muted-foreground hover:text-destructive" title="删除二级分类"
              onClick={() => void run(() => removeSub(type, cat.name, s), '已删除二级分类')}><XIcon className="size-3" /></button>
          </Badge>
        ))}
        <Input className="h-7 w-36 text-xs" placeholder="+ 二级分类，回车添加" value={subDraft}
          onChange={(e) => setSubDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && subDraft.trim()) { void run(() => addSub(type, cat.name, subDraft), '已加入二级分类'); setSubDraft('') } }} />
      </div>
    </div>
  )
}
