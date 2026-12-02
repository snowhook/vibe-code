/// 从原生图库（人物库/服饰库）带预览图挑选一张，供身份锚点/服装参考使用。
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { loadMerged } from '@/lib/merged'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LoaderIcon } from 'lucide-react'

export interface PickedItem { id: string; name: string; url: string; thumb?: string }

export function LibraryPicker({ open, onOpenChange, kind, title, onPick }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  kind: 'portrait' | 'costume' | 'pose'
  title: string
  onPick: (it: PickedItem) => void
}) {
  const { data: merged, isLoading } = useQuery({ queryKey: ['merged'], queryFn: () => loadMerged() })
  const [q, setQ] = useState('')
  const items = useMemo(() => {
    const all = merged?.items?.[kind] ?? []
    const kw = q.trim().toLowerCase()
    const hit = kw ? all.filter((it) => (it.名称 || '').toLowerCase().includes(kw)) : all
    return hit.slice(0, 200)
  }, [merged, kind, q])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] max-w-4xl flex-col gap-3 sm:max-w-4xl">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">{title}</span>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索名称…" className="h-8 flex-1 text-xs" />
        </div>
        {isLoading ? (
          <div className="flex items-center gap-2 py-10 text-xs text-muted-foreground"><LoaderIcon className="size-4 animate-spin" /> 加载图库…</div>
        ) : (
          <div className="grid grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6 lg:grid-cols-8">
            {items.map((it) => (
              <button
                key={it.id}
                className="group flex flex-col gap-1 rounded-[2px] border border-input p-1 text-left hover:border-primary"
                onClick={() => { onPick({ id: it.id, name: it.名称, url: it.原图 || it.缩略图, thumb: it.缩略图 }); onOpenChange(false) }}
                title={it.名称}
              >
                <div className="aspect-[3/4] w-full overflow-hidden rounded-sm bg-muted">
                  <img src={it.缩略图 || it.原图} alt={it.名称} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                </div>
                <span className="truncate text-[10px] text-muted-foreground group-hover:text-foreground">{it.名称}</span>
              </button>
            ))}
            {items.length === 0 && <span className="col-span-full py-6 text-center text-xs text-muted-foreground">无匹配条目</span>}
          </div>
        )}
        <span className="text-[10px] text-muted-foreground">显示前 200 条，可用搜索缩小范围；点击即选用。</span>
      </DialogContent>
    </Dialog>
  )
}