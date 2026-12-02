/// 人物资产库：集中保存/浏览所有项目→角色→七类设定图。
/// 一个项目下多个角色；每个角色的资产按模块分组展示，可预览/下载/删除/送入生成台/继续编辑。
import { useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { DownloadIcon, FolderIcon, LayersIcon, LoaderIcon, PencilIcon, RefreshCwIcon, SaveIcon, SendIcon, Trash2Icon, UserRoundIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { ImageViewer } from '@/components/common/ImageViewer'
import { toast } from '@/lib/notifications'
import {
  ASSET_CATEGORY_META, addAssetImage, deleteAssetImage, deleteCharacter, deleteProject, loadAssetImages, loadCharacters, loadProjects,
  patchCharacter, patchProject, sendRefsToStudio, type AssetImage, type AssetCategory, type AssetProject, type CharacterAsset,
} from '@/lib/characterAssets'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { composeCharacterSheets, missingCategories, type SheetProfile } from '@/lib/characterSheet'
import { DETAIL_EN, DETAIL_LABEL, FACE_KEYS, OUTFIT_KEYS, loadDetails, saveDetails, type DetailBox, type DetailKey, type SheetDetails } from '@/lib/detailPicker'
import { CropRegionPicker } from '@/components/common/CropRegionPicker'
import { batchId } from '@/lib/batchPool'
import { downloadFileName } from '@/lib/fileNaming'
import { clearProjectFolder, downloadImage, pickProjectFolder, projectFolderName, rememberProjects, setCurrentProject } from '@/lib/projectFolder'
import { Dialog, DialogContent } from '@/components/ui/dialog'

/** 人物参数 → 设定板上的参数表行（只出已填的，三围合成一行） */
function profileRows(c: CharacterAsset): SheetProfile {
  const p = c.profile || {}
  const tri = [p.bust, p.waist, p.hip].filter(Boolean)
  const rows: SheetProfile = []
  if (p.age) rows.push({ label: '年龄', value: String(p.age) + ' 岁' })
  if (p.job) rows.push({ label: '职业', value: String(p.job) })
  if (p.height) rows.push({ label: '身高', value: String(p.height) + ' cm' })
  if (p.weight) rows.push({ label: '体重', value: String(p.weight) + ' kg' })
  if (tri.length === 3) rows.push({ label: '三围', value: tri.join(' / ') + ' cm' })
  if (p.cup) rows.push({ label: '罩杯', value: String(p.cup) })
  if (p.body) rows.push({ label: '体型', value: String(p.body) })
  return rows
}

export const Route = createFileRoute('/asset-library')({

  staticData: { title: '人物资产库' },
  component: AssetLibrary,
})

const CATEGORY_ORDER: AssetCategory[] = ['lookdev', 'base', 'turnaround', 'headless', 'macro', 'expression', 'pose', 'wardrobe', 'props', 'sheet']

function AssetLibrary() {
  const [projects, setProjects] = useState<AssetProject[]>([])
  const [projectId, setProjectId] = useState('')
  const [characters, setCharacters] = useState<CharacterAsset[]>([])
  const [charId, setCharId] = useState('')
  const [images, setImages] = useState<AssetImage[]>([])
  const [loading, setLoading] = useState(false)
  const [zoom, setZoom] = useState<{ url: string; model?: string; provider?: string; ts?: number; project?: string } | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetMode, setSheetMode] = useState<'one' | 'two'>('one')
  const [sheetUrls, setSheetUrls] = useState<string[]>([])
  const [composing, setComposing] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        const ps = await loadProjects()
        rememberProjects(ps)
        setProjects(ps)
        const first = ps[0]?.id || ''
        setProjectId(first)
        setCurrentProject(first)
        if (first) {
          const cs = await loadCharacters(first)
          setCharacters(cs)
          setCharId(cs[0]?.id || '')
        }
      } catch { /* ignore */ }
    })()
  }, [])

  // 项目切换 → 拉角色
  const switchProject = async (id: string) => {
    setProjectId(id); setCurrentProject(id); setCharId(''); setImages([])
    try { const cs = await loadCharacters(id); setCharacters(cs); setCharId(cs[0]?.id || '') } catch { /* ignore */ }
  }

  // 角色切换 → 拉资产 + 各角色计数
  useEffect(() => {
    if (!charId) { setImages([]); return }
    setLoading(true)
    void (async () => {
      try { setImages(await loadAssetImages(charId)) } catch { setImages([]) } finally { setLoading(false) }
    })()
  }, [charId])
  useEffect(() => {
    void (async () => {
      const next: Record<string, number> = {}
      await Promise.all(characters.map(async (c) => { try { next[c.id] = (await loadAssetImages(c.id)).length } catch { next[c.id] = 0 } }))
      setCounts(next)
    })()
  }, [characters])

  const grouped = useMemo(() => {
    const g: Partial<Record<AssetCategory, AssetImage[]>> = {}
    for (const im of images) (g[im.category] ||= []).push(im)
    return g
  }, [images])
  const curChar = characters.find((c) => c.id === charId)
  // ── 细节格手动框选（每个细节 = 一张图上的一个框，存本机按角色分桶）──
  const [detailVer, setDetailVer] = useState(0)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailDraft, setDetailDraft] = useState<SheetDetails>({})
  const [detailKey, setDetailKey] = useState<DetailKey>('eyes')
  const [detailSrc, setDetailSrc] = useState('')
  const [detailBox, setDetailBox] = useState<DetailBox | null>(null)
  const pickedNow: SheetDetails = curChar ? loadDetails(curChar.id) : {}
  const srcOptions = images.filter((i) => i.category !== 'sheet')
  const fallbackSrc = (srcOptions.find((i) => i.category === 'macro') || srcOptions.find((i) => i.category === 'base') || srcOptions[0])?.url || ''
  // 面部格默认用「面部大特写」（没有就定妆照），服饰格默认用「无头服装表」或全身图——按组各取所长
  // 严格按优先级找（不受图片列表顺序影响）
  const srcOfCats = (cats: string[]) => {
    for (const c of cats) {
      const hit = srcOptions.find((i) => i.category === c)
      if (hit) return hit.url
    }
    return fallbackSrc
  }
  const defaultSrcFor = (k: DetailKey) => (FACE_KEYS.includes(k) ? srcOfCats(['macro', 'base']) : srcOfCats(['headless', 'wardrobe', 'base']))
  const openDetailPicker = () => {
    if (!curChar) return
    const d = loadDetails(curChar.id)
    setDetailDraft(d)
    const firstKey = [...FACE_KEYS, ...OUTFIT_KEYS].find((k) => !d[k]) || 'eyes'
    setDetailKey(firstKey as DetailKey)
    setDetailSrc(d[firstKey]?.src || defaultSrcFor(firstKey as DetailKey))
    setDetailBox(d[firstKey]?.box || null)
    setDetailOpen(true)
  }
  const pickDetailKey = (k: DetailKey) => {
    setDetailKey(k)
    setDetailSrc(detailDraft[k]?.src || defaultSrcFor(k))
    setDetailBox(detailDraft[k]?.box || null)
  }
  const confirmDetail = () => {
    if (!curChar) return
    if (!detailSrc) return toast.error('先选一张作为裁切来源的图')
    if (!detailBox) return toast.error('先在图上框一块区域')
    const next: SheetDetails = { ...detailDraft, [detailKey]: { src: detailSrc, box: detailBox } }
    setDetailDraft(next); saveDetails(curChar.id, next); setDetailVer((v) => v + 1)
    toast.success(`「${DETAIL_LABEL[detailKey]}」已选好`)
    const rest = [...FACE_KEYS, ...OUTFIT_KEYS].filter((k) => k !== detailKey)
    const nextKey = rest.find((k) => !next[k])
    if (nextKey) pickDetailKey(nextKey)
  }
  const clearDetail = (k?: DetailKey) => {
    if (!curChar) return
    const next: SheetDetails = k ? { ...detailDraft } : {}
    if (k) delete next[k]
    setDetailDraft(next); saveDetails(curChar.id, next); setDetailVer((v) => v + 1)
    if (k) { setDetailKey(k); setDetailBox(null) }
    toast.success(k ? `已清除「${DETAIL_LABEL[k]}」` : '已清除全部细节框选')
  }
/** 当前项目名：下载文件名取前两字拼音缩写（例：星港系列 -> XG） */
  const curProjectName = projects.find((p) => p.id === (curChar?.project_id || projectId))?.name || ''

  const removeImg = async (id: string) => {
    try { await deleteAssetImage(id); setImages((cur) => cur.filter((x) => x.id !== id)); toast.success('已删除') } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }
  useEffect(() => {
    if (!sheetOpen || !curChar) return
    let alive = true
    setComposing(true)
    void (async () => {
      try {
        const urls = await composeCharacterSheets(curChar.name, images.filter((i) => i.category !== 'sheet'), sheetMode, curChar.descr || '', curChar ? loadDetails(curChar.id) : undefined, profileRows(curChar),)
        if (alive) setSheetUrls(urls)
      } catch (e) { if (alive) toast.error(String((e as Error)?.message || e)) } finally { if (alive) setComposing(false) }
    })()
    return () => { alive = false }
  }, [sheetOpen, sheetMode, curChar, images, detailVer])

  const saveSheets = async () => {
    if (!curChar || !sheetUrls.length) return
    try {
      for (let i = 0; i < sheetUrls.length; i++) {
        await addAssetImage({ id: batchId('sheet'), character_id: curChar.id, category: 'sheet', label: `角色设定板${sheetUrls.length > 1 ? i + 1 : ''}`, url: sheetUrls[i], ts: Date.now() })
      }
      setImages(await loadAssetImages(curChar.id))
      toast.success('设定大图已存入库')
    } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }

  // 项目 / 角色 编辑与删除
  const [editProj, setEditProj] = useState<AssetProject | null>(null)
  const [editChar, setEditChar] = useState<CharacterAsset | null>(null)
  const reloadProjects = async (keepId?: string) => {
    const ps = await loadProjects()
    setProjects(ps)
    const target = keepId && ps.some((p) => p.id === keepId) ? keepId : (ps[0]?.id || '')
    await switchProject(target)
  }
  const saveProj = async () => {
    if (!editProj) return
    try {
      await patchProject(editProj.id, { name: editProj.name, descr: editProj.descr })
      setEditProj(null); await reloadProjects(editProj.id); toast.success('项目已更新')
    } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }
  const removeProj = async (p: AssetProject) => {
    if (!window.confirm(`删除项目「${p.name}」？其下全部角色与资产图将一并删除，不可恢复。`)) return
    try { await deleteProject(p.id); await reloadProjects(); toast.success('项目已删除') } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }
  const reloadChars = async (keepId?: string) => {
    const cs = await loadCharacters(projectId)
    setCharacters(cs)
    const target = keepId && cs.some((c) => c.id === keepId) ? keepId : (cs[0]?.id || '')
    setCharId(target)
  }
  const saveChar = async () => {
    if (!editChar) return
    try {
      await patchCharacter(editChar.id, { name: editChar.name, descr: editChar.descr })
      setEditChar(null); await reloadChars(editChar.id); toast.success('角色已更新')
    } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }
  const removeChar = async (c: CharacterAsset) => {
    if (!window.confirm(`删除角色「${c.name || '未命名'}」？其全部资产图将一并删除，不可恢复。`)) return
    try { await deleteCharacter(c.id); await reloadChars(); toast.success('角色已删除') } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }

  // ── 项目下载目录（预置一次，之后该项目的图直接存进去）──
  const [folderName, setFolderName] = useState('')
  useEffect(() => { setFolderName(projectFolderName(projectId)) }, [projectId])
  const setFolder = async () => {
    if (!projectId) return toast.error('先选择一个项目')
    try {
      const name = await pickProjectFolder(projectId)
      if (name) { setFolderName(name); toast.success(`下载目录已设为「${name}」，这个项目的图下载都会进这里`) }
    } catch (e) {
      const msg = String((e as Error)?.message || e)
      if (/abort/i.test(msg)) return
      toast.error(msg)
    }
  }
  const clearFolder = async () => { await clearProjectFolder(projectId); setFolderName(''); toast.success('已恢复浏览器默认下载') }

  const saveImg = async (opts: { url: string; model?: string; provider?: string; ts?: number }) => {
    const where = await downloadImage({ ...opts, projectId, project: curProjectName })
    if (where === 'browser' && folderName) toast.error('写入项目目录失败（权限失效或浏览器不支持），已改为默认下载')
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="人物资产库" description="集中保存与浏览：一个项目下多个角色，每个角色的七类设定图按模块归档，可预览/下载/送入生成台/继续编辑。" />

      {/* 项目 + 角色选择 */}
      <section className="glass-card flex flex-wrap items-center gap-2 rounded-[2px] border p-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold"><FolderIcon className="size-3.5" /> 项目</span>
        <select className="h-7 w-56 rounded-md border border-input bg-transparent px-2 text-[11px]" value={projectId} onChange={(e) => void switchProject(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={!projectId} onClick={() => { const p = projects.find((x) => x.id === projectId); if (p) setEditProj({ ...p }) }}><PencilIcon className="size-3" /> 编辑项目</Button>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-destructive" disabled={!projectId} onClick={() => { const p = projects.find((x) => x.id === projectId); if (p) void removeProj(p) }}><Trash2Icon className="size-3" /> 删除项目</Button>
        <span className="text-[11px] text-muted-foreground">{characters.length} 个角色 · {images.length} 张当前角色资产</span>
        <span className="flex items-center gap-1.5 rounded-md border border-dashed border-input px-1.5 py-0.5 text-[10px] text-muted-foreground">
          <DownloadIcon className="size-3" />
          {folderName ? <>下载目录：<b className="font-medium text-foreground">{folderName}</b></> : '下载目录：未设置（走浏览器默认）'}
          <button className="underline hover:text-foreground" onClick={() => void setFolder()} title="挑一个文件夹，之后该项目的图下载都进这里">设置</button>
          {folderName && <button className="text-destructive/80 hover:text-destructive" onClick={() => void clearFolder()} title="恢复浏览器默认下载">清除</button>}
        </span>
        <Link to="/consistency-studio" search={{ char: undefined, proj: undefined, cat: undefined }} className="ml-auto text-[11px] text-muted-foreground underline hover:text-foreground">去生成台新建/编辑角色 →</Link>
      </section>

      {/* 角色卡片条 */}
      <section className="flex gap-2 overflow-x-auto pb-1">
        {characters.map((c) => (
          <div key={c.id} className={`relative w-28 shrink-0 rounded-[2px] border ${c.id === charId ? 'border-primary bg-primary/10' : 'border-input hover:border-primary/50'}`}>
            <button onClick={() => setCharId(c.id)} className="flex w-full flex-col gap-1 p-1.5 text-left">
              <div className="aspect-[3/4] w-full overflow-hidden rounded-sm bg-muted">
                {c.cover_thumb || c.cover || c.identity_thumb || c.identity
                  ? <img src={c.cover_thumb || c.cover || c.identity_thumb || c.identity} alt={c.name} className="h-full w-full object-cover" />
                  : <div className="flex h-full items-center justify-center text-muted-foreground"><UserRoundIcon className="size-5" /></div>}
              </div>
              <span className="truncate text-[11px] font-medium">{c.name || '未命名'}</span>
              <span className="text-[10px] text-muted-foreground">{counts[c.id] ?? 0} 张资产</span>
            </button>
            <span className="absolute right-1 top-1 flex gap-0.5 rounded bg-background/85 backdrop-blur">
              <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="编辑角色" onClick={() => setEditChar({ ...c })}><PencilIcon className="size-3" /></button>
              <button className="rounded p-0.5 text-muted-foreground hover:text-destructive" title="删除角色" onClick={() => void removeChar(c)}><Trash2Icon className="size-3" /></button>
            </span>
          </div>
        ))}
        {characters.length === 0 && <span className="text-xs text-muted-foreground">本项目暂无角色，去生成台创建。</span>}
      </section>

      {/* 当前角色资产分组 */}
      {curChar && (
        <section className="glass-card rounded-[2px] border p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">{curChar.name} · 资产归档</span>
            <span className="flex items-center gap-2">
              <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={images.length === 0} onClick={() => setSheetOpen(true)}><LayersIcon className="size-3" /> 合成设定大图</Button>
              <Link to="/consistency-studio" search={{ char: curChar.id, proj: projectId, cat: undefined }} className="flex items-center gap-1 text-[11px] text-muted-foreground underline hover:text-foreground"><PencilIcon className="size-3" /> 继续编辑/重生成</Link>
            </span>
          </div>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground"><LoaderIcon className="size-4 animate-spin" /> 加载资产…</div>
          ) : images.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">该角色还没有存任何资产图，去生成台产出后点「存」。</div>
          ) : (
            <div className="flex flex-col gap-4">
              {CATEGORY_ORDER.filter((cat) => (grouped[cat] || []).length > 0).map((cat) => (
                <div key={cat}>
                  <div className="mb-1.5 flex items-baseline gap-2">
                    <span className="text-[11px] font-semibold">{ASSET_CATEGORY_META[cat].name}</span>
                    <span className="text-[10px] text-muted-foreground">{(grouped[cat] || []).length} 张 · {ASSET_CATEGORY_META[cat].desc}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                    {(grouped[cat] || []).map((im) => (
                      <div key={im.id} className="group relative overflow-hidden rounded-[2px] border border-input">
                        <button className="block aspect-[3/4] w-full" onClick={() => setZoom({ url: im.url, model: im.model, provider: im.provider, ts: im.ts, project: curProjectName })} title={im.label}>
                          <img src={im.thumb || im.url} alt={im.label} loading="lazy" decoding="async" className="h-full w-full bg-muted object-contain" />
                        </button>
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-background/85 px-1 py-0.5 opacity-0 backdrop-blur transition group-hover:opacity-100">
                          <span className="truncate text-[9px] text-muted-foreground">{im.label}</span>
                          <span className="flex shrink-0 gap-0.5">
                            <Link to="/consistency-studio" search={{ char: im.character_id, proj: projectId, cat: im.category }} className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="重生成该模块（带此角色身份）"><RefreshCwIcon className="size-3" /></Link>
                            <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="送入生成台" onClick={() => { sendRefsToStudio([im.url]); toast.success('已送入自由生成台参考图') }}><SendIcon className="size-3" /></button>
                            <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="下载（进项目目录；文件名带项目缩写与模型）" onClick={() => void saveImg({ url: im.url, model: im.model, provider: im.provider, ts: im.ts })}><DownloadIcon className="size-3" /></button>
                            <button className="rounded p-0.5 text-muted-foreground hover:text-destructive" title="删除" onClick={() => void removeImg(im.id)}><Trash2Icon className="size-3" /></button>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 合成设定大图预览 */}
      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent className="flex max-h-[96dvh] max-w-6xl flex-col gap-3 sm:max-w-6xl">
          <div className="flex items-center justify-between gap-2 pr-10">
            <span className="text-sm font-semibold">{curChar?.name} · 合成设定大图</span>
            <span className="flex items-center gap-1.5">
              {(['one', 'two'] as const).map((m) => (
                <Button key={m} size="sm" variant={sheetMode === m ? 'default' : 'outline'} className="h-7 px-2 text-[11px]" onClick={() => setSheetMode(m)}>{m === 'one' ? '一张' : '两张'}</Button>
              ))}
            </span>
          </div>
          {curChar && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-dashed border-input px-2 py-1.5">
              <span className="text-[10px] text-muted-foreground">细节格（{Object.keys(pickedNow).length}/8 已选）：位置自己拖框决定，放大图片就能圈得更小</span>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={openDetailPicker}>细节选取</Button>
              {Object.keys(pickedNow).length > 0 && <button className="text-[10px] text-destructive/80 underline hover:text-destructive" onClick={() => clearDetail()}>全部清除</button>}
            </div>

        )}
        {curChar && missingCategories(images.filter((i) => i.category !== 'sheet'), sheetMode).length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-dashed border-input px-2 py-1.5">
              <span className="text-[10px] text-muted-foreground">固定槽位缺图（可继续补生成，位置不变）：</span>
              {missingCategories(images.filter((i) => i.category !== 'sheet'), sheetMode).map((cat) => (
                <Link key={cat} to="/consistency-studio" search={{ char: curChar.id, proj: projectId, cat }} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] hover:bg-primary/20">
                  <RefreshCwIcon className="size-3" /> 补生成·{ASSET_CATEGORY_META[cat].name}
                </Link>
              ))}
            </div>
          )}
          {composing ? (
            <div className="flex items-center gap-2 py-10 text-xs text-muted-foreground"><LoaderIcon className="size-4 animate-spin" /> 正在合成…</div>
          ) : (
            <div className="flex flex-col gap-3 overflow-y-auto">
              {sheetUrls.map((u, i) => (
                <div key={i} className="relative">
                  <button className="block w-full" onClick={() => setZoom({ url: u, project: curProjectName })} title="点击放大看细节">
                    <img src={u} alt={`设定板${i + 1}`} className="w-full rounded-[2px] border border-input" />
                  </button>
                  <button className="absolute right-2 top-2 rounded bg-background/85 px-2 py-1 text-[11px] backdrop-blur hover:bg-background" onClick={() => void saveImg({ url: u, model: sheetUrls.length > 1 ? `character-sheet-${i + 1}` : 'character-sheet', provider: 'canvas' })}>下载</button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-input pt-2">
            <span className="mr-auto text-[10px] text-muted-foreground">合成不耗额度；存入库后归入「合成设定板」分类</span>
            <Button size="sm" variant="outline" className="h-8 px-3 text-[12px]" disabled={composing || !sheetUrls.length} onClick={() => void saveSheets()}><SaveIcon className="size-3.5" /> 存入库</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 编辑项目 */}
      <Dialog open={Boolean(editProj)} onOpenChange={(o) => { if (!o) setEditProj(null) }}>
        <DialogContent className="flex max-w-md flex-col gap-3 sm:max-w-md">
          <span className="text-sm font-semibold">编辑项目</span>
          <Input value={editProj?.name || ''} onChange={(e) => setEditProj((p) => (p ? { ...p, name: e.target.value } : p))} placeholder="项目名称" className="h-8 text-xs" />
          <Textarea value={editProj?.descr || ''} onChange={(e) => setEditProj((p) => (p ? { ...p, descr: e.target.value } : p))} rows={3} placeholder="项目描述（可选）" className="text-xs" />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setEditProj(null)}>取消</Button>
            <Button size="sm" className="h-7 px-2 text-[11px]" onClick={() => void saveProj()}><SaveIcon className="size-3" /> 保存</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 编辑角色 */}
      <Dialog open={Boolean(editChar)} onOpenChange={(o) => { if (!o) setEditChar(null) }}>
        <DialogContent className="flex max-w-md flex-col gap-3 sm:max-w-md">
          <span className="text-sm font-semibold">编辑角色</span>
          <Input value={editChar?.name || ''} onChange={(e) => setEditChar((c) => (c ? { ...c, name: e.target.value } : c))} placeholder="角色名字" className="h-8 text-xs" />
          <Textarea value={editChar?.descr || ''} onChange={(e) => setEditChar((c) => (c ? { ...c, descr: e.target.value } : c))} rows={4} placeholder="人物文字描述（锁脸/特征依据）" className="text-xs" />
          <span className="text-[10px] text-muted-foreground">身份照片/封面请到生成台更换；此处改名字与描述。</span>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setEditChar(null)}>取消</Button>
            <Button size="sm" className="h-7 px-2 text-[11px]" onClick={() => void saveChar()}><SaveIcon className="size-3" /> 保存</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 细节格框选：每个细节由用户在图上框一块，合成时按框裁切 */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="flex max-h-[96dvh] max-w-5xl flex-col gap-3 sm:max-w-5xl">
          <div className="flex items-center justify-between gap-2 pr-10">
            <span className="text-sm font-semibold">{curChar?.name} · 细节格框选</span>
            <span className="text-[11px] text-muted-foreground">{Object.keys(detailDraft).length}/8 已选</span>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            来源图已按格自动推荐：<b className="text-foreground">面部四格（眼/鼻/唇/耳）用「面部大特写」</b>（没有则定妆照），
            <b className="text-foreground">服饰四格（领口/袖口/腰身/鞋履）用「无头服装表」或全身图</b>；需要跨图取用时可在上方下拉里手动换。
          </p>
          <div className="grid gap-3 overflow-y-auto sm:grid-cols-[minmax(0,1fr)_280px]">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">正在框选：<b className="text-foreground">{DETAIL_LABEL[detailKey]}</b> · 来源图</span>
                <select value={detailSrc} onChange={(e) => setDetailSrc(e.target.value)} className="h-7 max-w-[260px] rounded-[2px] border border-input bg-transparent px-1.5 text-[11px]">
                  {[...srcOptions]
                  .sort((a, b) => {
                    const order = ['headless', 'wardrobe', 'macro', 'base']
                    const ra = order.indexOf(a.category); const rb = order.indexOf(b.category)
                    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb)
                  })
                  .map((im) => <option key={im.id} value={im.url}>{ASSET_CATEGORY_META[im.category]?.name} · {im.label}</option>)}
                </select>
              </div>
              <div className="mb-2 flex flex-wrap items-center gap-2 rounded-[2px] border border-input bg-muted/40 px-2 py-1.5">
                <Button size="sm" onClick={confirmDetail} disabled={!detailSrc || !detailBox}>确认这个框 → {DETAIL_LABEL[detailKey]}</Button>
                {!detailBox && <span className="text-[10px] text-amber-600">先把下面的框拖到部位上，再点左边的确认</span>}
                {detailBox && <span className="text-[10px] text-emerald-700">对准了就点左边按钮确定这一格（框大小固定，想更小先按 ＋ 放大图）</span>}
                {detailDraft[detailKey] && <button className="text-[11px] text-destructive/80 underline hover:text-destructive" onClick={() => clearDetail(detailKey)}>清除这一格</button>}
              </div>
              {detailSrc
                ? <CropRegionPicker key={`${detailKey}-${detailVer}`} src={detailSrc} box={detailBox} onChange={setDetailBox} />
                : <p className="text-[11px] text-muted-foreground">这个角色还没有可用图片，先去生成或上传。</p>}
            </div>
            <div className="flex flex-col gap-1.5 overflow-y-auto">
              {[...FACE_KEYS, ...OUTFIT_KEYS].map((k) => {
                const p = detailDraft[k]
                const pct = (v: number, s: number) => (s >= 1 ? 0 : (v / (1 - s)) * 100)
                const style = p
                  ? { backgroundImage: `url(${p.src})`, backgroundSize: `${100 / p.box.w}% ${100 / p.box.h}%`, backgroundPosition: `${pct(p.box.x, p.box.w)}% ${pct(p.box.y, p.box.h)}%` }
                  : undefined
                const cls = k === detailKey
                  ? 'flex items-center gap-2 rounded-[2px] border border-primary bg-primary/10 px-1.5 py-1 text-left text-[11px]'
                  : 'flex items-center gap-2 rounded-[2px] border border-input px-1.5 py-1 text-left text-[11px]'
                return (
                  <button key={k} onClick={() => pickDetailKey(k)} className={cls}>
                    <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-input bg-muted text-[9px] text-muted-foreground" style={style}>
                      {p ? '' : '未选'}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{DETAIL_LABEL[k]} · {DETAIL_EN[k]}</span>
                    {p && <span className="text-[10px] text-emerald-600">✓</span>}
                  </button>
                )
              })}
              <div className="mt-1 flex items-center justify-between">
                <button className="text-[10px] text-destructive/80 underline hover:text-destructive" onClick={() => clearDetail()}>全部清除</button>
                <Button size="sm" variant="outline" onClick={() => { setDetailOpen(false); setDetailVer((v) => v + 1) }}>完成</Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ImageViewer large imageUrl={zoom?.url || ''} open={Boolean(zoom)} onOpenChange={(o) => { if (!o) setZoom(null) }} title="资产大图 · 滚轮/双指缩放看细节" downloadName={zoom ? downloadFileName({ model: zoom.model, provider: zoom.provider, ts: zoom.ts, src: zoom.url, project: zoom.project || curProjectName }) : undefined} downloadProjectId={projectId} downloadProject={zoom?.project || curProjectName} />
    </div>
  )
}
