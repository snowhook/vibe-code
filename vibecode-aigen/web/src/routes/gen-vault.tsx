/// 生成库：所有生成台的出图存档（图+最终提示词+参数快照），云端持久化，可收藏/归档/载入回放/删除
import { useMemo, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CopyIcon, DownloadIcon, FolderHeartIcon, LoaderCircleIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState } from '@/components/common/EmptyState'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ZoomViewport } from '@/components/common/ZoomViewport'
import { FocusPicker } from '@/components/common/FocusPicker'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { loadVault, patchGen, removeGen, type GenItem } from '@/lib/genVault'
import { clearGlobalFolder, downloadImage, globalFolderName, pickGlobalFolder } from '@/lib/projectFolder'

export const Route = createFileRoute('/gen-vault')({
  component: GenVault,
  staticData: { title: '图片生成记录' },
})

type Tab = 'all' | 'fav' | 'arch'

function carry(item: GenItem) {
  window.sessionStorage.setItem('aigen_vault_carry', JSON.stringify(
    item.studio === 'custom'
      ? { t: 'custom', values: item.values || null, prompt: item.prompt }
      : { t: 'image', prompt: item.prompt },
  ))
}

/** 老条目没存 project 字段时，从提示词前缀「【名称 · 项目】」里把项目名捞出来 */
function projectFromPrompt(prompt?: string): string {
  const m = /^【([^】]*)】/.exec(prompt || '')
  if (!m) return ''
  const parts = m[1].split(' · ')
  return (parts.length > 1 ? parts[parts.length - 1] : '').trim()
}

function GenVault() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const { data, isLoading, isError } = useQuery({ queryKey: ['vault'], queryFn: () => loadVault(true) })
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<GenItem | null>(null)
  const chooseFolder = async () => { try { const n = await pickGlobalFolder(); if (n) { toast.success('下载目录已设为「' + n + '」'); setDirTick((k) => k + 1) } } catch (e) { if (!/abort/i.test(String(e))) toast.error(String((e as Error)?.message || e)) } }
  const dropFolder = async () => { await clearGlobalFolder(); setDirTick((k) => k + 1); toast.success('已恢复浏览器默认下载') }
  const [, setDirTick] = useState(0)

  const items = data || []
  const counts = useMemo(() => ({
    all: items.filter((x) => !x.arch).length,
    fav: items.filter((x) => !x.arch && x.favorite).length,
    arch: items.filter((x) => x.arch).length,
  }), [items])
  const shown = useMemo(() => items.filter((x) => {
    if (tab === 'arch' ? !x.arch : tab === 'fav' ? !x.favorite || x.arch : x.arch) return false
    if (q && !`${x.prompt} ${x.model} ${x.provider}`.toLowerCase().includes(q.toLowerCase())) return false
    return true
  }), [items, tab, q])

  const act = async (fn: () => Promise<boolean>, okMsg: string) => {
    if (await fn()) { toast.success(okMsg); void qc.invalidateQueries({ queryKey: ['vault'] }) } else toast.error('写入失败：网络问题')
  }

  const load = (x: GenItem) => {
    carry(x)
    void nav({ to: x.studio !== 'custom' ? '/studio' : (x.values && Object.keys(x.values).length ? '/custom-studio' : '/free-studio') })
    toast.success('已带入生成台')
  }

  const setFocus = async (v: { x: number; y: number } | null) => {
    if (!open) return
    if (await patchGen(open.id, { focus: v })) {
      setOpen({ ...open, focus: v })
      void qc.invalidateQueries({ queryKey: ['vault'] })
    } else toast.error('写入失败：网络问题')
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="图片生成记录" description="每次出图自动存档（生成日志）：图片转存服务器 + 最终提示词 + 参数快照，最多保留 240 条。生成台里删卡片不影响这里；只有在这里删除才真正删掉存档。" />
      <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-dashed border-input px-2 py-1 text-[10px] text-muted-foreground">
        <DownloadIcon className="size-3" />
        {globalFolderName() ? <>下载目录：<b className="font-medium text-foreground">{globalFolderName()}</b></> : '下载目录：未设置（走浏览器默认「下载」文件夹）'}
        <button className="underline hover:text-foreground" onClick={() => void chooseFolder()}>选择文件夹</button>
        {globalFolderName() && <button className="text-destructive/80 hover:text-destructive" onClick={() => void dropFolder()}>清除</button>}
        <span>· 下载的文件直接进这里，文件名带「项目缩写-模型」</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {([['all', '全部'], ['fav', '收藏'], ['arch', '已归档']] as [Tab, string][]).map(([t, label]) => (
          <Button key={t} size="sm" variant={tab === t ? 'default' : 'outline'} onClick={() => setTab(t)}>
            {label}（{counts[t]}）
          </Button>
        ))}
        <Input className="max-w-56" placeholder="搜提示词/模型…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {isLoading ? <div className="flex justify-center py-16"><LoaderCircleIcon className="size-6 animate-spin text-muted-foreground" /></div>
        : isError ? <EmptyState title="云端读取失败" description="请重试或检查网络" />
        : !shown.length ? <EmptyState title={tab === 'arch' ? '归档区为空' : '还没有生成记录'} description="在任一生成台出图后自动存入这里" />
        : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {shown.map((x) => (
              <div key={x.id} className={cn('glass-card flex flex-col gap-1.5 rounded-[2px] border p-2', x.arch && 'opacity-70')}>
                <button type="button" className="cursor-zoom-in" onClick={() => setOpen(x)}>
                  <img src={x.thumb || x.image} alt="" className="aspect-square w-full rounded-lg object-cover" loading="lazy" decoding="async"
                    style={{ objectPosition: `${x.focus?.x ?? 50}% ${x.focus?.y ?? 35}%` }} />
                </button>
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Badge variant="secondary" className="px-1 py-0 text-[10px]">{x.provider}</Badge>
                  <span className="ml-auto shrink-0">{new Date(x.ts).toLocaleDateString()}</span>
                </div>
                {/* 模型名单独一行：与厂商徽标/日期挤一行时长名字会被裁没 */}
                <p className="truncate text-[10px] leading-tight text-muted-foreground" title={x.model || '未记录模型'}>
                  {x.model || '未记录模型'}
                </p>
                <p className="line-clamp-2 text-xs leading-snug">{x.prompt}</p>
                <div className="flex items-center gap-1">
                  <Button size="icon" variant={x.favorite ? 'default' : 'ghost'} className="size-7" title="收藏"
                    onClick={() => void act(() => patchGen(x.id, { favorite: x.favorite ? null : 1 }), x.favorite ? '已取消收藏' : '已收藏')}>
                    <StarIcon className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 px-2 text-xs" title="把提示词与参数带回生成台" onClick={() => load(x)}>载入</Button>
                  <Button size="icon" variant="ghost" className="size-7" title="下载原图（进下载目录；文件名带项目缩写与模型）" onClick={() => void downloadImage({ url: x.image, model: x.model, provider: x.provider, ts: x.ts, project: x.project || projectFromPrompt(x.prompt) })}><DownloadIcon className="size-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="size-7" title={x.arch ? '还原到生成记录' : '归档'}
                    onClick={() => void act(() => patchGen(x.id, { arch: x.arch ? null : 1 }), x.arch ? '已还原' : '已归档')}>
                    <FolderHeartIcon className="size-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="ml-auto size-7 text-muted-foreground hover:text-destructive" title="删除记录（图片文件保留）"
                    onClick={() => { if (window.confirm('删除这条生成记录？')) void act(() => removeGen(x.id), '已删除') }}>
                    <Trash2Icon className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="flex max-h-[96dvh] max-w-5xl flex-col gap-3 overflow-hidden sm:max-w-5xl">
          <DialogHeader><DialogTitle className="pr-8 text-sm">{open ? `${open.provider} · ${open.model}` : ''}</DialogTitle></DialogHeader>
          {open && (
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              <ZoomViewport imageUrl={open.image} className="h-[64dvh] shrink-0" />
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-2.5">
                <FocusPicker src={open.image} value={open.focus ?? { x: 50, y: 35 }} onChange={(v) => void setFocus(v)} />
                <div className="min-w-0 text-xs text-muted-foreground">
                  <div className="font-semibold text-foreground">构图焦点</div>
                  <p className="mt-0.5 leading-relaxed">在左图拖动选点，决定网格缩略图的裁切中心（当前 {Math.round(open.focus?.x ?? 50)}% / {Math.round(open.focus?.y ?? 35)}%），预览大图不受影响。</p>
                  <Button size="sm" variant="ghost" className="mt-1 h-6 px-2 text-xs" onClick={() => void setFocus(null)}>恢复默认</Button>
                </div>
              </div>
              <div className="rounded-lg border bg-muted/40 p-2.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">最终发送的提示词</span>
                  <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard.writeText(open.prompt); toast.success('已复制') }}><CopyIcon className="size-3.5" /> 复制</Button>
                </div>
                <p className="whitespace-pre-wrap break-all text-xs leading-relaxed">{open.prompt}</p>
              </div>
              {open.values && (
                <div className="flex flex-wrap gap-1">
                  {Object.entries(open.values).map(([k, v]) => (
                    <Badge key={k} variant="outline" className="text-[10px]">{k}：{Array.isArray(v) ? v.join('/') : v}</Badge>
                  ))}
                </div>
              )}
              <Button size="sm" variant="outline" onClick={() => { load(open); setOpen(null) }}>载入到生成台</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
