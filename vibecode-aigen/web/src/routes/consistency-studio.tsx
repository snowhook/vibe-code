/// 人物资产生成台：以「上传照片」为身份锚点，产出六大类专业角色设定图，
/// 全部以参考图做图生图锁脸，结果可存为资产、送入生成台作参考。
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'

import { BookmarkIcon, DownloadIcon, FolderIcon, LibraryBigIcon, LoaderIcon, PlusIcon, RefreshCwIcon, SaveIcon, SendIcon, Settings2Icon, TargetIcon, Trash2Icon, UploadIcon, UserRoundIcon, WandSparklesIcon } from 'lucide-react'
import { LibraryPicker } from '@/components/common/LibraryPicker'
import { ImageViewer } from '@/components/common/ImageViewer'
import { PageHeader } from '@/components/common/PageHeader'
import { PromptTransferButtons } from '@/components/common/PromptTransferButtons'
import { AiExpandButton } from '@/components/common/AiExpandButton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/lib/notifications'
import { downloadFileName } from '@/lib/fileNaming'
import { clearProjectFolder, downloadImage, pickProjectFolder, projectFolderName, rememberProjects, setCurrentProject } from '@/lib/projectFolder'
import { assetRunKey, clearAssetCtrl, getAssetCtrl, getAssetRun, patchAssetRun, setAssetCtrl, useAssetRun } from '@/lib/assetRunStore'
import { loadUserPresets, saveUserPresets, type PresetKind, type UserPresets } from '@/lib/userPresets'
import { useStudio } from '@/store/studioStore'
import { generateCharacterImage, PROVIDER_META } from '@/services/aiGenerator'
import { readLastGoodModel, rememberLastGoodModel } from '@/lib/lastModel'
import type { ImageProviderId, RecipeState } from '@/types/gallery'
import { BATCH_CONCURRENCY, batchId, poolRun, type BatchResult } from '@/lib/batchPool'
import {
  ASSET_CATEGORY_META, IDENTITY_MAX, addAssetImage, deleteAssetImage, deleteCharacter, joinRefList, loadAssetImages,
  loadCharacters, loadProjects, parseRefList, patchCharacter, saveCharacter, saveProject, sendRefsToStudio, uploadIdentity,
  type AssetImage, type AssetCategory, type AssetProject, type CharacterAsset, type CharacterProfile,
} from '@/lib/characterAssets'
import {
  PROPS_PRESET_SEED, PROPS_PRESET_EXTRA, WARDROBE_PRESETS, POSE_PRESETS, basePrompt, type BaseShot, expressionPrompt, headlessPrompt, posePrompt,
  macroPrompt, propsPrompt, turnaroundPrompt, wardrobePrompt, lookdevPrompt,
} from '@/lib/assetPrompts'
import { restDocGet, restDocPut } from '@/lib/aigenRest'
import { addGen } from '@/lib/genVault'
import { getArchiveContext, setArchiveContext } from '@/lib/archiveContext'

export const Route = createFileRoute('/consistency-studio')({
  staticData: { title: '人物资产生成台' },
  validateSearch: (s: Record<string, unknown>) => ({
    char: typeof s.char === 'string' && s.char ? s.char : undefined,
    proj: typeof s.proj === 'string' && s.proj ? s.proj : undefined,
    cat: typeof s.cat === 'string' && s.cat ? s.cat : undefined,
  }),
  component: AssetStudio,
})

const PROVIDERS: ImageProviderId[] = ['qwen', 'doubao', 'kling', 'minimax', 'gpt', 'gemini', 'custom']
interface Job { label: string; prompt: string; size?: string; refs?: string[]; pid?: ImageProviderId; model?: string }
/**点击任意资产图 → 大图放大查看（看细节）。由页面顶层提供 setter。*/
const BASE_SHOT_LABEL: Record<BaseShot, string> = { half: '半身像', close: '正脸特写', side: '侧脸', threequarter: '正侧面', back: '背面', full: '全身' }

const ZoomCtx = createContext<(img: { url: string; model?: string; provider?: string; project?: string }) => void>(() => {})

/** 单模块的生成/保存/已存资产状态。anchors 为身份参考图（最多 3 张上传照片，或基础定妆照）。 */
function useAssetModule(charId: string | undefined, category: AssetCategory, anchors: string[], pid: ImageProviderId, model: string) {
  const { apiConfig } = useStudio()
  const [saved, setSaved] = useState<AssetImage[]>([])
  // 生成状态放在模块级 store：切菜单（路由卸载）不会打断进行中的批次，回来继续看进度
  const runKey = assetRunKey(charId, category)
  const entry = useAssetRun(runKey)
  const results = entry.results
  const running = entry.running
  const progress = entry.progress
  const stopping = entry.stopping
  const setResults = (v: BatchResult[] | ((prev: BatchResult[]) => BatchResult[])) =>
    patchAssetRun(runKey, (e) => ({ ...e, results: typeof v === 'function' ? v(e.results) : v }))
  const setRunning = (v: boolean) => patchAssetRun(runKey, (e) => ({ ...e, running: v }))
  const setProgress = (v: { done: number; total: number } | null) => patchAssetRun(runKey, (e) => ({ ...e, progress: v }))
  const setStopping = (v: boolean) => patchAssetRun(runKey, (e) => ({ ...e, stopping: v }))

  const reload = async () => {
    if (!charId) { setSaved([]); return }
    try { setSaved((await loadAssetImages(charId)).filter((i) => i.category === category)) } catch { /* ignore */ }
  }
  useEffect(() => { void reload() }, [charId, category])

  /** 生成即入「生成库」（纯日志）：卡片删了库里仍有存档，只有去生成库二次删除才真删。
   *  kind='asset' + tag=角色名，库里可按来源/角色筛。 */
  const archiveAsset = (imageUrl: string, prompt: string, provider: string, model: string) => {
    void addGen({
      image: imageUrl,
      prompt: getArchiveContext().project ? `【${getArchiveContext().project}】${prompt}` : prompt,
      provider: String(provider),
      model,
      studio: 'custom',
      kind: 'asset',
      tag: getArchiveContext().tag,
      project: getArchiveContext().project,
    })
  }

  const run = async (jobs: Job[]) => {
    if (!charId) return toast.error('先创建/选择一个角色')
    if (!model) return toast.error('先在设置页填模型 ID')
    if (!jobs.length) return toast.error('还没有可生成的项：先勾选一个预置、从库里选，或写一句文字描述')
    if (running) return
    const init: BatchResult[] = jobs.map((j) => ({ id: batchId('as'), label: j.label, sublabel: j.model || model, prompt: j.prompt, provider: j.pid || pid, model: j.model || model, status: 'pending' }))
    const ctrl = new AbortController()
    setAssetCtrl(runKey, ctrl)
    setStopping(false)
    setResults(init); setRunning(true); setProgress({ done: 0, total: init.length })
    const settled = await poolRun(jobs, async (j, i) => {
      if (ctrl.signal.aborted) throw new Error('已停止')
      setResults((p) => p.map((x, k) => (k === i ? { ...x, status: 'running' } : x)))
      const extra = [
        ...anchors.map((u, k) => ({ id: `anchor${k}`, name: '身份', url: u })),
        ...(j.refs || []).map((u, k) => ({ id: `x${k}`, name: '服装', url: u })),
      ]
      const recipe: RecipeState = { portrait: null, costume: null, pose: null, extraImages: extra }
      const jPid = j.pid || pid
      const jModel = j.model || model
      const cfg = { ...apiConfig, activeProvider: jPid, providers: { ...apiConfig.providers, [jPid]: { ...apiConfig.providers[jPid], model: jModel } } }
      if (ctrl.signal.aborted) throw new Error('已停止')
      return generateCharacterImage({ recipe, prompt: j.prompt, config: cfg, size: j.size || 'auto', signal: ctrl.signal })
    }, BATCH_CONCURRENCY, (done, total) => setProgress({ done, total }))
    setResults((p) => p.map((x, i) => {
      const s = settled[i]
      if (ctrl.signal.aborted && !s.ok) return { ...x, status: 'error', error: '已停止' }
      return s.ok ? { ...x, status: 'done', imageUrl: s.value.imageUrl, model: s.value.modelUsed || x.model, provider: s.value.providerUsed } : { ...x, status: 'error', error: s.error }
    }))
    settled.forEach((s, i) => {
      if (s.ok) archiveAsset(s.value.imageUrl, init[i].prompt, s.value.providerUsed || String(init[i].provider), s.value.modelUsed || init[i].model)
    })
    setRunning(false); setStopping(false); clearAssetCtrl(runKey)
    const ok = settled.find((s) => s.ok)
    if (ok && ok.ok) rememberLastGoodModel(pid, ok.value.modelUsed || model)
    toast.success(`${ASSET_CATEGORY_META[category].name}：${settled.filter((s) => s.ok).length}/${jobs.length} 张成功`)
  }

  /** 改版：以「某张已生成/已存的图」为原图（图生图，第一张参考图），按文字要求改，而不是重新盲抽。 */
  const revise = async (sourceUrl: string, text: string, opts: { model?: string; count?: number } = {}) => {
    if (!charId) return toast.error('先创建/选择一个角色')
    const mdl = (opts.model || model || '').trim()
    if (!mdl) return toast.error('先选一个出图模型')
    const note = text.trim()
    if (!note) return toast.error('写一句改版要求，例：头发改成银白短发，其余不变')
    if (running) return
    const n = Math.max(1, Math.min(3, opts.count || 1))
    const meta = ASSET_CATEGORY_META[category]
    const prompt = `以参考图（第 1 张）为原图做「改版」，不是重新设计：${note}。要求：同一人物（五官、发际线、瞳色、肤色、体型与参考图一致）、同一服装与整体识别度；除上述改版要求涉及的部分外，构图、姿态、光线、背景与画幅尽量保持不变。模块基准：${meta.desc}`
    const init: BatchResult[] = Array.from({ length: n }, (_, i) => ({
      id: batchId('as'), label: n > 1 ? `改版 ${i + 1}` : '改版', sublabel: mdl, prompt, provider: pid, model: mdl, status: 'pending' as const,
    }))
    const ctrl = new AbortController()
    setAssetCtrl(runKey, ctrl)
    setStopping(false)
    setResults(init); setRunning(true); setProgress({ done: 0, total: n })
    const extra = [
      { id: 'src', name: '原图', url: sourceUrl },
      ...anchors.slice(0, 2).map((u, k) => ({ id: `a${k}`, name: '身份', url: u })),
    ]
    const recipe: RecipeState = { portrait: null, costume: null, pose: null, extraImages: extra }
    const cfg = { ...apiConfig, activeProvider: pid, providers: { ...apiConfig.providers, [pid]: { ...apiConfig.providers[pid], model: mdl } } }
    const settled = await poolRun(init, async (_x, i) => {
      if (ctrl.signal.aborted) throw new Error('已停止')
      setResults((p) => p.map((x, k) => (k === i ? { ...x, status: 'running' } : x)))
      return generateCharacterImage({ recipe, prompt, config: cfg, size: 'auto', signal: ctrl.signal })
    }, BATCH_CONCURRENCY, (done, total) => setProgress({ done, total }))
    setResults((p) => p.map((x, i) => {
      const s = settled[i]
      if (ctrl.signal.aborted && !s.ok) return { ...x, status: 'error', error: '已停止' }
      return s.ok ? { ...x, status: 'done', imageUrl: s.value.imageUrl, model: s.value.modelUsed || x.model, provider: s.value.providerUsed } : { ...x, status: 'error', error: s.error }
    }))
    settled.forEach((s, i) => {
      if (s.ok) archiveAsset(s.value.imageUrl, init[i].prompt, s.value.providerUsed || String(init[i].provider), s.value.modelUsed || init[i].model)
    })
    setRunning(false); setStopping(false); clearAssetCtrl(runKey)
    const ok = settled.find((s) => s.ok)
    if (ok && ok.ok) rememberLastGoodModel(pid, ok.value.modelUsed || mdl)
    if (ctrl.signal.aborted) toast.success('已停止')
    else toast.success(`改版：${settled.filter((s) => s.ok).length}/${n} 张成功`)
  }

  const save = async (r: BatchResult): Promise<AssetImage | null> => {
    if (!charId || !r.imageUrl) return null
    const img: AssetImage = { id: batchId('asset'), character_id: charId, category, label: r.label, url: r.imageUrl, thumb: r.imageUrl, prompt: r.prompt, provider: String(r.provider), model: r.model, ts: Date.now() }
    try {
      await addAssetImage(img)
      if (category === 'base') await patchCharacter(charId, { cover: img.url, cover_thumb: img.url, cover_from: 'base' })
      setResults((p) => p.map((x) => (x.id === r.id ? { ...x, saved: true } : x)))
      await reload()
      toast.success('已存为角色资产')
      return img
    } catch (e) { toast.error(`保存失败：${String((e as Error)?.message || e)}`); return null }
  }

  const stop = () => { const c = getAssetCtrl(runKey); if (!c) return; setStopping(true); c.abort() }
  const discard = (id: string) => setResults((p) => p.filter((x) => x.id !== id))
  const removeSaved = async (id: string) => { await deleteAssetImage(id); await reload() }
  return { saved, results, running, stopping, progress, run, revise, stop, discard, save, removeSaved, setResults }
}

function AssetImageGrid({ images, onRemove, onSend, onRevise, project, projectId, coverUrl, onSetCover }: { images: AssetImage[]; onRemove: (id: string) => void; onSend: (url: string) => void; onRevise?: (url: string, label: string) => void; project?: string; projectId?: string; coverUrl?: string; onSetCover?: (url: string, meta?: { pid?: string; model?: string }) => void }) {
  const onZoom = useContext(ZoomCtx)
  if (!images.length) return <p className="text-[11px] text-muted-foreground">暂无已存资产。</p>
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
      {images.map((im) => (
        <div key={im.id} className="glass-card overflow-hidden rounded-[2px] border">
          <button className="block w-full" onClick={() => onZoom({ url: im.url, model: im.model, provider: im.provider, project })} title={`${im.label} · 点击放大看细节`}>
            <img src={im.thumb || im.url} alt={im.label} loading="lazy" decoding="async" className="aspect-square w-full bg-muted object-contain" />
          </button>
          <div className="flex items-center justify-between gap-1 p-1">
            <span className="truncate text-[10px] text-muted-foreground" title={im.label}>{im.label}</span>
            <span className="flex shrink-0 gap-0.5">
              <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="改版生成（以这张为原图）" onClick={() => onRevise?.(im.url, im.label)}><RefreshCwIcon className="size-3" /></button>
              {onSetCover && coverUrl !== im.url && <button className="rounded p-0.5 text-amber-600 hover:text-amber-700" title="设为身份锚点（并把出图模型锁定为这张的模型）" onClick={() => onSetCover(im.url, { pid: im.provider, model: im.model })}><TargetIcon className="size-3" /></button>}
              {onSetCover && coverUrl === im.url && <span className="rounded bg-emerald-600/10 px-1 text-[9px] leading-4 text-emerald-700" title="当前身份锚点">锚点</span>}
              <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="送入生成台" onClick={() => onSend(im.url)}><SendIcon className="size-3" /></button>
              <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="下载（进项目目录；文件名带项目缩写与模型）" onClick={() => void downloadImage({ url: im.url, model: im.model, provider: im.provider, ts: im.ts, projectId, project })}><DownloadIcon className="size-3" /></button>
              <button className="rounded p-0.5 text-muted-foreground hover:text-destructive" title="删除" onClick={() => onRemove(im.id)}><Trash2Icon className="size-3" /></button>
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

function ModuleCard({ category, hook, options, getJobs, anchors, desc, model, project, projectId, onBaseSaved, onRevise, coverUrl, onSetCover }: {
  category: AssetCategory
  hook: ReturnType<typeof useAssetModule>
  options?: ReactNode
  getJobs: () => Job[]
  anchors: string[]
  project?: string
  projectId?: string
  desc: string
  model: string
  onBaseSaved?: (img: AssetImage) => void
  onRevise?: (category: AssetCategory, url: string, label: string) => void
  /** 基础定妆照：当前身份锚点（cover） */
  coverUrl?: string
  /** 基础定妆照：把某张图设为身份锚点 */
  onSetCover?: (url: string, meta?: { pid?: string; model?: string }) => void
}) {
  const meta = ASSET_CATEGORY_META[category]
  const { results, running, progress, saved } = hook
  const onZoom = useContext(ZoomCtx)
  const hasAnchor = anchors.length > 0
  const canRun = !!model && (hasAnchor || !!desc.trim())
  return (
    <section id={`module-${category}`} className="glass-card flex scroll-mt-16 flex-col gap-2.5 rounded-[2px] border p-3">
      <div>
        <h2 className="text-sm font-semibold">{meta.name}</h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{meta.desc}</p>
      </div>
      {options}
      {!hasAnchor && !desc.trim() && <p className="text-[11px] text-amber-600">上传照片（最多 3 张）或填写文字描述后即可生成。</p>}
      {!hasAnchor && !!desc.trim() && <p className="text-[11px] text-muted-foreground">纯文字描述出图（无参考图），按描述塑造人物。</p>}
      {hasAnchor && <p className="text-[11px] text-muted-foreground">参考图 {anchors.length} 张{anchors.length === 1 && category !== 'base' ? '（基础定妆照作身份锚点）' : ''}</p>}
      <div className="flex items-center gap-2">
        <Button size="sm" className="h-8" disabled={running || !canRun} onClick={() => void hook.run(getJobs())}>
          {running ? <LoaderIcon className="size-3.5 animate-spin" /> : <WandSparklesIcon className="size-3.5" />}
          {running ? `生成中 ${progress?.done ?? 0}/${progress?.total ?? ''}` : `生成${meta.name}`}
        </Button>
        {running && (
          <Button size="sm" variant="outline" className="h-8 px-2 text-[11px]" onClick={() => hook.stop()} disabled={hook.stopping}>
            {hook.stopping ? '停止中…' : '停止生成'}
          </Button>
        )}
      </div>
      {results.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {results.map((r) => (
            <div key={r.id} className="glass-card overflow-hidden rounded-[2px] border">
              {r.status === 'done' && r.imageUrl ? (
                <button className="block w-full" onClick={() => onZoom({ url: r.imageUrl!, model: r.model, provider: String(r.provider), project })} title={`${r.label} · 点击放大看细节`}>
                  <img src={r.imageUrl} alt={r.label} className="aspect-square w-full bg-muted object-contain" />
                </button>
              ) : (
                <div className="flex aspect-square w-full items-center justify-center bg-muted p-2 text-center text-[10px] text-muted-foreground">
                  {r.status === 'error' ? <span className="text-destructive">{r.error}</span> : r.status === 'running' ? <LoaderIcon className="size-4 animate-spin" /> : '等待中'}
                </div>
              )}
              <div className="flex items-center justify-between gap-1 p-1">
                <span className="truncate text-[10px]" title={r.label}>{r.label}</span>
                {r.status === 'done' && r.imageUrl && (
                  <span className="flex shrink-0 gap-0.5">
                    <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" disabled={r.saved} title={r.saved ? '已保存' : '存为资产'} onClick={async () => { const img = await hook.save(r); if (img && category === 'base') onBaseSaved?.(img) }}>
                      <SaveIcon className={`size-3 ${r.saved ? 'text-emerald-600' : ''}`} />
                    </button>
                    <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="改版生成（以这张为原图，可加文字要求再抽卡）" onClick={() => onRevise?.(category, r.imageUrl!, r.label)}><RefreshCwIcon className="size-3" /></button>
                    {onSetCover && r.imageUrl && coverUrl !== r.imageUrl && <button className="rounded p-0.5 text-amber-600 hover:text-amber-700" title="设为身份锚点（并把出图模型锁定为这张的模型）" onClick={() => onSetCover(r.imageUrl!, { pid: String(r.provider), model: r.model })}><TargetIcon className="size-3" /></button>}
                    <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="送入生成台" onClick={() => sendRefsToStudio([r.imageUrl!])}><SendIcon className="size-3" /></button>
                    <button className="rounded p-0.5 text-muted-foreground hover:text-foreground" title="下载（进项目目录；文件名带项目缩写与模型）" onClick={() => r.imageUrl && void downloadImage({ url: r.imageUrl, model: r.model, provider: String(r.provider), projectId, project })}><DownloadIcon className="size-3" /></button>
                  </span>
                )}
                <button className="rounded p-0.5 text-muted-foreground hover:text-destructive" title="移除这张（不保存）" onClick={() => hook.discard(r.id)}><Trash2Icon className="size-3" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div>
        <div className="mb-1 text-[11px] font-semibold text-muted-foreground">已存资产（{saved.length}）</div>
        <AssetImageGrid images={saved} project={project} projectId={projectId} onRemove={(id) => void hook.removeSaved(id)} onRevise={(u, l) => onRevise?.(category, u, l)} coverUrl={coverUrl} onSetCover={onSetCover} onSend={(u) => { sendRefsToStudio([u]); toast.success('已送入自由生成台参考图') }} />
      </div>
    </section>
  )
}

// ── 工作区缓存：切菜单 / 刷新都不丢（本浏览器 localStorage）──
const AS_LS = 'aigen_asset_studio_v1'
type PickRef = { id: string; name: string; url: string; thumb?: string }
type AssetBoot = {
  projectId?: string
  draft?: CharacterAsset | null
  baseShots?: BaseShot[]
  lookdevCount?: number
  wardrobeCostumes?: PickRef[]
  exprGrid?: 6 | 9
  turnAspect?: '16:9' | '4:3'
  headAspect?: '16:9' | '4:3'
  headlessCostumes?: PickRef[]
  headlessOutfit?: string
  wardrobeSel?: string[]
  poseSel?: string[]
  poseCustom?: string
  poseRefs?: PickRef[]
  wardrobeCustom?: string
  propsItems?: { id: string; name: string; detail: string }[]
  results?: Partial<Record<AssetCategory, BatchResult[]>>
  /** 人物参数开关：profileOff=true 表示"不写进提示词"；profileSensitive=true 表示三围/罩杯也写 */
  profileOff?: boolean
  profileSensitive?: boolean
  /** 形象探索：只按文字（忽略已上传照片）；每个候选换一个厂商模型 */
  lookdevTextOnly?: boolean
  lookdevMix?: boolean
  lookdevPicks?: { pid: string; model: string }[]
}
function readAssetBoot(): AssetBoot {
  try {
    const raw = window.localStorage.getItem(AS_LS)
    return raw ? (JSON.parse(raw) as AssetBoot) : {}
  } catch {
    return {}
  }
}
function AssetStudio() {
  const { apiConfig } = useStudio()
  const [lastGood] = useState(() => readLastGoodModel())
  const [boot] = useState(() => readAssetBoot())
  const [characters, setCharacters] = useState<CharacterAsset[]>([])
  const [projects, setProjects] = useState<AssetProject[]>([])
  const [projectId, setProjectId] = useState<string>(boot.projectId || '')
  /** 本项目的下载目录名（未设置则空，下载走浏览器默认） */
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
  const [draft, setDraft] = useState<CharacterAsset | null>(boot.draft || null)
  const [pid, setPid] = useState<ImageProviderId>(() => (lastGood.pid && PROVIDERS.includes(lastGood.pid) ? lastGood.pid : apiConfig.activeProvider === 'comfyui' ? 'qwen' : apiConfig.activeProvider))
  const [model, setModel] = useState('')
  const [uploading, setUploading] = useState(false)
  // 模块选项
  const [baseShots, setBaseShots] = useState<BaseShot[]>(boot.baseShots && boot.baseShots.length >= 5 ? ['half'] : (boot.baseShots ?? ['half']))
  /** 定妆照抽卡张数：每种取景各抽几张 —— 用文字描述做身份时，靠它挑一张最像的 */
  const [wardrobeCostumes, setWardrobeCostumes] = useState<{ id: string; name: string; url: string; thumb?: string }[]>(boot.wardrobeCostumes || [])
  /** 形象探索抽卡张数（定形象阶段，默认 2 张挑一张） */
  const [lookdevCount, setLookdevCount] = useState<number>(Math.min(6, Math.max(1, Number(boot.lookdevCount) || 1)))
  /** 只按文字探索（不喂上传照片）：想换不同长相时必须打开 */
  const [lookdevTextOnly, setLookdevTextOnly] = useState(boot.lookdevTextOnly === true)
  /** 每个候选换一个已配置的厂商模型：不同模型必然给出不同长相，最省心的换脸办法 */
  /** 形象探索的候选模型：第 i 张用第 i 个，不足循环；为空则全用「出图模型」那一个 */
  const [lookdevPicks, setLookdevPicks] = useState<{ pid: ImageProviderId; model: string }[]>(
    (boot.lookdevPicks || []).filter((x) => x && x.pid).map((x) => ({ pid: x.pid as ImageProviderId, model: x.model || '' })),
  )
  const [identityPickerOpen, setIdentityPickerOpen] = useState(false)
  const [costumePickerOpen, setCostumePickerOpen] = useState(false)
  const [costumeUploading, setCostumeUploading] = useState(false)
  const onUploadCostume = async (file: File) => {
    setCostumeUploading(true)
    try {
      const { url, thumb } = await uploadIdentity(file)
      setWardrobeCostumes((cur) => [...cur, { id: batchId('cu'), name: file.name.replace(/\.[^.]+$/, '') || '上传服装', url, thumb }])
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) } finally { setCostumeUploading(false) }
  }
  const [exprGrid, setExprGrid] = useState<6 | 9>(boot.exprGrid || 9)
  const [turnAspect, setTurnAspect] = useState<'16:9' | '4:3'>(boot.turnAspect || '16:9')
  const [headAspect, setHeadAspect] = useState<'16:9' | '4:3'>(boot.headAspect || '16:9')
  // 无头服装表的服装来源：默认跟随身份参考图；可另选服饰库/文字指定
  const [headlessCostumes, setHeadlessCostumes] = useState<{ id: string; name: string; url: string; thumb?: string }[]>(boot.headlessCostumes || [])
  const [headlessOutfit, setHeadlessOutfit] = useState(boot.headlessOutfit || '')
  const [headlessPickerOpen, setHeadlessPickerOpen] = useState(false)
  const [wardrobeSel, setWardrobeSel] = useState<string[]>(boot.wardrobeSel || [])
  const [poseSel, setPoseSel] = useState<string[]>(boot.poseSel || [])
  const [poseCustom, setPoseCustom] = useState(boot.poseCustom || '')
  /** 用户自定义的姿势/服装预设（云端 doc，可命名可删） */
  const [uPresets, setUPresets] = useState<UserPresets>({ pose: [], outfit: [] })
  const uVerRef = useRef(0)
  useEffect(() => {
    void loadUserPresets().then(({ data, ver }) => { setUPresets(data); uVerRef.current = ver })
  }, [])
  const persistUPresets = async (next: UserPresets) => {
    setUPresets(next)
    try { uVerRef.current = await saveUserPresets(next, uVerRef.current) } catch { toast.error('预设没存上（网络/离线？）重试一次') }
  }
  /** 把当前自定义文字存成一条带标签的预设 */
  const saveNamedPreset = async (kind: PresetKind, text: string) => {
    const body = text.trim()
    if (!body) return toast.error(kind === 'pose' ? '先在下面写好姿势描述，再存为预设' : '先写好服装描述，再存为预设')
    const label = (window.prompt(kind === 'pose' ? '给这条姿势预设起个名字（例：单膝跪地）' : '给这条服装预设起个名字（例：战术风衣）', body.slice(0, 12)) || '').trim()
    if (!label) return
    const rest = uPresets[kind].filter((x) => x.label !== label)
    await persistUPresets({ ...uPresets, [kind]: [...rest, { label, text: body }] })
    toast.success('已存进预设库：' + label)
  }
  const removeNamedPreset = async (kind: PresetKind, label: string) => {
    await persistUPresets({ ...uPresets, [kind]: uPresets[kind].filter((x) => x.label !== label) })
    toast.success('已删除预设：' + label)
  }
  const [poseRefs, setPoseRefs] = useState<{ id: string; name: string; url: string; thumb?: string }[]>(boot.poseRefs || [])
  const [posePickerOpen, setPosePickerOpen] = useState(false)
  const [wardrobeCustom, setWardrobeCustom] = useState(boot.wardrobeCustom || '')
  const [propsItems, setPropsItems] = useState<{ id: string; name: string; detail: string }[]>(boot.propsItems || [])
  // 道具预置描述：存服务端 doc prop_presets（数据库），首次用种子写入；可增/改/删
  const [propPresets, setPropPresets] = useState<{ name: string; detail: string }[]>([])
  const [propPresetsVer, setPropPresetsVer] = useState(0)
  const [hiddenVer, setHiddenVer] = useState(0)
  const [presetMgrOpen, setPresetMgrOpen] = useState(false)
  const [mgrDraft, setMgrDraft] = useState<{ name: string; detail: string }[]>([])
  const [zoom, setZoom] = useState<{ url: string; model?: string; provider?: string; project?: string } | null>(null)
  useEffect(() => {
    void (async () => {
      try {
        const [r, hr] = await Promise.all([restDocGet('prop_presets'), restDocGet('prop_presets_hidden')])
        const existing = r && Array.isArray(r.value) ? (r.value as { name: string; detail: string }[]) : []
        const hidden = new Set(hr && Array.isArray(hr.value) ? (hr.value as string[]) : [])
        if (hr) setHiddenVer(hr.ver)
        // 种子与数据库按「名称+描述」并集：同一道具可有多条变体；库里的保留，缺的种子变体补回（已删的除外）
        const pk = (p: { name: string; detail: string }) => (p.name || '').trim() + "||" + (p.detail || '').trim()
        const have = new Set(existing.map(pk))
        const merged = [...existing, ...[...PROPS_PRESET_SEED, ...PROPS_PRESET_EXTRA].filter((s) => !have.has(pk(s)) && !hidden.has(pk(s)))]
        setPropPresets(merged)
        if (!r || merged.length !== existing.length) {
          const w = await restDocPut('prop_presets', merged, r?.ver ?? 0)
          if (w.ok) setPropPresetsVer(w.ver)
        } else if (r) setPropPresetsVer(r.ver)
      } catch { setPropPresets([...PROPS_PRESET_SEED, ...PROPS_PRESET_EXTRA]) }
    })()
  }, [])
  const persistPropPresets = async (next: { name: string; detail: string }[]) => {
    setPropPresets(next)
    try {
      const r = await restDocPut('prop_presets', next, propPresetsVer)
      if (r.ok) setPropPresetsVer(r.ver)
      // 删掉的内置种子记进 hidden，否则下次加载种子又会被并回来（与场景台共享同一份库）
      const seed = [...PROPS_PRESET_SEED, ...PROPS_PRESET_EXTRA]
      const kept = new Set(next.map((p) => `${p.name.trim()}||${p.detail.trim()}`))
      const hidden = seed.map((p) => `${p.name.trim()}||${p.detail.trim()}`).filter((k) => !kept.has(k))
      const hr = await restDocPut('prop_presets_hidden', hidden, hiddenVer)
      if (hr.ok) setHiddenVer(hr.ver)
    } catch { /* 静默 */ }
  }
  const savePropPreset = (name: string, detail: string) => {
    const n = name.trim(); const d = detail.trim()
    if (!n) return toast.error('先填道具名再存预置')
    if (propPresets.some((p) => p.name === n && p.detail === d)) return toast.success('该描述变体已在预置中')
    const next = [...propPresets, { name: n, detail: d }]
    void persistPropPresets(next)
    toast.success(`已存预置变体「${n}」`)
  }
  const openPresetMgr = () => { setMgrDraft(propPresets.map((p) => ({ ...p }))); setPresetMgrOpen(true) }
  const patchMgr = (i: number, patch: Partial<{ name: string; detail: string }>) => setMgrDraft((cur) => cur.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const saveMgr = () => {
    const clean = mgrDraft.map((p) => ({ name: p.name.trim(), detail: p.detail.trim() })).filter((p) => p.name)
    const seen = new Set<string>(); const dedup = clean.filter((p) => { const k = p.name + "||" + p.detail; if (seen.has(k)) return false; seen.add(k); return true })
    void persistPropPresets(dedup); setPresetMgrOpen(false); toast.success(`已保存 ${dedup.length} 条预置变体`)
  }

  const reloadChars = async (pidArg?: string) => { try { setCharacters(await loadCharacters((pidArg ?? projectId) || undefined)) } catch { /* ignore */ } }
  const reloadProjects = async () => {
    try {
      const ps = await loadProjects()
      rememberProjects(ps)
      setProjects(ps)
      setProjectId((cur) => cur || ps[0]?.id || '')
      return ps
    } catch { return [] }
  }
  const search = Route.useSearch()
  useEffect(() => {
    void (async () => {
      const ps = await reloadProjects()
      const targetProj = search.proj && ps.some((p) => p.id === search.proj) ? search.proj : (ps[0]?.id || '')
      setProjectId(targetProj)
      const cs = targetProj ? await loadCharacters(targetProj) : []
      setCharacters(cs)
      const target = search.char ? cs.find((c) => c.id === search.char) : undefined
      if (target) setDraft(target)
      if (search.cat) setTimeout(() => document.getElementById(`module-${search.cat}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const switchProject = (id: string) => { setProjectId(id); setCurrentProject(id); setDraft(null); void reloadChars(id); clearAllResults() }
  const newProject = async () => {
    const name = (window.prompt('新项目名称（一个项目下可建多个角色）：', `项目 ${projects.length + 1}`) || '').trim()
    if (!name) return
    const p: AssetProject = { id: batchId('proj'), ts: Date.now(), name }
    try { await saveProject(p); await reloadProjects(); switchProject(p.id); toast.success(`项目「${name}」已创建`) } catch (e) { toast.error(String((e as Error)?.message || e)) }
  }

  const models = useMemo(() => {
    const p = apiConfig.providers[pid]
    const hidden = p.hiddenModels ?? []
    if (pid === 'custom') return Array.from(new Set([p.customModel || p.model, model].filter(Boolean)))
    const pool = (p.modelPool ?? []).filter((id) => id && !hidden.includes(id))
    const base = pool.length ? pool : PROVIDER_META[pid].models.map((m) => m.value).filter((v) => v !== 'custom' && !hidden.includes(v))
    return Array.from(new Set([...base, p.model, model].filter((m) => m && !hidden.includes(m))))
  }, [apiConfig, pid, model])
  const curModel = models.includes(model) ? model : (models[0] || '')
  /** 任意厂商的候选模型（含自定义池 / 隐藏过滤），给「候选模型」行用 */
  const modelsOf = (p: ImageProviderId): string[] => {
    const cfg = apiConfig.providers[p]
    const hidden = cfg?.hiddenModels ?? []
    if (p === 'custom') return Array.from(new Set([cfg?.customModel || cfg?.model, model].filter(Boolean))) as string[]
    const pool = (cfg?.modelPool ?? []).filter((id) => id && !hidden.includes(id))
    const base = pool.length ? pool : (PROVIDER_META[p]?.models || []).map((m) => m.value).filter((v) => v !== 'custom' && !hidden.includes(v))
    return Array.from(new Set([...base, cfg?.model].filter((m) => m && !hidden.includes(m)))) as string[]
  }
  const configuredPids = PROVIDERS.filter((x) => !!apiConfig.providers[x]?.apiKey)
  /** 形象探索默认模型阶梯（没手选模型时按张数取前 N 个）：1 豆包 / 2 +Gemini / 3 +千问 / 4 +可灵 / 5 +MiniMax */
  const LOOKDEV_LADDER: ImageProviderId[] = ['doubao', 'gemini', 'qwen', 'kling', 'minimax']
  const autoLookdevPicks = (n: number): { pid: ImageProviderId; model: string }[] => {
    const seq = LOOKDEV_LADDER.filter((p) => !!apiConfig.providers[p]?.apiKey)
    if (!seq.length) return []
    return Array.from({ length: n }, (_, i) => {
      const q = seq[i % seq.length]
      return { pid: q, model: apiConfig.providers[q]?.model || modelsOf(q)[0] || '' }
    })
  }

  const charId = draft?.id
  /** 身份锚点（最多 3 张上传照片） */
  const identityRefs = parseRefList(draft?.identity)
  const identityThumbs = parseRefList(draft?.identity_thumb)
  /**
   * 每个模块的参考图：
   * - 基础定妆照：用上传的身份照片（最多 3 张）。
   * - 其它模块（三视图 / 无头服装表 / 特写 / 表情 / 换装 / 道具）：没给别的参考图时，以「基础定妆照」为身份锚点（它才是"基因锚点"）；
   *   还没有定妆照时退回用上传照片。
   */
  const anchorFor = (c: AssetCategory): string[] => {
    // 形象探索只看上传照片/文字：不拿已有锚点喂它，否则探索不出新东西
    if (c === 'lookdev') return lookdevTextOnly ? [] : identityRefs.slice(0, IDENTITY_MAX)
    if (c === 'base') return (identityRefs.length ? identityRefs : (draft?.cover ? [draft.cover] : [])).slice(0, IDENTITY_MAX)
    return (draft?.cover ? [draft.cover] : identityRefs).slice(0, IDENTITY_MAX)
  }
  const descRaw = draft?.descr || ''
  /** 人物参数（选填）：safe 字段默认进提示词；三围/罩杯单独开关（部分模型会拦敏感词） */
  const [profileInPrompt, setProfileInPrompt] = useState(boot.profileOff !== true)
  const [profileSensitive, setProfileSensitive] = useState(Boolean(boot.profileSensitive))
  const profile = draft?.profile || {}
  const patchProfile = (patch: Partial<CharacterProfile>) => setDraft((d) => ({ ...(d || { id: '', ts: Date.now(), name: '' }), profile: { ...(d?.profile || {}), ...patch } }))
  const profileClause = (() => {
    if (!profileInPrompt) return ''
    const bits: string[] = []
    if (profile.age) bits.push(profile.age + ' 岁')
    if (profile.job) bits.push(profile.job)
    if (profile.height) bits.push('身高 ' + profile.height + 'cm')
    if (profile.weight) bits.push('体重 ' + profile.weight + 'kg')
    if (profile.body) bits.push('体型' + profile.body)
    if (profileSensitive) {
      if (profile.bust) bits.push('胸围 ' + profile.bust)
      if (profile.waist) bits.push('腰围 ' + profile.waist)
      if (profile.hip) bits.push('臀围 ' + profile.hip)
      if (profile.cup) bits.push(profile.cup + ' 罩杯')
    }
    return bits.filter(Boolean).join('，')
  })()
  /** 真正送进提示词的人物描述（原文 + 参数）：下面所有 getJobs 用的都是它 */
  const desc = [descRaw, profileClause].filter((x) => x && x.trim()).join('，')
  /** 当前项目名（下载文件名里取它的前两个字做拼音缩写，例：星港系列 -> XG） */
  const projectName = projects.find((p) => p.id === (draft?.project_id || projectId))?.name || ''
  // 生成库归档用：hook 里拿不到角色/项目名，这里每次渲染同步一份
  setArchiveContext({ tag: draft?.name || undefined, project: projectName || undefined })


  const lookdev = useAssetModule(charId, 'lookdev', anchorFor('lookdev'), pid, curModel)
  const base = useAssetModule(charId, 'base', anchorFor('base'), pid, curModel)

  /** 手动指定身份锚点：点任意一张形象探索/已存资产的「设为锚点」（记录来源，首页「最新入库人物」只取形象探索选定的） */
  const setCover = (url: string, meta?: { pid?: string; model?: string }) => {
    setDraft((d) => ({ ...(d || { id: '', ts: Date.now(), name: '' }), cover: url, cover_thumb: url, cover_from: 'lookdev' }))
    if (draft?.id) void patchCharacter(draft.id, { cover: url, cover_thumb: url, cover_from: 'lookdev' }).then(() => void reloadChars())
    // 锁定出图模型：这张是谁出的，后面所有模块就都用谁 —— 跨图一致性最稳
    const mp = meta?.pid && (PROVIDERS as string[]).includes(meta.pid) ? (meta.pid as ImageProviderId) : undefined
    if (mp) {
      setPid(mp)
      if (meta?.model) setModel(meta.model)
      if (meta?.model) rememberLastGoodModel(mp, meta.model)
      toast.success('已设为身份锚点，出图模型锁定为 ' + (PROVIDER_META[mp].shortName || mp) + (meta?.model ? ' · ' + meta.model : '') + '（后面所有模块都用它）')
    } else {
      toast.success('已设为身份锚点：三视图 / 无头 / 特写 / 表情 / 换装 / 姿势 / 道具 都以它为准')
    }
  }
  /** 抽卡出来的第一张好图自动成为定妆照：不必先「选择」才能往下做，点其它图的「存为资产」可换 */
  const autoCoverRef = useRef('')
  useEffect(() => {
    if (draft?.cover) return
    const first = base.results.find((r) => r.status === 'done' && r.imageUrl)
    if (!first?.imageUrl || autoCoverRef.current === first.id) return
    autoCoverRef.current = first.id
    const url = first.imageUrl
    setDraft((d) => ({ ...(d || { id: '', ts: Date.now(), name: '' }), cover: url, cover_thumb: url, cover_from: 'base' }))
    if (draft?.id) void patchCharacter(draft.id, { cover: url, cover_thumb: url, cover_from: 'base' }).then(() => void reloadChars())
    toast.success(`已自动把「${first.label}」设为定妆照（点其它图的「存为资产」可切换）`)
  }, [base.results, draft?.cover, draft?.id])
  const turnaround = useAssetModule(charId, 'turnaround', anchorFor('turnaround'), pid, curModel)
  const headless = useAssetModule(charId, 'headless', anchorFor('headless'), pid, curModel)
  const macro = useAssetModule(charId, 'macro', anchorFor('macro'), pid, curModel)
  const expression = useAssetModule(charId, 'expression', anchorFor('expression'), pid, curModel)
  const wardrobe = useAssetModule(charId, 'wardrobe', anchorFor('wardrobe'), pid, curModel)
  const pose = useAssetModule(charId, 'pose', anchorFor('pose'), pid, curModel)
  const props = useAssetModule(charId, 'props', anchorFor('props'), pid, curModel)
  /** 清空所有模块的「临时生成结果」（只清工作区，不动已存资产） */
  const clearAllResults = () => {
    for (const h of [lookdev, base, turnaround, headless, macro, expression, wardrobe, pose, props]) h.setResults([])
    // 换装模块的"要换什么衣服"也是上一轮角色的输入，一并清掉（避免拿旧服装去生新角色）
    setWardrobeCustom('')
    setWardrobeSel([])
    setWardrobeCostumes([])
  }

  /** 改版生成：以某张图为原图（图生图），加文字要求后重新抽卡 */
  const hooksByCat: Partial<Record<AssetCategory, ReturnType<typeof useAssetModule>>> = { lookdev, base, turnaround, headless, macro, expression, wardrobe, pose, props }
  // 存盘：任何输入/结果变化都写回本机，切菜单或刷新回来原样恢复
  useEffect(() => {
    const payload: AssetBoot = {
      projectId, draft, baseShots, lookdevCount, lookdevTextOnly, lookdevPicks, wardrobeCostumes, profileOff: !profileInPrompt, profileSensitive, exprGrid, turnAspect, headAspect,
      headlessCostumes, headlessOutfit, wardrobeSel, poseSel, poseCustom, poseRefs, wardrobeCustom, propsItems,
      results: {
        base: base.results, turnaround: turnaround.results, headless: headless.results, macro: macro.results,
        expression: expression.results, wardrobe: wardrobe.results, pose: pose.results, props: props.results,
      },
    }
    try {
      window.localStorage.setItem(AS_LS, JSON.stringify(payload))
    } catch {
      // 配额满（结果里可能带很大的 dataURL）：退一步只存输入，别把整个缓存搞丢
      try { window.localStorage.setItem(AS_LS, JSON.stringify({ ...payload, results: undefined })) } catch { /* 彻底满，放弃 */ }
    }
  }, [projectId, draft, baseShots, lookdevCount, lookdevTextOnly, lookdevPicks, wardrobeCostumes, profileInPrompt, profileSensitive, exprGrid, turnAspect, headAspect, headlessCostumes, headlessOutfit, wardrobeSel, poseSel, poseCustom, poseRefs, wardrobeCustom, propsItems,
    base.results, turnaround.results, headless.results, macro.results, expression.results, wardrobe.results, pose.results, props.results])

  // 恢复上次结果（把当时没跑完的卡片标成可重试，不会一直转圈）
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const saved = boot.results
    if (!saved) return
    for (const key of Object.keys(saved) as AssetCategory[]) {
      const rows = saved[key]
      const h = hooksByCat[key]
      if (!h || !rows || !rows.length) continue
      // store 里已有更新的结果（比如刚切菜单时那批还在跑）→ 别用旧的本地缓存覆盖它
      if (getAssetRun(assetRunKey(charId, key)).results.length > 0) continue
      h.setResults(rows.map((r) => (r.status === 'running' || r.status === 'pending'
        ? { ...r, status: 'error' as const, error: '上次生成未完成（切页面/刷新中断），可重新生成' }
        : r)))
    }
  }, [])
  const [reviseTarget, setReviseTarget] = useState<{ cat: AssetCategory; url: string; label: string } | null>(null)
  const [reviseText, setReviseText] = useState('')
  const [reviseCount, setReviseCount] = useState(1)
  const [reviseModel, setReviseModel] = useState('')
  const openRevise = (cat: AssetCategory, url: string, label: string) => {
    setReviseTarget({ cat, url, label }); setReviseText(''); setReviseCount(1); setReviseModel(curModel)
  }
  const submitRevise = () => {
    if (!reviseTarget) return
    void hooksByCat[reviseTarget.cat]?.revise(reviseTarget.url, reviseText, { model: reviseModel || curModel, count: reviseCount })
    setReviseTarget(null)
  }

  const newChar = () => { setDraft({ id: '', ts: Date.now(), name: '', descr: '', project_id: projectId || undefined }); clearAllResults() }
  const selectChar = (c: CharacterAsset) => { setDraft({ ...c }); clearAllResults() }
  const saveDraft = async () => {
    if (!draft) return
    if (!draft.name.trim()) return toast.error('给角色起个名字')
    const isNew = !draft.id
    const c: CharacterAsset = { ...draft, name: draft.name.trim(), id: draft.id || batchId('char'), ts: draft.ts || Date.now(), project_id: draft.project_id || projectId || undefined }
    try {
      await saveCharacter(c); setDraft(c); await reloadChars()
      // 新角色存盘后，把上一轮的生成结果清空（已「存为资产」的图在库里，不受影响）
      if (isNew) { clearAllResults(); toast.success('角色已保存 · 已清空上一轮的临时生成图（已存资产不受影响）') }
      else toast.success('角色已保存')
    } catch (e) { toast.error(`保存失败：${String((e as Error)?.message || e)}`) }
  }
  const removeChar = async () => {
    if (!draft?.id) return
    await deleteCharacter(draft.id); setDraft(null); await reloadChars(); toast.success('角色及其资产已删除')
  }
  const onUploadMany = async (files: File[]) => {
    if (!files.length) return
    const room = IDENTITY_MAX - identityRefs.length
    if (room <= 0) return toast.error(`身份照片最多 ${IDENTITY_MAX} 张`)
    setUploading(true)
    try {
      const picked = files.slice(0, room)
      const added: { url: string; thumb?: string }[] = []
      for (const f of picked) {
        try { added.push(await uploadIdentity(f)) } catch (e) { toast.error(String((e as Error)?.message || e)) }
      }
      if (!added.length) return
      setDraft((d) => {
        const base = d || { id: '', ts: Date.now(), name: '' }
        const refs = [...parseRefList(base.identity), ...added.map((a) => a.url)].slice(0, IDENTITY_MAX)
        const thumbs = [...parseRefList(base.identity_thumb), ...added.map((a) => a.thumb || a.url)].slice(0, IDENTITY_MAX)
        return { ...base, identity: joinRefList(refs), identity_thumb: joinRefList(thumbs) }
      })
      toast.success(`身份照片已上传 ${added.length} 张（共 ${Math.min(IDENTITY_MAX, identityRefs.length + added.length)}/${IDENTITY_MAX}）`)
    } finally { setUploading(false) }
  }
  const removeIdentity = (i: number) => setDraft((d) => d ? {
    ...d,
    identity: joinRefList(parseRefList(d.identity).filter((_, k) => k !== i)),
    identity_thumb: joinRefList(parseRefList(d.identity_thumb).filter((_, k) => k !== i)),
  } : d)

  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  /** 自定义姿势：整段文字算「一条」姿势描述（多行只是排版，不拆成多个任务） */
  const poseCustomText = poseCustom.replace(/\s*\r?\n\s*/g, '，').replace(/，{2,}/g, '，').trim()
  const poseJobs = (): Job[] => [
    ...[...poseSel].map((p) => ({ label: p, prompt: posePrompt(desc, p, anchorFor('pose').length > 0), size: '3:4' })),
    ...(poseCustomText ? [{ label: '自定义姿势', prompt: posePrompt(desc, poseCustomText, anchorFor('pose').length > 0), size: '3:4' }] : []),
    ...poseRefs.map((c) => ({ label: `库·${c.name}`, prompt: posePrompt(desc, c.name, anchorFor('pose').length > 0, true), size: '3:4', refs: [c.url] })),
  ]
  const wardrobeJobs = (): Job[] => [
    ...[...wardrobeSel, ...wardrobeCustom.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)].map((o) => ({ label: o, prompt: wardrobePrompt(desc, o, anchorFor('wardrobe').length > 0), size: '3:4' })),
    ...wardrobeCostumes.map((c) => ({ label: `库·${c.name}`, prompt: wardrobePrompt(desc, c.name, anchorFor('wardrobe').length > 0), size: '3:4', refs: [c.url] })),
  ]
  const propsJobs = (): Job[] => propsItems.filter((it) => it.name.trim()).map((it) => ({
    label: it.name.trim(),
    prompt: propsPrompt(desc, it.detail.trim() ? `${it.name.trim()}（${it.detail.trim()}）` : it.name.trim(), anchorFor('props').length > 0),
    size: '1:1',
  }))
  const togglePropPreset = (name: string) => setPropsItems((cur) => cur.some((x) => x.name === name) ? cur.filter((x) => x.name !== name) : [...cur, { id: batchId('prop'), name, detail: propPresets.find((p) => p.name === name)?.detail || [...PROPS_PRESET_SEED, ...PROPS_PRESET_EXTRA].find((p) => p.name === name)?.detail || '' }])
  const patchProp = (id: string, patch: Partial<{ name: string; detail: string }>) => setPropsItems((cur) => cur.map((x) => (x.id === id ? { ...x, ...patch } : x)))

  return (
    <ZoomCtx.Provider value={setZoom}>
    <div className="flex flex-col gap-4">
      <PageHeader title="人物资产生成台" description="身份锚点可上传照片参考，也可完全文字描述；产出定妆照/三视图/无头服装表/面部特写/表情矩阵/换装/姿势/道具七类专业设定图，供后续生成与视频参考。" />

      {/* 项目 → 多角色 */}
      <section className="glass-card flex flex-wrap items-center gap-2 rounded-[2px] border p-2.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold"><FolderIcon className="size-3.5" /> 项目</span>
        <select className="h-7 min-w-40 flex-1 rounded-md border border-input bg-transparent px-2 text-[11px] sm:flex-none sm:w-56" value={projectId} onChange={(e) => switchProject(e.target.value)}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => void newProject()}><PlusIcon className="size-3" /> 新建项目</Button>
        <span className="text-[11px] text-muted-foreground">本项目 {characters.length} 个角色</span>
        <span className="flex items-center gap-1.5 rounded-md border border-dashed border-input px-1.5 py-0.5 text-[10px] text-muted-foreground">
          <DownloadIcon className="size-3" />
          {folderName ? <>下载目录：<b className="font-medium text-foreground">{folderName}</b></> : '下载目录：未设置（走浏览器默认）'}
          <button className="underline hover:text-foreground" onClick={() => void setFolder()} title="挑一个文件夹，之后该项目的图下载都进这里">设置</button>
          {folderName && <button className="text-destructive/80 hover:text-destructive" onClick={() => void clearFolder()} title="恢复浏览器默认下载">清除</button>}
        </span>
        <Link to="/asset-library" className="ml-auto text-[11px] text-muted-foreground underline hover:text-foreground">去资产库集中查看 →</Link>
      </section>

      {/* 身份锚点 */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold"><UserRoundIcon className="size-3.5" /> 身份锚点（可上传照片参考，也可完全文字描述）</span>
          <span className="flex gap-1.5">
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={newChar}><PlusIcon className="size-3" /> 新建角色</Button>
            {draft?.id && <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-destructive" onClick={() => void removeChar()}><Trash2Icon className="size-3" /> 删除角色</Button>}
          </span>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex w-36 shrink-0 flex-col gap-1">
            <div className="grid grid-cols-3 gap-1">
              {identityRefs.map((u, i) => (
                <div key={`${u}-${i}`} className="relative">
                  <button type="button" className="block aspect-square w-full overflow-hidden rounded-[2px] border border-input" onClick={() => setZoom({ url: u })} title={`身份照片 ${i + 1} · 点击放大看细节`}>
                    <img src={identityThumbs[i] || u} alt={`身份照片 ${i + 1}`} className="h-full w-full object-cover" />
                  </button>
                  <button type="button" className="absolute -right-1 -top-1 rounded-full border border-input bg-background/95 px-1 text-[10px] leading-4 text-destructive" onClick={() => removeIdentity(i)} title="移除这张">×</button>
                </div>
              ))}
              {identityRefs.length < IDENTITY_MAX && (
                <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[2px] border border-dashed border-input text-muted-foreground hover:text-foreground">
                  {uploading ? <LoaderIcon className="size-4 animate-spin" /> : <UploadIcon className="size-4" />}
                  <span className="text-[9px] leading-none">上传</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void onUploadMany(Array.from(e.target.files || [])); e.target.value = '' }} />
                </label>
              )}
            </div>
            <div className="text-[10px] text-muted-foreground">身份照片 {identityRefs.length}/{IDENTITY_MAX}{identityRefs.length > 0 ? ' · 点图放大' : ''}</div>
            <Button size="sm" variant="outline" className="h-6 w-full px-1 text-[10px]" onClick={() => setIdentityPickerOpen(true)}><LibraryBigIcon className="size-3" /> 从人物库选</Button>
            {!draft?.cover && (
              <div className="text-[10px] leading-snug text-amber-600">
                {identityRefs.length > 0
                  ? '还没有基础定妆照：先生成一张（建议抽 2–3 张挑最像的），其它模块会以它作身份锚点；现在先用上传照片或文字描述。'
                  : '照片不是必须的：在右边写清人物描述，直接生成定妆照，它就是其它模块的身份锚点（建议抽 2–3 张挑最像的）。'}
              </div>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-2">
            <Input value={draft?.name || ''} onChange={(e) => setDraft((d) => ({ ...(d || { id: '', ts: Date.now() }), name: e.target.value }))} placeholder="角色名字，如：林晚" className="h-8 text-xs" />
            <Textarea value={draft?.descr || ''} onChange={(e) => setDraft((d) => ({ ...(d || { id: '', ts: Date.now(), name: '' }), descr: e.target.value }))} rows={3} placeholder="人物文字描述（年龄段/脸型/发型/瞳色/肤色/标志性特征/服装…）。不上传照片时以此为准出图；可到结构化生成台用 AI 写好再粘贴。" className="text-xs" />
            <div className="flex flex-wrap items-center gap-2">
              <AiExpandButton value={descRaw} kind="portrait" onDone={(t) => setDraft((d) => ({ ...(d || { id: '', ts: Date.now(), name: '' }), descr: t }))} />
              <PromptTransferButtons onPaste={(t) => setDraft((d) => ({ ...(d || { id: '', ts: Date.now(), name: '' }), descr: t }))} />
              <Link to="/custom-studio" className="text-[11px] text-muted-foreground underline hover:text-foreground">去结构化生成台写描述</Link>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" className="h-7 px-2 text-[11px]" onClick={() => void saveDraft()}><SaveIcon className="size-3" /> 保存角色</Button>
              {characters.length > 0 && (
                <select className="h-7 flex-1 rounded-md border border-input bg-transparent px-2 text-[11px]" value={draft?.id || ''} onChange={(e) => { const c = characters.find((x) => x.id === e.target.value); if (c) selectChar(c) }}>
                  <option value="">选择已有角色…</option>
                  {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 人物参数（选填） */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">人物参数（选填）</span>
          <span className="text-[10px] text-muted-foreground">只作记录与提示词补充，不填也能生成</span>
          <label className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <input type="checkbox" checked={profileInPrompt} onChange={(e) => setProfileInPrompt(e.target.checked)} /> 写进提示词
          </label>
          <label className={`inline-flex items-center gap-1 text-[10px] ${profileInPrompt ? "text-muted-foreground" : "text-muted-foreground/40"}`}>
            <input type="checkbox" disabled={!profileInPrompt} checked={profileSensitive} onChange={(e) => setProfileSensitive(e.target.checked)} /> 含三围/罩杯（部分模型可能拦截）
          </label>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">姓名</span><Input value={profile.name || ''} onChange={(e) => patchProfile({ name: e.target.value })} placeholder="例：林见夏" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">年龄</span><Input value={profile.age || ''} onChange={(e) => patchProfile({ age: e.target.value })} placeholder="例：24" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">职业</span><Input value={profile.job || ''} onChange={(e) => patchProfile({ job: e.target.value })} placeholder="例：时装编辑" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">身高 (cm)</span><Input value={profile.height || ''} onChange={(e) => patchProfile({ height: e.target.value })} placeholder="例：172" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">体重 (kg)</span><Input value={profile.weight || ''} onChange={(e) => patchProfile({ weight: e.target.value })} placeholder="例：52" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">胸围</span><Input value={profile.bust || ''} onChange={(e) => patchProfile({ bust: e.target.value })} placeholder="例：86" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">腰围</span><Input value={profile.waist || ''} onChange={(e) => patchProfile({ waist: e.target.value })} placeholder="例：62" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">臀围</span><Input value={profile.hip || ''} onChange={(e) => patchProfile({ hip: e.target.value })} placeholder="例：88" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">罩杯</span><Input value={profile.cup || ''} onChange={(e) => patchProfile({ cup: e.target.value })} placeholder="例：C" className="h-7 text-[11px]" /></label>
            <label className="flex flex-col gap-0.5"><span className="text-[10px] text-muted-foreground">体型</span><Input value={profile.body || ''} onChange={(e) => patchProfile({ body: e.target.value })} placeholder="例：匀称偏瘦" className="h-7 text-[11px]" /></label>
        </div>
        {profileInPrompt && profileClause && (
          <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground">将附加到人物描述：<span className="text-foreground">{profileClause}</span></p>
        )}
      </section>
      {/* 出图模型 */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="mb-1.5 text-xs font-semibold">出图模型（所有模块共用）</div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs sm:w-44" value={pid} onChange={(e) => { setPid(e.target.value as ImageProviderId); setModel('') }}>
            {PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_META[p].name}</option>)}
          </select>
          <select className="h-8 flex-1 rounded-md border border-input bg-transparent px-2 text-xs" value={curModel} onChange={(e) => setModel(e.target.value)}>
            {(models.length ? models : ['']).map((m) => <option key={m} value={m}>{m || '（设置页填模型 ID）'}</option>)}
          </select>
        </div>
      </section>

      {/* 形象探索：先抽几张定下长相，挑一张设为锚点，再用它出定妆照 */}
      <ModuleCard category="lookdev" hook={lookdev} model={curModel} anchors={anchorFor('lookdev')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise} coverUrl={draft?.cover || ''} onSetCover={setCover}
        options={
          <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground">抽卡张数</span>
            {([1, 2, 3, 4, 5, 6] as const).map((n) => (
              <button key={n} onClick={() => setLookdevCount(n)} className={`rounded-full border px-2 py-0.5 text-[10px] ${lookdevCount === n ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground'}`}>{n}</button>
            ))}
            <span className="text-[10px] text-muted-foreground">1–6 张自选（每张算一次额度；小并发 3，分批跑）；选中一张点靶心「设为身份锚点」，出图模型会跟着锁定</span>
            <label className="inline-flex items-center gap-1 rounded border border-input px-1.5 py-0.5 text-[10px]">
              <input type="checkbox" checked={lookdevTextOnly} onChange={(e) => setLookdevTextOnly(e.target.checked)} />
              只按文字探索（不用上传照片）
            </label>
            </div>
            <div className="flex flex-col gap-1 rounded-[2px] border border-dashed border-input p-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                <span>候选模型（第 1/2/3 张依次用，不足则循环）</span>
                <button className="underline hover:text-foreground" onClick={() => setLookdevPicks(configuredPids.slice(0, 3).map((x) => ({ pid: x, model: modelsOf(x)[0] || '' })))}>填入各厂商默认模型</button>
                <button className="underline hover:text-foreground" onClick={() => setLookdevPicks([])}>清空</button>
              </div>
              {lookdevPicks.map((pk, idx) => (
                <div key={idx} className="flex items-center gap-1">
                  <span className="w-9 shrink-0 text-[10px] text-muted-foreground">{idx + 1}</span>
                  <select value={pk.pid} onChange={(e) => { const np = e.target.value as ImageProviderId; setLookdevPicks((cur) => cur.map((x, k) => (k === idx ? { pid: np, model: modelsOf(np)[0] || '' } : x))) }} className="h-7 rounded border border-input bg-transparent px-1 text-[10px]">
                    {PROVIDERS.filter((x) => !!apiConfig.providers[x]?.apiKey).map((x) => <option key={x} value={x}>{PROVIDER_META[x].name}</option>)}
                  </select>
                  <select value={pk.model} onChange={(e) => { const m = e.target.value; setLookdevPicks((cur) => cur.map((x, k) => (k === idx ? { ...x, model: m } : x))) }} className="h-7 min-w-0 flex-1 rounded border border-input bg-transparent px-1 text-[10px]">
                    {modelsOf(pk.pid).map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <button className="shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setLookdevPicks((cur) => cur.filter((_, k) => k !== idx))}>×</button>
                </div>
              ))}
              <button className="self-start rounded-full border border-dashed border-input px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground" onClick={() => { const np = configuredPids[0] || pid; setLookdevPicks((cur) => [...cur, { pid: np, model: modelsOf(np)[0] || '' }]) }}>＋ 加一个模型</button>
              {!lookdevPicks.length && <span className="text-[10px] text-amber-600">不填就按默认阶梯自动选模型：1 张=豆包 seedream、2 张=+Gemini、3 张=+千问、4 张=+可灵、5 张=+MiniMax（缺哪家 Key 就跳过）；填了行就完全按你填的来。</span>}
            </div>
          </div>
        }
        getJobs={() => {
          const useRef = anchorFor('lookdev').length > 0
          const picks = lookdevPicks.length ? lookdevPicks.filter((x) => x.pid) : autoLookdevPicks(lookdevCount)
          return Array.from({ length: lookdevCount }, (_, i) => {
            const pk = picks.length ? picks[i % picks.length] : undefined
            const usedModel = pk ? (pk.model || apiConfig.providers[pk.pid]?.model || '') : ''
            return {
              label: `形象候选 ${i + 1}` + (pk ? ` · ${PROVIDER_META[pk.pid].shortName || pk.pid}` : ''),
              prompt: lookdevPrompt(desc, useRef, { i: i + 1, n: lookdevCount }),
              size: '3:4',
              pid: pk?.pid,
              model: usedModel || undefined,
            }
          })
        }} />

      <ModuleCard category="base" hook={base} model={curModel} anchors={anchorFor('base')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        onBaseSaved={(img) => { setDraft((d) => (d ? { ...d, cover: img.url, cover_thumb: img.url, cover_from: 'base' } : d)); void reloadChars() }}
        options={
          <div>
            <div className="flex gap-1.5">
              {(['half', 'close', 'side', 'threequarter', 'back', 'full'] as const).map((s) => {
                const on = baseShots.includes(s)
                return <Button key={s} size="sm" variant={on ? 'default' : 'outline'} className="h-7 px-2 text-[11px]" onClick={() => setBaseShots((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]))}>{BASE_SHOT_LABEL[s]}</Button>
              })}
            </div>
            {!baseShots.length && <p className="mt-1 text-[10px] text-amber-600">先选至少一个取景（半身 / 正脸特写 / 侧脸 / 正侧面 / 背面 / 全身；多选就各出一张）。</p>}
            <p className="mt-1 text-[10px] text-muted-foreground">每个取景一次只出 1 张（默认「半身像」）；不满意删掉重新生成即可。</p>
          </div>
        }
        getJobs={() => baseShots.map((s) => ({
          label: BASE_SHOT_LABEL[s],
          prompt: basePrompt(desc, s, anchorFor('base').length > 0),
          size: '3:4',
        }))} />

      <ModuleCard category="turnaround" hook={turnaround} model={curModel} anchors={anchorFor('turnaround')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        options={
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-muted-foreground">画幅</span>
            {(['16:9', '4:3'] as const).map((a) => (
              <button key={a} onClick={() => setTurnAspect(a)} className={`rounded-full border px-2 py-0.5 text-[10px] ${turnAspect === a ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground'}`}>{a}</button>
            ))}
            <span className="text-[10px] text-muted-foreground">横向长方幅，三视图并排不裁切</span>
          </div>
        }
        getJobs={() => [{ label: '三视图', prompt: turnaroundPrompt(desc, anchorFor('turnaround').length > 0), size: turnAspect }]} />

      <ModuleCard category="headless" hook={headless} model={curModel} anchors={anchorFor('headless')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        options={
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-muted-foreground">画幅</span>
              {(['16:9', '4:3'] as const).map((a) => (
                <button key={a} onClick={() => setHeadAspect(a)} className={`rounded-full border px-2 py-0.5 text-[10px] ${headAspect === a ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground'}`}>{a}</button>
              ))}
              <span className="text-[10px] text-muted-foreground">横向长方幅，多视图并排不裁切</span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-muted-foreground">服装</span>
              <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => setHeadlessPickerOpen(true)}><LibraryBigIcon className="size-3" /> 从服饰库选</Button>
              {headlessCostumes.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px]">
                  {c.thumb && <img src={c.thumb} alt="" className="size-4 rounded-sm object-cover" />}
                  {c.name}
                  <button onClick={() => setHeadlessCostumes((cur) => cur.filter((x) => x.id !== c.id))} className="opacity-70 hover:text-destructive" title="移除">×</button>
                </span>
              ))}
              <Input value={headlessOutfit} onChange={(e) => setHeadlessOutfit(e.target.value)} placeholder="或文字描述服装（留空=跟随身份参考图所穿）" className="h-6 min-w-40 flex-1 text-[10px]" />
            </div>
          </div>
        }
        getJobs={() => [{ label: '无头服装表', prompt: headlessPrompt(desc, anchorFor('headless').length > 0, headlessOutfit, headlessCostumes.length > 0), size: headAspect, refs: headlessCostumes.map((c) => c.url) }]} />

      <ModuleCard category="macro" hook={macro} model={curModel} anchors={anchorFor('macro')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        getJobs={() => [{ label: '面部大特写', prompt: macroPrompt(desc, anchorFor('macro').length > 0), size: '1:1' }]} />

      <ModuleCard category="expression" hook={expression} model={curModel} anchors={anchorFor('expression')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        options={
          <div className="flex gap-1.5">
            {([6, 9] as const).map((g) => <Button key={g} size="sm" variant={exprGrid === g ? 'default' : 'outline'} className="h-7 px-2 text-[11px]" onClick={() => setExprGrid(g)}>{g} 宫格</Button>)}
          </div>
        }
        getJobs={() => [{ label: `${exprGrid}宫格表情`, prompt: expressionPrompt(desc, exprGrid, anchorFor('expression').length > 0), size: '1:1' }]} />

      <ModuleCard category="pose" hook={pose} model={curModel} anchors={anchorFor('pose')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        options={
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1">
              {POSE_PRESETS.map((o) => <button key={o} onClick={() => toggle(poseSel, setPoseSel, o)} className={`rounded-full border px-2 py-0.5 text-[10px] ${poseSel.includes(o) ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground'}`}>{o}</button>)}
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setPosePickerOpen(true)}><LibraryBigIcon className="size-3" /> 从姿势库选（带预览）</Button>
              <span className="text-[10px] text-muted-foreground">已选 {poseSel.length + poseRefs.length} 个姿势，一次并排生成</span>
            </div>
            {poseRefs.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {poseRefs.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px]">
                    {c.thumb && <img src={c.thumb} alt="" className="size-4 rounded-sm object-cover" />}
                    库·{c.name}
                    <button onClick={() => setPoseRefs((cur) => cur.filter((x) => x.id !== c.id))} className="text-muted-foreground hover:text-destructive">×</button>
                  </span>
                ))}
              </div>
            )}
            <Textarea value={poseCustom} onChange={(e) => setPoseCustom(e.target.value)} rows={2} placeholder="自定义姿势描述（可写多行，合成一条；例：单膝跪地，手扶剑柄，身体前倾）" className="text-xs" />
            <div className="flex flex-wrap items-center gap-1">
              <button className="rounded-full border border-dashed border-input px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground" onClick={() => void saveNamedPreset('pose', poseCustomText)}>＋ 存为预设</button>
              {uPresets.pose.map((x) => (
                <span key={x.label} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px]">
                  <button title={x.text} onClick={() => setPoseCustom(x.text)}>{x.label}</button>
                  <button className="text-muted-foreground hover:text-destructive" onClick={() => void removeNamedPreset('pose', x.label)}>×</button>
                </span>
              ))}
              {uPresets.pose.length > 0 && <span className="text-[10px] text-muted-foreground">点预设名填入文本框，可再改</span>}
            </div>
          </div>
        }
        getJobs={poseJobs} />

      <ModuleCard category="wardrobe" hook={wardrobe} model={curModel} anchors={anchorFor('wardrobe')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        options={
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1">
              {WARDROBE_PRESETS.map((o) => <button key={o} onClick={() => toggle(wardrobeSel, setWardrobeSel, o)} className={`rounded-full border px-2 py-0.5 text-[10px] ${wardrobeSel.includes(o) ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground'}`}>{o}</button>)}
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setCostumePickerOpen(true)}><LibraryBigIcon className="size-3" /> 从服饰库选（带预览）</Button>
              <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-input px-2 text-[11px] text-muted-foreground hover:text-foreground">
                {costumeUploading ? <LoaderIcon className="size-3 animate-spin" /> : <UploadIcon className="size-3" />} 上传服饰图
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onUploadCostume(f); e.target.value = '' }} />
              </label>
            </div>
            {wardrobeCostumes.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {wardrobeCostumes.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px]">
                    {c.thumb && <img src={c.thumb} alt="" className="size-4 rounded-sm object-cover" />}
                    {c.name}
                    <button onClick={() => setWardrobeCostumes((cur) => cur.filter((x) => x.id !== c.id))} className="text-muted-foreground hover:text-destructive">×</button>
                  </span>
                ))}
              </div>
            )}
            <Textarea value={wardrobeCustom} onChange={(e) => setWardrobeCustom(e.target.value)} rows={1} placeholder="或文字描述服装，一行一套" className="text-xs" />
            <div className="flex flex-wrap items-center gap-1">
              <button className="rounded-full border border-dashed border-input px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground" onClick={() => void saveNamedPreset('outfit', wardrobeCustom)}>＋ 存为预设</button>
              {uPresets.outfit.map((x) => (
                <span key={x.label} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px]">
                  <button title={x.text} onClick={() => setWardrobeCustom((cur) => (cur.includes(x.text) ? cur : (cur.trim() ? cur.trimEnd() + '\n' : '') + x.text))}>{x.label}</button>
                  <button className="text-muted-foreground hover:text-destructive" onClick={() => void removeNamedPreset('outfit', x.label)}>×</button>
                </span>
              ))}
              {uPresets.outfit.length > 0 && <span className="text-[10px] text-muted-foreground">点预设名追加进文本框（一行一套）</span>}
            </div>
          </div>
        }
        getJobs={wardrobeJobs} />

      <ModuleCard category="props" hook={props} model={curModel} anchors={anchorFor('props')} project={projectName} projectId={projectId} desc={desc} onRevise={openRevise}
        options={
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {Array.from(new Set(propPresets.map((p) => p.name))).map((name) => (
                <button key={name} onClick={() => togglePropPreset(name)} title={propPresets.find((p) => p.name === name)?.detail || '（无描述）'} className={`rounded-full border px-2 py-0.5 text-[10px] ${propsItems.some((x) => x.name === name) ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground hover:border-primary/50'}`}>{name}</button>
              ))}
              <button onClick={openPresetMgr} className="inline-flex items-center gap-1 rounded-full border border-dashed border-input px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground" title="增加 / 修改 / 删除预置描述（存数据库）"><Settings2Icon className="size-3" /> 管理预置</button>
            </div>
            <div className="flex flex-col gap-1.5">
              {propsItems.map((it) => {
                const variants = propPresets.filter((p) => p.name === it.name).map((p) => p.detail)
                const isCustom = !variants.includes(it.detail)
                return (
                <div key={it.id} className="flex flex-wrap items-center gap-1.5">
                  <Input value={it.name} onChange={(e) => patchProp(it.id, { name: e.target.value })} placeholder="道具名" className="h-7 w-24 shrink-0 text-[11px]" />
                  <select value={isCustom ? "__custom" : it.detail} onChange={(e) => patchProp(it.id, { detail: e.target.value === "__custom" ? "" : e.target.value })} className="h-7 max-w-60 flex-1 rounded-md border border-input bg-background px-1 text-[11px]" title="下拉选择该道具的描述变体">
                    {variants.map((v) => <option key={v} value={v}>{v.length > 26 ? v.slice(0, 26) + "…" : v}</option>)}
                    <option value="__custom">自定义…</option>
                  </select>
                  {isCustom && <Input value={it.detail} onChange={(e) => patchProp(it.id, { detail: e.target.value })} placeholder="自定义细节描述（材质/颜色/款式/磨损/佩戴位置）" className="h-7 min-w-40 flex-1 text-[11px]" />}
                  <button onClick={() => savePropPreset(it.name, it.detail)} className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground" title="把当前名称+描述存为预置变体（下次下拉可选）"><BookmarkIcon className="size-3" /></button>
                  <button onClick={() => setPropsItems((cur) => cur.filter((x) => x.id !== it.id))} className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive" title="移除"><Trash2Icon className="size-3" /></button>
                </div>
                )
              })}
              <Button size="sm" variant="outline" className="h-7 w-fit px-2 text-[11px]" onClick={() => setPropsItems((cur) => [...cur, { id: batchId('prop'), name: '', detail: '' }])}><PlusIcon className="size-3" /> 添加道具</Button>
            </div>
          </div>
        }
        getJobs={propsJobs} />

      <Dialog open={presetMgrOpen} onOpenChange={setPresetMgrOpen}>
        <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>道具预置描述管理（存数据库，跨设备共享）</DialogTitle></DialogHeader>
          <p className="text-[11px] text-muted-foreground">同一道具名可加多条描述变体（生成行里下拉选择）；点名称/描述可直接修改；× 删除；底部添加新变体。保存后写入数据库。</p>
          <div className="flex flex-col gap-1.5">
            {mgrDraft.map((p, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <Input value={p.name} onChange={(e) => patchMgr(i, { name: e.target.value })} placeholder="道具名" className="h-7 w-24 shrink-0 text-[11px]" />
                <Input value={p.detail} onChange={(e) => patchMgr(i, { detail: e.target.value })} placeholder="细节描述（材质/光泽/颜色/款式/磨损/佩戴位置）" className="h-7 flex-1 text-[11px]" />
                <button onClick={() => setMgrDraft((cur) => cur.filter((_, j) => j !== i))} className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive" title="删除该预置"><Trash2Icon className="size-3" /></button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setMgrDraft((cur) => [...cur, { name: '', detail: '' }])}><PlusIcon className="size-3" /> 添加预置</Button>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setPresetMgrOpen(false)}>取消</Button>
              <Button size="sm" className="h-7 px-3 text-[11px]" onClick={saveMgr}><SaveIcon className="size-3" /> 保存</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <LibraryPicker
        open={identityPickerOpen}
        onOpenChange={setIdentityPickerOpen}
        kind="portrait"
        title="从人物库选身份锚点（带预览）"
        onPick={(it) => setDraft((d) => {
          const base = d || { id: '', ts: Date.now(), name: '' }
          const refs = [...parseRefList(base.identity), it.url].slice(-IDENTITY_MAX)
          const thumbs = [...parseRefList(base.identity_thumb), it.thumb || it.url].slice(-IDENTITY_MAX)
          return { ...base, identity: joinRefList(refs), identity_thumb: joinRefList(thumbs), name: (d?.name || '').trim() ? d!.name : it.name }
        })}
      />
      <LibraryPicker
        open={posePickerOpen}
        onOpenChange={setPosePickerOpen}
        kind="pose"
        title="从姿势库选姿势参考（带预览，可多次添加）"
        onPick={(it) => setPoseRefs((cur) => cur.some((c) => c.id === it.id) ? cur : [...cur, { id: it.id, name: it.name, url: it.url, thumb: it.thumb }])}
      />
      <LibraryPicker
        open={costumePickerOpen}
        onOpenChange={setCostumePickerOpen}
        kind="costume"
        title="从服饰库选服装参考（带预览）"
        onPick={(it) => setWardrobeCostumes((cur) => cur.some((c) => c.id === it.id) ? cur : [...cur, { id: it.id, name: it.name, url: it.url, thumb: it.thumb }])}
      />
      <LibraryPicker
        open={headlessPickerOpen}
        onOpenChange={setHeadlessPickerOpen}
        kind="costume"
        title="为无头服装表选服饰（带预览）"
        onPick={(it) => setHeadlessCostumes((cur) => cur.some((c) => c.id === it.id) ? cur : [...cur, { id: it.id, name: it.name, url: it.url, thumb: it.thumb }])}
      />
      {/* 改版生成：以原图做图生图，加文字要求再抽卡 */}
      <Dialog open={Boolean(reviseTarget)} onOpenChange={(o) => { if (!o) setReviseTarget(null) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>改版生成</DialogTitle>
          </DialogHeader>
          {reviseTarget && (
            <div className="flex flex-col gap-2.5">
              <div className="flex gap-3">
                <img src={reviseTarget.url} alt="原图" className="h-28 w-24 rounded-[2px] border border-input bg-muted object-contain" />
                <div className="text-[11px] leading-relaxed text-muted-foreground">
                  以这张「{reviseTarget.label}」为<b className="text-foreground">原图</b>做图生图改版：模型能看到原图，只按你的要求改，人物、服装、构图、画幅默认保持不变 —— 不是重新盲抽。
                  <br />写法建议：说清「改什么、改成什么」，例：<span className="text-foreground">头发改成银白短发，换成深灰高领毛衣，其余不变</span>。
                </div>
              </div>
              <Textarea rows={3} value={reviseText} onChange={(e) => setReviseText(e.target.value)} placeholder="写清改版要求（没说到的部分会尽量保持原样）" className="text-xs" />
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="text-muted-foreground">抽卡张数</span>
                <select className="h-7 rounded-[2px] border border-input bg-transparent px-1.5" value={reviseCount} onChange={(e) => setReviseCount(Number(e.target.value))}>
                  {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span className="ml-1 text-muted-foreground">模型</span>
                <select className="h-7 min-w-0 flex-1 rounded-[2px] border border-input bg-transparent px-1.5" value={reviseModel} onChange={(e) => setReviseModel(e.target.value)}>
                  {Array.from(new Set([reviseModel, curModel, model].filter(Boolean))).map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setReviseTarget(null)}>取消</Button>
                <Button size="sm" onClick={submitRevise} disabled={!reviseText.trim()}>生成改版（{reviseCount} 张）</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ImageViewer large imageUrl={zoom?.url || ''} open={Boolean(zoom)} onOpenChange={(o) => { if (!o) setZoom(null) }} title="资产大图 · 滚轮/双指缩放看细节" downloadName={zoom ? downloadFileName({ model: zoom.model, provider: zoom.provider, src: zoom.url, project: zoom.project || projectName }) : undefined} downloadProjectId={projectId} downloadProject={zoom?.project || projectName} />
    </div>
    </ZoomCtx.Provider>
  )
}