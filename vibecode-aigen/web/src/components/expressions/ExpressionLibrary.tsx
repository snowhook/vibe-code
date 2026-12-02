// 表情库主页面：卡片流 + 分类页签（可增删）+ 名称搜索 + 多选组合发送生成台 + 素材网站入口（版权说明见「免责与使用说明」）
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { LayersIcon, PlusIcon, SearchIcon, WandSparklesIcon } from 'lucide-react'
import {
  loadExprs, deleteExprCase, addCat, removeCat, coverOf, combinePrompts,
  type ExprCase,
} from '@/lib/expressionLib'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'
import { PageHeader } from '@/components/common/PageHeader'
import { EmptyState } from '@/components/common/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { ExprEdit } from './ExprEdit'
import { ExprDetail } from './ExprDetail'

const SITE_LINKS: [string, string][] = [
  ['Pexels', 'https://www.pexels.com/search/facial%20expression/'],
  ['Unsplash', 'https://unsplash.com/s/photos/facial-expression'],
  ['Wikimedia Commons', 'https://commons.wikimedia.org/w/index.php?search=facial+expression&title=Special:MediaSearch&type=image'],
  ['Pixabay', 'https://pixabay.com/images/search/facial%20expression/'],
  ['KDEF（标准情绪库）', 'https://kdef.se/'],
]

export function ExpressionLibrary() {
  const qc = useQueryClient()
  const nav = useNavigate()
  const { setCustomPrompt } = useStudio()
  const q = useQuery({ queryKey: ['exprs'], queryFn: () => loadExprs(true) })
  const [cat, setCat] = useState('')
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<ExprCase | null | 'new'>(null)
  const [detail, setDetail] = useState<ExprCase | null>(null)
  const [sel, setSel] = useState<Record<string, boolean>>({})
  const [newCat, setNewCat] = useState('')
  const [showLinks, setShowLinks] = useState(false)
  const all = useMemo(() => Object.values(q.data?.items || {}).sort((a, b) => b.ts - a.ts), [q.data])
  const cats = q.data?.cats || []
  const list = useMemo(() => all.filter((c) =>
    (!cat || c.cat === cat) &&
    (!query.trim() || c.name.includes(query.trim()) || c.desc.includes(query.trim()) || c.promptZh.includes(query.trim())),
  ), [all, cat, query])
  const picked = all.filter((c) => sel[c.id])

  const refresh = () => { void qc.invalidateQueries({ queryKey: ['exprs'] }) }
  const del = async (c: ExprCase) => {
    if (!window.confirm(`确认删除案例「${c.name}」？（不会删除服务器上的图片文件）`)) return
    if (await deleteExprCase(c.id)) { toast.success('已删除'); refresh() } else toast.error('删除失败：网络问题')
  }
  const send = (cases: ExprCase[], lang: 'zh' | 'en') => {
    const text = combinePrompts(cases, lang)
    if (!text.trim()) { toast.warning('所选案例没有可用提示词'); return }
    setCustomPrompt(text)
    toast.success(`已将 ${cases.length} 个表情的提示词填入生成台`)
    void nav({ to: '/studio' })
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <PageHeader title="表情库" description="真人表情参考：图片+视觉描述+中英文提示词一一对应；少而精，随取随用" actions={
        <>
          <Button size="sm" variant="outline" onClick={() => setShowLinks((v) => !v)}><LayersIcon className="size-4" />素材网站</Button>
          <Button size="sm" onClick={() => setEdit('new')}><PlusIcon className="size-4" />新增案例</Button>
        </>
      } />
      {showLinks && (
        <div className="glass-card flex flex-wrap gap-x-5 gap-y-1 rounded-md p-3 text-sm">
          {SITE_LINKS.map(([n, u]) => <a key={n} className="underline decoration-muted-foreground/40" href={u} target="_blank" rel="noreferrer">{n}</a>)}
          <span className="w-full text-xs text-muted-foreground">手动挑选下载后导入即可；各来源授权方式与注意事项统一写在「免责与使用说明」，商用前请自查原站条款。</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {['', ...cats].map((k) => (
          <button key={k || 'all'} onClick={() => setCat(k)}
            className={'rounded-[2px] border px-3 py-1 text-sm transition-colors ' + (cat === k ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>
            {k || '全部'}<span className="ml-1 text-xs opacity-70">{k ? all.filter((c) => c.cat === k).length : all.length}</span>
            {k && !['基础表情', '复杂情绪', '动态表演'].includes(k) && (
              <span role="button" onClick={(e) => { e.stopPropagation(); if (window.confirm(`删除分类「${k}」？其下案例保留但需重新归类`)) void removeCat(k).then((ok) => { if (ok) { if (cat === k) setCat(''); toast.success('分类已删除'); refresh() } else toast.error('删除失败') }) }} className="ml-1 opacity-60 hover:opacity-100">×</span>
            )}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <SearchIcon className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="w-44 pl-8" placeholder="搜名称/描述/提示词" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="flex items-center gap-1">
            <Input className="w-28" placeholder="新分类名" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
            <Button size="sm" variant="outline" onClick={async () => { if (await addCat(newCat)) { setNewCat(''); toast.success('分类已添加'); refresh() } else toast.warning('分类为空或已存在') }}>加分类</Button>
          </div>
        </div>
      </div>
      {picked.length > 0 && (
        <div className="glass-card sticky z-10 flex items-center gap-3 rounded-md p-2 text-sm">
          <span>已选 {picked.length} 个案例，可组合为参考提示词：</span>
          <Button size="sm" onClick={() => send(picked, 'zh')}><WandSparklesIcon className="size-4" />组合并发送到生成台</Button>
          <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(combinePrompts(picked, 'zh')).then(() => toast.success('组合中文提示词已复制'))}>复制组合词</Button>
          <Button size="sm" variant="ghost" onClick={() => setSel({})}>取消选择</Button>
        </div>
      )}
      {q.isPending && <div className="text-sm text-muted-foreground">载入表情库…</div>}
      {!q.isPending && list.length === 0 && (
        <EmptyState title={all.length ? '没有符合筛选的案例' : '表情库还是空的'} description={all.length ? '换个分类/关键词试试' : '点右上「新增案例」上传第一张真人表情，或从素材网站挑图后导入'} />
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {list.map((c) => {
          const img = coverOf(c)
          return (
            <div key={c.id} className="glass-card group overflow-hidden rounded-lg">
              <div className="relative aspect-square cursor-zoom-in bg-muted/40" onClick={() => setDetail(c)}>
                {img ? <img src={img} alt={c.name} loading="lazy" decoding="async" className="size-full object-cover" style={{ objectPosition: `${c.steps[0]?.fx ?? 50}% ${c.steps[0]?.fy ?? 35}%` }} /> : <div className="grid size-full place-items-center text-xs text-muted-foreground">待补图</div>}
                {c.steps.length > 1 && <span className="absolute right-1.5 top-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">动态 {c.steps.length} 步</span>}
                <input type="checkbox" checked={!!sel[c.id]} onClick={(e) => e.stopPropagation()} onChange={(e) => setSel((s) => ({ ...s, [c.id]: e.target.checked }))}
                  className="absolute left-1.5 top-1.5 size-4 accent-[var(--primary)]" title="多选组合" />
              </div>
              <div className="space-y-1 p-2.5">
                <div className="flex items-center justify-between gap-1">
                  <button className="truncate text-sm font-medium hover:underline" onClick={() => setDetail(c)}>{c.name}</button>
                  <Badge variant="outline" className="shrink-0 text-[10px]">{c.cat || '未分类'}</Badge>
                </div>
                {c.desc && <p className="line-clamp-2 text-xs text-muted-foreground">{c.desc}</p>}
                <div className="flex gap-1 pt-1 opacity-0 transition-opacity group-hover:opacity-100">
                  <Button size="sm" variant="outline" className="h-7 flex-1 px-1 text-xs" onClick={() => { void navigator.clipboard.writeText(c.promptZh).then(() => toast.success('中文提示词已复制')) }}>复制中</Button>
                  <Button size="sm" variant="outline" className="h-7 flex-1 px-1 text-xs" onClick={() => { void navigator.clipboard.writeText(c.promptEn || c.promptZh).then(() => toast.success('提示词已复制')) }}>复制英</Button>
                  <Button size="sm" variant="outline" className="h-7 px-1.5" title="编辑" onClick={() => setEdit(c)}>✎</Button>
                  <Button size="sm" variant="outline" className="h-7 px-1.5 text-destructive" title="删除" onClick={() => void del(c)}>×</Button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {edit && <ExprEdit item={edit === 'new' ? null : edit} cats={cats} onClose={() => { setEdit(null); refresh() }} />}
      {detail && <ExprDetail item={detail} onClose={() => setDetail(null)} onSend={send} />}
    </div>
  )
}
