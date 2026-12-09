/// 场景道具生成台：多参考图 + 提示词 → 多模型并行出第一轮 → 选图精修（可多轮、可再补参考图）
/// → 勾选多张在画板上自动排列合成一张。
/// 状态放模块级 store（sceneStore）：切到别的菜单任务不中断，回来接着看；整页刷新输入与结果也还在。
import { useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { BoxIcon, DownloadIcon, EraserIcon, LayoutGridIcon, LoaderIcon, RefreshCwIcon, SaveIcon, Settings2Icon, SparklesIcon, WandSparklesIcon, XIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { ImageViewer } from '@/components/common/ImageViewer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RefPicker } from '@/components/batch/RefPicker'
import { BatchSizeSelect } from '@/components/batch/BatchSizeSelect'
import { AiExpandButton } from '@/components/common/AiExpandButton'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { downloadFileName } from '@/lib/fileNaming'
import { downloadImage } from '@/lib/projectFolder'
import { BATCH_CONCURRENCY, poolRun } from '@/lib/batchPool'
import { composeBoard } from '@/lib/sceneBoard'
import { clearPicked, patchResult, pushResult, removeBoardExtra, sceneStore, setBoardUrl, togglePicked, useScene, useSceneRun, type SceneResult, type SceneSel } from '@/lib/sceneStore'
import { loadProjects } from '@/lib/characterAssets'
import { useStudio } from '@/store/studioStore'
import { addGen } from '@/lib/genVault'
import { addSceneItem } from '@/lib/sceneLib'
import { loadPropPresets, type PropPresetVers } from '@/lib/propPresets'
import { PropPresetManager } from '@/components/common/PropPresetManager'
import { generateCharacterImage, PROVIDER_META } from '@/services/aiGenerator'
import type { ImageProviderId, RecipeState } from '@/types/gallery'

export const Route = createFileRoute('/scene-studio')({
  staticData: { title: '场景道具生成台' },
  component: SceneStudio,
})

const PROVIDERS: ImageProviderId[] = ['qwen', 'doubao', 'kling', 'minimax', 'gpt', 'gemini', 'custom']
const keyOf = (s: SceneSel) => `${s.pid}::${s.model}`

function SceneStudio() {
  const { apiConfig } = useStudio()
  const st = useScene()
  const { running, progress, label } = useSceneRun()
  const [zoom, setZoom] = useState<string | null>(null)
  const [savingBoard, setSavingBoard] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const [boardBusy, setBoardBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const ctrlRef = useRef<AbortController | null>(null)
  const stop = () => { if (!ctrlRef.current) return; setStopping(true); ctrlRef.current.abort() }
  /** 人物资产台的项目库（共用同一份，用于「用于的项目名」下拉） */
  const [projLib, setProjLib] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const list = await loadProjects()
        if (alive) setProjLib(list.map((x) => ({ id: x.id, name: x.name })))
      } catch { /* 离线时只用手填 */ }
    })()
    return () => { alive = false }
  }, [])
  const pickProject = (name: string) => {
    const hit = projLib.find((x) => x.name === name)
    sceneStore.set({ project: name, projectId: hit?.id || '' })
  }

  /** 道具预置（人物资产台那套 168 条：28 个道具 × 6 条描述，含用户自加的） */
  const [propPresets, setPropPresets] = useState<{ name: string; detail: string }[]>([])
  const [propVers, setPropVers] = useState<PropPresetVers>({ v: 0, h: 0 })
  const [presetMgrOpen, setPresetMgrOpen] = useState(false)
  const [propPick, setPropPick] = useState('')
  const [propDetail, setPropDetail] = useState('')

  // 创建时间：第一次进这个台就记下来，之后固定
  useEffect(() => {
    if (!st.createdAt) sceneStore.set({ createdAt: Date.now() })
  }, [st.createdAt])

  // 道具预置：内置种子 ∪ 云端 prop_presets（与人物资产台同一个库，那边加/改的这里也能选）
  useEffect(() => {
    void (async () => {
      const { items, vers } = await loadPropPresets()
      setPropPresets(items); setPropVers(vers)
    })()
  }, [])

  const propNames = useMemo(() => Array.from(new Set(propPresets.map((p) => p.name))).sort((a, b) => a.localeCompare(b, 'zh')), [propPresets])
  const propVariants = useMemo(() => propPresets.filter((p) => p.name === propPick), [propPresets, propPick])

  const addPropToPrompt = () => {
    if (!propPick || !propDetail) return
    const line = `道具：${propPick}，${propDetail}。`
    sceneStore.set({ prompt: (st.prompt.trim() ? st.prompt.trim() + '\n' : '') + line })
    toast.success(`已加入提示词：${propPick}`)
  }

  const modelsFor = (pid: ImageProviderId): string[] => {
    const p = apiConfig.providers[pid]
    const hidden = p.hiddenModels ?? []
    if (pid === 'custom') return Array.from(new Set([p.customModel || p.model].filter(Boolean)))
    const pool = (p.modelPool ?? []).filter((id) => id && !hidden.includes(id))
    const base = pool.length ? pool : PROVIDER_META[pid].models.map((m) => m.value).filter((v) => v !== 'custom' && !hidden.includes(v))
    return Array.from(new Set([...base, p.model].filter((m) => m && !hidden.includes(m))))
  }
  const configured = (pid: ImageProviderId) => Boolean(apiConfig.providers[pid].apiKey?.trim())
  const selKeys = new Set(st.selected.map(keyOf))
  const toggleSel = (s: SceneSel) =>
    sceneStore.set((prev) => ({
      ...prev,
      selected: prev.selected.some((x) => keyOf(x) === keyOf(s)) ? prev.selected.filter((x) => keyOf(x) !== keyOf(s)) : [...prev.selected, s],
    }))

  const preset = () => {
    const picks: SceneSel[] = []
    for (const pid of PROVIDERS) {
      if (!configured(pid)) continue
      const m = apiConfig.providers[pid].model || modelsFor(pid)[0]
      if (m) picks.push({ pid, model: m })
    }
    if (!picks.length) return toast.warning('没有已配置 API Key 的厂商，先去设置页填 Key')
    sceneStore.set({ selected: picks })
    toast.success(`已选 ${picks.length} 个厂商的默认模型`)
  }

  const cfgFor = (sel: SceneSel) => ({ ...apiConfig, activeProvider: sel.pid, providers: { ...apiConfig.providers, [sel.pid]: { ...apiConfig.providers[sel.pid], model: sel.model } } })
  const recipeFor = (urls: string[]): RecipeState => ({ portrait: null, costume: null, pose: null, extraImages: urls.map((u, i) => ({ id: `s${i}`, name: '参考', url: u })) })

  /** 生成即入「生成库」（纯日志）：卡片删了库里还在，只有去生成库二次删除才真删。
   *  kind='scene' 便于库里按来源筛。 */
  const archiveGen = (imageUrl: string, prompt: string, provider: string, model: string, level: number) => {
    const tag = st.name || st.project ? `【${st.name || '未命名'}${st.project ? ' · ' + st.project : ''}】` : ''
    void addGen({
      image: imageUrl,
      prompt: `${tag}${prompt}${level > 1 ? `（精修${level - 1}）` : ''}`,
      provider: String(provider),
      model,
      studio: 'custom',
      kind: 'scene',
      tag: st.name || undefined,
      project: st.project || undefined,
    })
  }

  /** 第一轮：同一提示词 + 同一组参考图，发给勾选的每个模型各出一张。 */
  const runDraft = async () => {
    const text = st.prompt.trim()
    if (!text) return toast.error('先写提示词')
    if (!st.selected.length) return toast.error('至少勾选一个模型')
    if (running) return
    const sels = st.selected.filter((s) => modelsFor(s.pid).includes(s.model))
    if (!sels.length) return toast.error('勾选的模型都已被移除，请重新勾选')
    const recipe = recipeFor(st.refs)
    const ids = sels.map((s) =>
      pushResult({ label: s.model, sublabel: PROVIDER_META[s.pid].name, prompt: text, provider: s.pid, model: s.model, status: 'pending', round: 'draft', level: 1 }),
    )
    const ctrl = new AbortController(); ctrlRef.current = ctrl; setStopping(false)
    sceneStore.setRun({ running: true, label: '第一轮生成', progress: { done: 0, total: ids.length } })
    const settled = await poolRun(
      sels,
      async (s, i) => {
        if (ctrl.signal.aborted) throw new Error('已停止')
        patchResult(ids[i], { status: 'running' })
        return generateCharacterImage({ recipe, prompt: text, config: cfgFor(s), size: st.size || 'auto', signal: ctrl.signal })
      },
      BATCH_CONCURRENCY,
      (done, total) => sceneStore.setRun({ progress: { done, total } }),
    )
    settled.forEach((res, i) => {
      if (res.ok) {
        patchResult(ids[i], { status: 'done', imageUrl: res.value.imageUrl, model: res.value.modelUsed || sels[i].model, provider: res.value.providerUsed })
        archiveGen(res.value.imageUrl, text, res.value.providerUsed || sels[i].pid, res.value.modelUsed || sels[i].model, 1)
      } else patchResult(ids[i], { status: 'error', error: ctrl.signal.aborted ? '已停止' : res.error })
    })
    sceneStore.setRun({ running: false, progress: null, label: '' }); setStopping(false); ctrlRef.current = null
    const ok = settled.filter((s) => s.ok).length
    toast.success(`第一轮完成：${ok}/${settled.length} 张成功`)
  }

  const refineTarget = st.results.find((r) => r.id === st.refineTarget && r.status === 'done') || null

  /** 精修：以选中图 + 追加参考图 为素材，再出一张；可对精修结果继续精修。 */
  const runRefine = async (target: SceneResult) => {
    const text = st.refinePrompt.trim()
    if (!text) return toast.error('写一句精修要求，例如「把地板换成木纹、光线更暖」')
    if (running) return
    const sel = st.refineSel ?? { pid: target.provider as ImageProviderId, model: target.model }
    const recipe = recipeFor([target.imageUrl || '', ...st.refineRefs].filter(Boolean))
    const id = pushResult({
      label: `${target.model} · 精修${target.level}`,
      sublabel: PROVIDER_META[sel.pid]?.name,
      prompt: text,
      provider: sel.pid,
      model: sel.model,
      status: 'running',
      round: 'refine',
      level: target.level + 1,
      parentId: target.id,
    })
    sceneStore.setRun({ running: true, label: '精修', progress: { done: 0, total: 1 } })
    try {
      const res = await generateCharacterImage({ recipe, prompt: text, config: cfgFor(sel), size: st.size || 'auto' })
      patchResult(id, { status: 'done', imageUrl: res.imageUrl, model: res.modelUsed || sel.model, provider: res.providerUsed })
      archiveGen(res.imageUrl, text, res.providerUsed || sel.pid, res.modelUsed || sel.model, target.level + 1)
      toast.success('精修完成')
    } catch (e) {
      patchResult(id, { status: 'error', error: String((e as Error).message || e) })
      toast.error('精修失败：' + String((e as Error).message || e))
    } finally {
      sceneStore.setRun({ running: false, progress: null, label: '' })
    }
  }

  /** 画板上的图：结果卡勾选与场景道具库挑图都写进 boardExtra，清空工作区不会掉图 */
  const boardSources = useMemo(
    () => st.boardExtra.map((b) => ({ id: b.id, image: b.image, caption: b.label || b.model || '', fromLib: b.src !== 'result', resultId: b.resultId })),
    [st.boardExtra],
  )

  const composeBoardNow = async () => {
    if (!boardSources.length) return toast.error('先勾选要上画板的图（或去场景道具库挑几张）')
    setBoardBusy(true)
    try {
      const url = await composeBoard(boardSources.map((r) => r.image), {
        cols: st.boardCols,
        title: st.boardTitle || st.name,
        captions: boardSources.map((r) => r.caption),
      })
      setBoardUrl(url)
      setBoardOpen(true)
    } catch (e) {
      toast.error(String((e as Error).message || e))
    } finally {
      setBoardBusy(false)
    }
  }

  /** 存盘 → 场景道具库（人工认可的成品，按项目分组浏览；生成库那边已经自动留了日志副本） */
  const saveToLib = async (r: SceneResult) => {
    if (!r.imageUrl) return
    const item = await addSceneItem({
      image: r.imageUrl,
      prompt: r.prompt,
      provider: String(r.provider),
      model: r.model,
      project: st.project,
      projectId: st.projectId,
      prop: st.name,
    })
    if (!item) return toast.error('存入场景道具库失败，稍后再试')
    patchResult(r.id, { saved: true })
    toast.success('已存入场景道具库')
  }

  /** 画板存盘 → 场景道具库（合成图当一张「场景成品」收藏；生成库里只有每张图的自动日志） */
  const saveBoardToLib = async () => {
    if (!st.boardUrl) return
    setSavingBoard(true)
    try {
      const item = await addSceneItem({
        image: st.boardUrl,
        prompt: `画板合成 · ${boardSources.length} 张${st.boardTitle ? ' · ' + st.boardTitle : ''}`,
        provider: 'canvas',
        model: 'board',
        project: st.project,
        projectId: st.projectId,
        prop: st.name || st.boardTitle || '画板合成',
      })
      if (!item) return toast.error('存入场景道具库失败，稍后再试')
      toast.success('画板已存入场景道具库')
    } catch (e) {
      toast.error('存入失败：' + String((e as Error).message || e))
    } finally {
      setSavingBoard(false)
    }
  }

  /** 清空工作区：参考图 / 提示词 / 结果 / 勾选全清；名称与项目、画板（勾选 + 已合成图）全部保留 */
  const clearAll = () => {
    sceneStore.set({
      refs: [],
      prompt: '',
      results: [],
      refineTarget: null,
      refinePrompt: '',
      refineRefs: [],
      refineSel: null,
    })
    toast.success('已清空工作区（名称、项目与画板都保留）')
  }

  /** 画板独立清空：合成结果 + 勾选 + 从库里挑的图一起清，工作区其它不动 */
  const clearBoard = () => {
    setBoardUrl(null)
    sceneStore.set({ boardExtra: [] })
    clearPicked()
    setBoardOpen(false)
    toast.success('已清空画板')
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="场景道具生成台"
        description="多张参考图 + 提示词，一次发给多个模型出第一轮；挑一张精修（可多轮、可再补参考图）；最后把选中的图排到画板上合成一张。"
        actions={<Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={clearAll} title="清空参考图、提示词、结果与勾选（已合成的画板保留，用画板区的「清空画板」）"><EraserIcon className="size-3.5" /> 清空工作区</Button>}
      />

      {/* ⓪ 命名与归档 */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">名称（这组场景 / 道具叫什么）</span>
            <Input value={st.name} onChange={(e) => sceneStore.set({ name: e.target.value })} placeholder="例：赛博街角 · 霓虹雨夜" className="h-8 text-xs" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">用于的项目名（与人物资产台共用同一份项目库）</span>
            <Input list="scene-projects" value={st.project} onChange={(e) => pickProject(e.target.value)} placeholder="从下面选一个，或手填新项目名" className="h-8 text-xs" />
            <datalist id="scene-projects">
              {projLib.map((x) => <option key={x.id} value={x.name} />)}
            </datalist>
          </label>
        </div>
        <div className="mt-1.5 text-[11px] text-muted-foreground">
          创建时间：{st.createdAt ? new Date(st.createdAt).toLocaleString('zh-CN', { hour12: false }) : '—'}（自动记录，随这组素材一起存档）
        </div>
      </section>

      {/* ① 素材与提示词 */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">素材与提示词（所有模型共用）</span>
          <BatchSizeSelect value={st.size} onChange={(v) => sceneStore.set({ size: v })} />
        </div>
        <Textarea
          value={st.prompt}
          onChange={(e) => sceneStore.set({ prompt: e.target.value })}
          rows={3}
          placeholder="例：黄昏的旧书店门口，木质招牌、暖色台灯、地面有水洼反光，电影感布光，35mm 人文视角"
          className="text-xs"
        />
        <div className="mt-1.5 flex items-center gap-1.5">
          <AiExpandButton value={st.prompt} kind="scene" onDone={(t) => sceneStore.set({ prompt: t })} />
          <span className="text-[10px] text-muted-foreground">按你写的场景/道具扩写细节，不改颜色与材质</span>
        </div>
        <div className="mt-2"><RefPicker refs={st.refs} onChange={(v) => sceneStore.set({ refs: v })} label="参考图（可多张：场景 / 道具 / 光影 / 构图）" /></div>
        {/* 道具预置：与人物资产台共用同一份库（28 个道具 × 6 条描述 = 168 条，含自加） */}
        <div className="mt-3 rounded-[2px] border border-dashed border-input/70 p-2">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-medium">道具预置</span>
            <span className="text-muted-foreground">{propNames.length} 个道具 · {propPresets.length} 条描述（与人物资产台同一份库）</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select value={propPick} onChange={(e) => { setPropPick(e.target.value); setPropDetail('') }} className="h-8 rounded-[2px] border border-input bg-transparent px-2 text-xs">
              <option value="">选道具…</option>
              {propNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <select value={propDetail} onChange={(e) => setPropDetail(e.target.value)} disabled={!propPick} className="h-8 min-w-0 flex-1 rounded-[2px] border border-input bg-transparent px-2 text-xs disabled:opacity-50">
              <option value="">{propPick ? `选 ${propPick} 的描述…` : '先选道具'}</option>
              {propVariants.map((p) => <option key={p.detail} value={p.detail}>{p.detail}</option>)}
            </select>
            <Button size="sm" variant="outline" className="h-8 px-2 text-[11px]" disabled={!propPick || !propDetail} onClick={addPropToPrompt}>加入提示词</Button>
            <Button size="sm" variant="ghost" className="h-8 px-2 text-[11px] text-muted-foreground" onClick={() => setPresetMgrOpen(true)} title="增加 / 改名 / 改描述 / 删除预置道具（写云端，与人物资产台共用）"><Settings2Icon className="size-3" /> 管理预置</Button>
          </div>
          {propPick && propDetail && <div className="mt-1.5 text-[10px] leading-snug text-muted-foreground">将追加：道具：{propPick}，{propDetail}。</div>}
        </div>
      </section>

      {/* ② 第一轮模型 */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">第一轮出图模型（已选 {st.selected.length}）</span>
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={preset}><SparklesIcon className="size-3" /> 一键预设：各厂商默认模型</Button>
          {st.selected.length > 0 && <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => sceneStore.set({ selected: [] })}>清空选择</Button>}
        </div>
        <div className="flex flex-col gap-2.5">
          {PROVIDERS.map((pid) => {
            const ok = configured(pid)
            const models = modelsFor(pid)
            return (
              <div key={pid} className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-medium">{PROVIDER_META[pid].name}</span>
                  <span className={cn('rounded px-1 py-0.5 text-[10px]', ok ? 'bg-emerald-500/15 text-emerald-600' : 'bg-muted text-muted-foreground')}>{ok ? '已配置' : '未填 Key'}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {models.length ? models.map((m) => {
                    const on = selKeys.has(keyOf({ pid, model: m }))
                    return (
                      <button key={m} type="button" disabled={!ok} onClick={() => toggleSel({ pid, model: m })}
                        className={cn('rounded-md border px-2 py-1 text-[11px] transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-transparent hover:bg-muted', !ok && 'cursor-not-allowed opacity-40')}>
                        {m}
                      </button>
                    )
                  }) : <span className="text-[11px] text-muted-foreground">（设置页填模型 ID 后可选）</span>}
                </div>
              </div>
            )
          })}
        </div>
        <div className="mt-3 flex gap-2">
          <Button className="h-9 flex-1" disabled={running || !st.selected.length || !st.prompt.trim()} onClick={() => void runDraft()}>
            {running ? <LoaderIcon className="size-4 animate-spin" /> : <WandSparklesIcon className="size-4" />}
            {running && label === '第一轮生成' ? `生成中 ${progress?.done ?? 0}/${progress?.total ?? st.selected.length}` : `开始第一轮生成（${st.selected.length} 个模型）`}
          </Button>
          {running && (
            <Button variant="outline" className="h-9 px-3 text-xs" onClick={stop} disabled={stopping}>{stopping ? '停止中…' : '停止生成'}</Button>
          )}
        </div>
      </section>

      {/* ③ 精修 */}
      {refineTarget && (
        <section className="glass-card rounded-[2px] border p-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="text-xs font-semibold">精修这张（第 {refineTarget.level} 轮 → 第 {refineTarget.level + 1} 轮）</span>
            <Button size="sm" variant="ghost" className="ml-auto h-6 px-2 text-[11px]" onClick={() => sceneStore.set({ refineTarget: null })}><XIcon className="size-3" /> 退出精修</Button>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="button" className="w-32 shrink-0" onClick={() => setZoom(refineTarget.imageUrl || null)} title="点击放大">
              <img src={refineTarget.imageUrl} alt="精修来源" className="aspect-square w-full rounded-[2px] border border-input object-contain bg-muted" loading="lazy" decoding="async" />
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Textarea value={st.refinePrompt} onChange={(e) => sceneStore.set({ refinePrompt: e.target.value })} rows={2} className="text-xs"
                placeholder="写精修要求：改哪一块、保留什么。例：保持构图与人物不变，把桌面材质换成旧木纹，台灯调暖、增加体积光" />
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="text-muted-foreground">精修模型</span>
                <select
                  className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
                  value={keyOf(st.refineSel ?? { pid: refineTarget.provider as ImageProviderId, model: refineTarget.model })}
                  onChange={(e) => {
                    const [pid, ...rest] = e.target.value.split('::')
                    sceneStore.set({ refineSel: { pid: pid as ImageProviderId, model: rest.join('::') } })
                  }}
                >
                  {PROVIDERS.flatMap((pid) => modelsFor(pid).map((m) => ({ pid, m }))).map(({ pid, m }) => (
                    <option key={`${pid}::${m}`} value={`${pid}::${m}`} disabled={!configured(pid)}>{PROVIDER_META[pid].shortName} · {m}</option>
                  ))}
                </select>
                <Button size="sm" className="h-7 px-3 text-[11px]" disabled={running || !st.refinePrompt.trim()} onClick={() => void runRefine(refineTarget)}>
                  {running && label === '精修' ? <LoaderIcon className="size-3 animate-spin" /> : <RefreshCwIcon className="size-3" />} 精修
                </Button>
              </div>
              <RefPicker refs={st.refineRefs} onChange={(v) => sceneStore.set({ refineRefs: v })} label="追加参考图（可空）" />
            </div>
          </div>
        </section>
      )}

      {/* ④ 结果 */}
      {st.results.length > 0 && (
        <section className="glass-card rounded-[2px] border p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold">结果（{st.results.filter((r) => r.status === 'done').length}/{st.results.length}）</span>
            <span className="text-[11px] text-muted-foreground">勾选「上画板」的图会进入下方画板</span>
            <Button size="sm" variant="ghost" className="ml-auto h-6 px-2 text-[11px]" onClick={() => sceneStore.set({ results: [] })}>清空结果</Button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {st.results.map((r) => (
              <div key={r.id} className={cn('glass-card flex flex-col gap-1 rounded-[2px] border p-1.5', r.picked && 'ring-2 ring-primary')}>
                <div className="relative aspect-square w-full overflow-hidden rounded-[2px] bg-muted/40">
                  {r.status === 'done' && r.imageUrl ? (
                    <button type="button" className="block size-full" onClick={() => setZoom(r.imageUrl!)} title="点击放大">
                      <img src={r.imageUrl} alt={r.label} className="size-full object-contain" loading="lazy" decoding="async" />
                    </button>
                  ) : r.status === 'error' ? (
                    <div className="flex size-full items-center justify-center p-2 text-center text-[10px] text-destructive">{r.error || '生成失败'}</div>
                  ) : (
                    <div className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground"><LoaderIcon className="size-4 animate-spin" /><span className="text-[10px]">{r.status === 'running' ? '生成中…' : '排队中…'}</span></div>
                  )}
                  <span className="absolute left-1 top-1 rounded bg-black/55 px-1 py-px text-[9px] text-white">第{r.level}轮{r.round === 'refine' ? ' · 精修' : ' · 草图'}</span>
                </div>
                <p className="truncate text-[10px] text-muted-foreground" title={`${r.provider} · ${r.model}`}>{r.provider} · {r.model}</p>
                {r.status === 'done' && (
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="outline" className="h-6 flex-1 px-1 text-[10px]" onClick={() => sceneStore.set({ refineTarget: r.id, refinePrompt: st.refinePrompt, refineRefs: [] })}><RefreshCwIcon className="size-3" /> 精修</Button>
                    <Button size="sm" variant={r.picked ? 'default' : 'outline'} className="h-6 px-1 text-[10px]" onClick={() => togglePicked(r.id)} title="上画板"><LayoutGridIcon className="size-3" /></Button>
                    <Button size="sm" variant="ghost" className="h-6 px-1 text-[10px]" disabled={r.saved} onClick={() => void saveToLib(r)} title={r.saved ? '已存入场景道具库' : '存入场景道具库（图库 → 场景道具库）'}><SaveIcon className="size-3" /></Button>
                    <button type="button" className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground" onClick={() => void downloadImage({ url: r.imageUrl!, model: r.model, provider: String(r.provider), ts: r.ts, project: st.project })} title="下载原图（进下载目录；文件名带项目缩写与模型）"><DownloadIcon className="size-3" /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ⑤ 画板 */}
      <section className="glass-card rounded-[2px] border p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">画板（待合成 {boardSources.length} 张）</span>
          <span className="text-[11px] text-muted-foreground">纯前端拼图，不耗额度</span>
          <Link to="/scene-library" className="rounded-md border px-2 py-1 text-[11px] hover:bg-accent">+ 从场景道具库挑图</Link>
          {st.boardUrl && <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => setBoardOpen(true)}>打开画板</Button>}
          <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive" disabled={!st.boardUrl && !boardSources.length} onClick={clearBoard} title="清掉合成结果与画板上的图，不动上面的工作区">清空画板</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-muted-foreground">列数</span>
          <select className="h-7 rounded-md border border-input bg-background px-2 text-[11px]" value={st.boardCols} onChange={(e) => sceneStore.set({ boardCols: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} 列</option>)}
          </select>
          <Input value={st.boardTitle} onChange={(e) => sceneStore.set({ boardTitle: e.target.value })} placeholder="画板标题（可空）" className="h-7 w-56 text-[11px]" />
          <Button size="sm" className="h-7 px-3 text-[11px]" disabled={boardBusy || !boardSources.length} onClick={() => void composeBoardNow()}>
            {boardBusy ? <LoaderIcon className="size-3 animate-spin" /> : <BoxIcon className="size-3" />} 合成一张
          </Button>
        </div>
        {boardSources.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {boardSources.map((r) => (
              <div key={r.id} className="relative size-14 overflow-hidden rounded-[2px] border">
                <img src={r.image} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
                {r.fromLib && <span className="absolute bottom-0 left-0 bg-black/60 px-1 text-[9px] text-white">库</span>}
                <button type="button" aria-label="移出画板" className="absolute right-0 top-0 rounded-bl bg-black/60 p-0.5 text-white" onClick={() => { removeBoardExtra(r.id); if (r.resultId) { patchResult(r.resultId, { picked: false }) } }}><XIcon className="size-2.5" /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      <ImageViewer imageUrl={zoom || ''} open={Boolean(zoom)} onOpenChange={(o) => { if (!o) setZoom(null) }} downloadName={downloadFileName({ src: zoom || undefined, model: st.results.find((r) => r.imageUrl === zoom)?.model, provider: st.results.find((r) => r.imageUrl === zoom)?.provider, project: st.project })} downloadProject={st.project} />

      <Dialog open={boardOpen} onOpenChange={(o) => { if (!o) setBoardOpen(false) }}>
        <DialogContent className="max-h-[96dvh] max-w-[1400px] border-none bg-transparent shadow-none sm:max-w-[1400px]">
          <DialogHeader><DialogTitle className="pr-10 text-sm">画板合成结果 · 用图 {boardSources.length} 张</DialogTitle></DialogHeader>
          {st.boardUrl && <button className="block w-full" onClick={() => setZoom(st.boardUrl!)} title="点击放大查看画板（滚轮/双指缩放）"><img src={st.boardUrl} alt="画板合成" className="max-h-[80dvh] w-full rounded-[2px] object-contain" /></button>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-muted-foreground">合成不耗额度；存盘进「图库 → 场景道具库」，按项目分组可查</span>
            <Button size="sm" variant="outline" disabled={savingBoard} onClick={() => void saveBoardToLib()} title="把这张合成图存进场景道具库（长期收藏，不是生成日志）">{savingBoard ? <LoaderIcon className="size-3 animate-spin" /> : <SaveIcon className="size-3" />} 存入场景道具库</Button>
            {st.boardUrl && <Button size="sm" onClick={() => void downloadImage({ url: st.boardUrl!, model: 'board', provider: 'canvas', project: st.project })}>下载画板</Button>}
          </div>
        </DialogContent>
      </Dialog>

      <PropPresetManager
        open={presetMgrOpen}
        onOpenChange={setPresetMgrOpen}
        presets={propPresets}
        vers={propVers}
        onSaved={(next, vers) => { setPropPresets(next); setPropVers(vers); setPropPick(''); setPropDetail('') }}
      />
    </div>
  )
}