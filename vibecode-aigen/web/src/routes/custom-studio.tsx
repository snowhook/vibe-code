/// 生成台两页共用内核：fixedMode='structured' 结构化生成台（/custom-studio）；fixedMode='free' 全自由生成台（/free-studio）
import { useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CopyIcon, DownloadIcon, EraserIcon, HistoryIcon, ImageIcon, LoaderIcon, BookmarkPlusIcon, SparklesIcon, Trash2Icon, UploadIcon, XIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { PromptTransferButtons } from '@/components/common/PromptTransferButtons'
import { AiExpandButton } from '@/components/common/AiExpandButton'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'
import { generateCharacterImage, generateTextPrompt, PROVIDER_META, TEXT_MODEL_META } from '@/services/aiGenerator'
import { uploadSample } from '@/lib/promptcats'
import { capturePromptCase } from '@/lib/prompts'
import { addGen } from '@/lib/genVault'
import { downloadFileName } from '@/lib/fileNaming'
import { clearTask, startTask, finishTask, useGenTask } from '@/lib/generationTask'
import type { ImageProviderId, RecipeState, TextModelProviderId } from '@/types/gallery'
import { FieldRow } from '@/components/custom/FieldRow'
import { ImageViewer } from '@/components/common/ImageViewer'
import { OutputModeSelect } from '@/components/common/OutputModeSelect'
import { DrawPickerDialog } from '@/components/common/DrawPickerDialog'
import { drawThree, getOutputMode, type DrawResult } from '@/lib/drawMode'
import { readLastGoodModel, rememberLastGoodModel } from '@/lib/lastModel'
import { saveGeneratedPrompt } from '@/lib/promptBridge'
import { takePendingStudioRefs } from '@/lib/characterAssets'
import {
  DEFAULT_NEGATIVE, FIELDS, addPresetValue, assemblePrompt, deleteRecord, loadPresetExtras,
  loadRecords, presetsFor, saveRecord, type CustomRecord,
} from '@/lib/customStudio'

const PROVIDERS: ImageProviderId[] = ['qwen', 'doubao', 'kling', 'minimax', 'custom', 'gpt', 'gemini']
const GROUPS = ['镜头与构图', '人物特征', '造型', '光线与质感', '大师风格', '氛围', '提示词']
/** 草稿缓存：离开页面/刷新不丢（存本浏览器 localStorage，两页各自独立） */
function readDraft(key: string): {
  mode?: string
  freePrompt?: string
  values?: Record<string, string[]>
  refs?: string[]
  prompt?: string
  aiPrompt?: string
  result?: { imageUrl: string; modelUsed: string; promptUsed?: string; startedAt: number }
} {
  try { return JSON.parse(String(window.localStorage.getItem(key) || '{}')) } catch { return {} }
}
/** 上次「成功出图」所用的厂商+模型（只在生成成功时写入），下次进页面默认用它，免得每次重选 */
function readLastModel(key: string): { pid?: ImageProviderId; model?: string } {
  try { return JSON.parse(String(window.localStorage.getItem(key) || '{}')) } catch { return {} }
}

export const Route = createFileRoute('/custom-studio')({
  staticData: { title: '结构化生成台' },
  component: () => <CustomStudio fixedMode="structured" />,
})

export function CustomStudio({ fixedMode }: { fixedMode: 'free' | 'structured' }) {
  const mode = fixedMode
  const DRAFT_LS = mode === 'free' ? 'aigen_free_draft_v1' : 'aigen_custom_draft_v1'
  const LAST_MODEL_LS = mode === 'free' ? 'aigen_free_lastmodel_v1' : 'aigen_custom_lastmodel_v1'
  const { apiConfig } = useStudio()
  const qc = useQueryClient()
  const [freePrompt, setFreePrompt] = useState(() => String(readDraft(DRAFT_LS).freePrompt ?? readDraft(DRAFT_LS).prompt ?? ''))
  const [values, setValues] = useState<Record<string, string[]>>(() => ({ gender: ['女性'], age: ['青年'], ...(readDraft(DRAFT_LS).values || {}) }))
  const [refs, setRefs] = useState<string[]>(() => (Array.isArray(readDraft(DRAFT_LS).refs) ? readDraft(DRAFT_LS).refs! : []))
  // 默认沿用「上次成功出图」的厂商+模型：优先全局记忆（任意生成台成功都会写），回退本页旧记忆
  const [pid, setPid] = useState<ImageProviderId>(() => {
    const g = readLastGoodModel()
    const last = g.pid && PROVIDERS.includes(g.pid) ? g : readLastModel(LAST_MODEL_LS)
    if (last.pid && PROVIDERS.includes(last.pid)) return last.pid
    return apiConfig.activeProvider === 'comfyui' ? 'qwen' : apiConfig.activeProvider
  })
  const [model, setModel] = useState(() => readLastGoodModel().model || readLastModel(LAST_MODEL_LS).model || '')
  const taskKey = `gen-${mode}`
  const task = useGenTask(taskKey)
  const busy = task?.status === 'running'
  const err = task?.status === 'error' ? (task.error || '生成失败') : ''
  const result = task?.status === 'done' && task.imageUrl ? { imageUrl: task.imageUrl, modelUsed: task.modelUsed || '', promptUsed: task.promptUsed } : null
  const [zoomImg, setZoomImg] = useState<string | null>(null)
  const [draw, setDraw] = useState<null | { images: DrawResult[]; errors: string[]; prompt: string; values?: Record<string, string[]> }>(null)
  const [, tick] = useState(0)
  // 接收「人物资产生成台」送入的参考图（挂载时并入 refs，一次性消费）
  useEffect(() => {
    const pending = takePendingStudioRefs()
    if (pending.length) { setRefs((r) => [...r, ...pending]); toast.success(`已接收 ${pending.length} 张资产参考图`) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!busy) return
    const h = window.setInterval(() => tick((x) => x + 1), 1000)
    return () => window.clearInterval(h)
  }, [busy])
  const secs = task ? Math.max(0, Math.round((Date.now() - task.startedAt) / 1000)) : 0
  const stage = secs < 3 ? '正在组装提示词并发送请求…' : secs < 50 ? '模型出图中，通常需要 20–40 秒…' : '比平时久一些，仍在等待模型返回…'
  const fileRef = useRef<HTMLInputElement>(null)

  const { data: extras } = useQuery({ queryKey: ['custom-presets'], queryFn: () => loadPresetExtras(true) })
  // 性别跟随：切换性别时，把不在新性别预设集里的已选标签清掉（避免男角配女性化标签）
  const gender = values.gender?.[0] || '女性'
  const prevGender = useRef(gender)
  useEffect(() => {
    if (prevGender.current === gender) return
    prevGender.current = gender
    const next = { ...values }
    let removed = 0
    for (const f of FIELDS) {
      if (f.kind === 'text') continue
      const allowed = presetsFor(f, extras, gender)
      const cur = next[f.key] || []
      const kept = cur.filter((v) => allowed.includes(v))
      if (kept.length !== cur.length) { removed += cur.length - kept.length; next[f.key] = kept }
    }
    if (removed) { setValues(next); toast.info(`已按「${gender}」更新 ${removed} 项不匹配的标签`) }
  }, [gender, extras, values])
  const { data: records } = useQuery({ queryKey: ['custom-records'], queryFn: () => loadRecords(true) })

  const models = useMemo(() => {
    const p = apiConfig.providers[pid]
    const hidden = p.hiddenModels ?? []
    const inPool = (p.modelPool ?? []).filter((id) => id && !hidden.includes(id))
    const pool = inPool.length
      ? inPool
      : PROVIDER_META[pid].models.map((m) => m.value).filter((v) => v !== 'custom' && !hidden.includes(v))
    return Array.from(new Set([...pool, p.model, model].filter((m) => m && !hidden.includes(m))))
  }, [apiConfig, pid, model])
  const curModel = models.includes(model) ? model : (models[0] || '')

  const structured = useMemo(() => assemblePrompt(values), [values])
  const [aiPrompt, setAiPrompt] = useState(() => String(readDraft(DRAFT_LS).aiPrompt ?? ''))
  const [savedResult, setSavedResult] = useState<null | { imageUrl: string; modelUsed: string; promptUsed?: string; startedAt: number }>(
    () => readDraft(DRAFT_LS).result || null,
  )
  const [aiBusy, setAiBusy] = useState(false)
  // 本页临时切换文本模型（null=跟随设置里的默认）；只影响这个页面，不改设置
  const [textPid, setTextPid] = useState<TextModelProviderId | null>(null)
  const textPidEffective = textPid || apiConfig.textModel.active
  const textModelFilled = (p: TextModelProviderId) =>
    p === 'qwen' || p === 'minimax'
      ? Boolean(apiConfig.textModel[p].apiKey.trim() || apiConfig.providers[p].apiKey.trim())
      : Boolean(apiConfig.textModel[p].apiKey.trim())
  const finalPrompt = mode === 'free' ? freePrompt.trim() : (aiPrompt.trim() || structured.prompt)
  const finalNegative = mode === 'free' ? '' : structured.negative

  const writeAiPrompt = async () => {
    if (!structured.prompt.trim()) { toast.error('先在上面选几个要素'); return }
    if (!textModelFilled(textPidEffective)) {
      toast.error(`「${TEXT_MODEL_META[textPidEffective].name}」还没填 API Key`, {
        description: '到「设置 → AI 出提示词 · 文本模型」里填一下，或在这里换一个已配置的厂商',
      })
      return
    }
    setAiBusy(true)
    try {
      const brief = [
        '拍摄要素（已定，不要改动，只做展开）：',
        structured.prompt,
        finalNegative ? `\n需要避免：${finalNegative}` : '',
      ].join('\n')
      const text = await generateTextPrompt(brief, {
        ...apiConfig,
        textModel: { ...apiConfig.textModel, active: textPidEffective },
      })
      setAiPrompt(text)
      saveGeneratedPrompt(text, TEXT_MODEL_META[textPidEffective].name)
      toast.success('提示词已生成，可以直接改；其它生成台的「粘贴已生成提示词」也能取到')
    } catch (e) {
      const msg = String((e as Error).message || '生成失败')
      toast.error('AI 出提示词失败', { description: msg, duration: 9000 })
    } finally {
      setAiBusy(false)
    }
  }

  // 切换厂商时清空模型回落到该厂商默认；首次挂载不清（保留上次成功出图的模型）
  const pidMounted = useRef(false)
  useEffect(() => {
    if (!pidMounted.current) { pidMounted.current = true; return }
    setModel('')
  }, [pid])

  // 任何输入变化即写草稿（生成库载入回填 applyRecord 也会触发这里）；AI 扩写与上次成图一起存，切菜单/刷新都不丢
  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_LS, JSON.stringify({ freePrompt, values, refs, aiPrompt, result: savedResult }))
    } catch { /* 空间满则不存 */ }
  }, [DRAFT_LS, freePrompt, values, refs, aiPrompt, savedResult])

  // 刷新后任务表（模块级 Map）已清空：用草稿里的上次成图把结果卡恢复出来
  useEffect(() => {
    if (!savedResult || task) return
    finishTask(taskKey, { status: 'done', imageUrl: savedResult.imageUrl, modelUsed: savedResult.modelUsed, promptUsed: savedResult.promptUsed })
    // 只在挂载时恢复一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const clearDraft = () => {
    if (!window.confirm(mode === 'free' ? '清空工作区？会清除提示词、AI 扩写、参考图与当前成图（记录值不受影响）' : '清空工作区？会清除要素选择、AI 扩写、参考图与当前成图（记录值不受影响）')) return
    setFreePrompt(''); setValues({}); setRefs([]); setAiPrompt(''); setSavedResult(null); clearTask(taskKey)
    try { window.localStorage.removeItem(DRAFT_LS) } catch { /* ignore */ }
  }

  const upload = async (fs: FileList | null) => {
    if (!fs?.length) return
    for (const f of Array.from(fs)) {
      try { const u = await uploadSample(f); setRefs((r) => [...r, u]) } catch (e) { toast.error(String((e as Error).message || '上传失败')) }
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  // 生成库「载入」回传：结构化页吃 values，自由页吃 prompt；不匹配部分留在会话里给另一页
  useEffect(() => {
    const raw = window.sessionStorage.getItem('aigen_vault_carry')
    if (!raw) return
    window.sessionStorage.removeItem('aigen_vault_carry')
    try {
      const c = JSON.parse(raw)
      if (c.t !== 'custom') { window.sessionStorage.setItem('aigen_vault_carry', raw); return }
      let consumed = false
      if (mode === 'structured' && c.values) { setValues(c.values as Record<string, string[]>); delete c.values; consumed = true }
      if (mode === 'free' && c.prompt) { setFreePrompt(String(c.prompt).replace(/。避免：[\s\S]*$/, '')); delete c.prompt; consumed = true }
      if (consumed && (c.values || c.prompt)) window.sessionStorage.setItem('aigen_vault_carry', JSON.stringify(c))
    } catch { /* 忽略坏快照 */ }
  }, [mode])

  /** 记住本次成功出图的厂商+模型：写全局（其它生成台也跟着走）+ 本页旧键（兼容回退） */
  const rememberModel = (p: ImageProviderId, m: string) => {
    if (!m) return
    rememberLastGoodModel(p, m)
    try { window.localStorage.setItem(LAST_MODEL_LS, JSON.stringify({ pid: p, model: m })) } catch { /* 空间满则不存 */ }
  }

  const run = async () => {
    if (!finalPrompt) return toast.error(mode === 'free' ? '先写提示词' : '至少选一个要素')
    if (busy) return
    const cfg = { ...apiConfig, activeProvider: pid, providers: { ...apiConfig.providers, [pid]: { ...apiConfig.providers[pid], model: curModel } } }
    const recipe: RecipeState = { portrait: null, costume: null, pose: null, extraImages: refs.map((u, i) => ({ id: `c${i}`, name: '参考', url: u })) }
    const withNeg = finalNegative ? `${finalPrompt}。避免：${finalNegative}` : finalPrompt
    const vals = mode === 'structured' ? values : undefined
    startTask(taskKey, finalPrompt.slice(0, 40))
    // 三张抽卡：并行 3 次独立调用，3 张都入生成库，弹窗挑一张作为当前结果
    if (getOutputMode() === 'draw3') {
      try {
        const { images, errors } = await drawThree(() => generateCharacterImage({ recipe, prompt: withNeg, config: cfg }))
        if (!images.length) { finishTask(taskKey, { status: 'error', error: errors[0] || '抽卡失败' }); return }
        for (const im of images) void addGen({ image: im.imageUrl, prompt: withNeg, provider: im.providerUsed, model: im.modelUsed, studio: 'custom', values: vals })
        finishTask(taskKey, { status: 'done', imageUrl: images[0].imageUrl, modelUsed: images[0].modelUsed, promptUsed: withNeg })
        rememberModel(pid, images[0].modelUsed || curModel)
        setDraw({ images, errors, prompt: withNeg, values: vals })
        toast.success(`抽卡完成：${images.length}/3 张，点击挑选（均已存入图片生成记录）`)
      } catch (e) { finishTask(taskKey, { status: 'error', error: String((e as Error)?.message || e) }) }
      return
    }
    try {
      const r = await generateCharacterImage({ recipe, prompt: withNeg, config: cfg })
      finishTask(taskKey, { status: 'done', imageUrl: r.imageUrl, modelUsed: r.modelUsed, promptUsed: withNeg })
      setSavedResult({ imageUrl: r.imageUrl, modelUsed: r.modelUsed, promptUsed: withNeg, startedAt: Date.now() })
      rememberModel(pid, r.modelUsed || curModel)
      toast.success('出图成功')
      void addGen({ image: r.imageUrl, prompt: withNeg, provider: pid, model: r.modelUsed, studio: 'custom', values: vals })
        .then((ok) => { if (ok) toast.success('已存入图片生成记录'); else toast.warning('图片生成记录存取失败（网络）') })
    } catch (e) { finishTask(taskKey, { status: 'error', error: String((e as Error)?.message || e) }) }
  }

  const pickDraw = (im: DrawResult) => {
    if (!draw) return
    finishTask(taskKey, { status: 'done', imageUrl: im.imageUrl, modelUsed: im.modelUsed, promptUsed: draw.prompt })
    setSavedResult({ imageUrl: im.imageUrl, modelUsed: im.modelUsed, promptUsed: draw.prompt, startedAt: Date.now() })
    setDraw(null)
    toast.success('已选用这张作为当前结果')
  }

  /** 一键收进提示词案例库：同一条提示词再出图（哪怕换了模型）只追加样例，不新建条目 */
  const [savingCase, setSavingCase] = useState(false)
  const saveCase = async () => {
    if (!result || savingCase) return
    setSavingCase(true)
    try {
      const blob = await (await fetch(result.imageUrl)).blob()
      const type = blob.type || 'image/jpeg'
      const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
      const file = new File([blob], `gen-${Date.now()}.${ext}`, { type })
      const url = await uploadSample(file)
      const r = await capturePromptCase({
        text: result.promptUsed || finalPrompt,
        sampleUrl: url,
        model: result.modelUsed || curModel,
        type: 'static',
      })
      if (!r.ok) toast.error(r.reason || '写入案例库失败：网络问题，可稍后重试')
      else if (r.reason === 'already') toast.warning('这张已经在案例库里了')
      else if (r.created) toast.success(`已新建案例「${r.title || ''}」`)
      else toast.success(`已并入案例「${r.title || ''}」（追加 1 张样例）`)
      if (r.ok) qc.invalidateQueries({ queryKey: ['prompts'] })
    } catch (e) {
      toast.error(String((e as Error)?.message || '收进案例库失败'))
    } finally {
      setSavingCase(false)
    }
  }

  const persistRecord = async () => {
    if (!finalPrompt) return toast.error('先填内容')
    const name = window.prompt('给这套配置起个名字（存为记录值）', mode === 'free' ? finalPrompt.slice(0, 14) : GROUPS.map(() => '').join('') || '未命名方案') || ''
    if (!name.trim()) return
    const rec: CustomRecord = { id: `rec-${Date.now().toString(36)}`, name: name.trim(), ts: Date.now(), mode, prompt: finalPrompt, values: mode === 'structured' ? values : undefined, refs, lastImage: result?.imageUrl }
    const ok = await saveRecord(rec)
    if (ok) { qc.invalidateQueries({ queryKey: ['custom-records'] }); toast.success('记录值已存入数据库') } else toast.error('写入失败：网络问题')
  }

  const myRecords = useMemo(() => (records || []).filter((r) => r.mode === mode), [records, mode])

  const applyRecord = (r: CustomRecord) => {
    if (r.mode === 'free') { setFreePrompt(r.prompt); setValues({}) } else { setValues(r.values || {}); setFreePrompt('') }
    setRefs(r.refs || [])
    if (r.lastImage) finishTask(taskKey, { status: 'done', imageUrl: r.lastImage, modelUsed: '', promptUsed: r.prompt })
    toast.success(`已载入「${r.name}」`)
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={mode === 'free' ? '全自由生成台' : '结构化生成台'}
        description={mode === 'free' ? '自由提示词 + 任意参考图 + 参数全开，直接生成图片；输入自动缓存' : '按要素词库（镜头/人物/造型/光线…）勾选拼出提示词；预设可自行增删，方案可存为记录值；选择自动缓存'}
        actions={
          <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={clearDraft} title="清除要素/提示词、AI 扩写、参考图与当前成图，回到空白工作区（记录值与图片生成记录不受影响）">
            <EraserIcon className="size-3.5" />
            清空工作区
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="ml-auto flex items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">记录值</span>
          <select className="h-8 max-w-44 rounded-md border border-input bg-transparent px-1 text-xs" value=""
            onChange={(e) => { const r = myRecords.find((x) => x.id === e.target.value); if (r) applyRecord(r) }}>
            <option value="">{myRecords.length ? `已存 ${myRecords.length} 套` : '暂无本页记录'}</option>
            {myRecords.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <Button size="sm" variant="outline" onClick={() => void persistRecord()}><HistoryIcon className="size-3.5" /> 存为记录</Button>
          {myRecords.length ? (
            <Button size="icon" variant="ghost" className="size-8" title="删除当前选中记录需先载入，这里清空列表最后一条"
              onClick={async () => { const last = myRecords[myRecords.length - 1]; if (window.confirm(`删除记录「${last.name}」？`)) { await deleteRecord(last.id); qc.invalidateQueries({ queryKey: ['custom-records'] }) } }}>
              <Trash2Icon className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="glass-card flex flex-col gap-4 rounded-[2px] border p-4">
          {mode === 'free' ? (
            <div className="flex flex-col gap-2">
              <Textarea rows={10} placeholder="自由描述你要的画面：主体、场景、动作、情绪、风格、光线、镜头……参考图会作为底子。"
                value={freePrompt} onChange={(e) => setFreePrompt(e.target.value)} />
              <div className="flex flex-wrap items-center gap-1.5">
            <AiExpandButton value={freePrompt} kind="general" onDone={setFreePrompt} />
            <PromptTransferButtons onPaste={setFreePrompt} />
          </div>
            </div>
          ) : (
            GROUPS.map((g) => (
              <div key={g} className="flex flex-col gap-3 border-b border-border/40 pb-3 last:border-0">
                <div className="text-[11px] font-semibold text-muted-foreground">— {g} —</div>
                {FIELDS.filter((f) => f.group === g).map((f) => (
                  <FieldRow key={f.key} def={f} presets={presetsFor(f, extras, values.gender?.[0])}
                    value={values[f.key] || []}
                    onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
                    onAddPreset={(v) => void addPresetValue(f.key, v).then((ok) => { if (ok) qc.invalidateQueries({ queryKey: ['custom-presets'] }); else toast.error('预设入库失败') })} />
                ))}
              </div>
            ))
          )}
          {mode === 'structured' && (
            <div className="flex flex-col gap-2 rounded-[2px] border border-border bg-muted/40 p-2.5 text-xs leading-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">拼合预览：</span>
                <div className="ml-auto flex items-center gap-1.5">
                  <select
                    aria-label="AI 出提示词使用的文本模型"
                    title="临时切换文本模型：只影响本页，不改设置里的默认"
                    value={textPid ?? ''}
                    onChange={(e) => setTextPid((e.target.value || null) as TextModelProviderId | null)}
                    className="h-7 max-w-[13rem] rounded-[2px] border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    <option value="">默认 · {TEXT_MODEL_META[apiConfig.textModel.active].name}</option>
                    {(['qwen', 'deepseek', 'google', 'minimax'] as TextModelProviderId[]).map((p) => (
                      <option key={p} value={p}>
                        {TEXT_MODEL_META[p].name}
                        {textModelFilled(p) ? '' : '（未配置）'}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-[11px]"
                    disabled={aiBusy || !structured.prompt}
                    title={`用 ${TEXT_MODEL_META[textPidEffective].name} 按已选要素写一段带场景的详细提示词`}
                    onClick={() => void writeAiPrompt()}
                  >
                    {aiBusy ? <LoaderIcon className="size-3 animate-spin" /> : <SparklesIcon className="size-3" />}
                    {aiBusy ? '正在写…' : 'AI 出提示词'}
                  </Button>
                </div>
                {aiPrompt && (
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setAiPrompt('')}>退回拼合</Button>
                )}
              </div>
              <div>{finalPrompt || '（点上面的要素胶囊开始组合）'}</div>
              <div className="text-muted-foreground">反向：{finalNegative || DEFAULT_NEGATIVE}（自动并入提示词「避免：」）</div>
              {aiPrompt && (
                <div className="flex flex-col gap-1.5 border-t border-border pt-2">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="font-mono tracking-[0.14em]">AI 扩写（可直接改）</span>
                    <Button size="sm" variant="ghost" className="h-6 gap-1 px-1.5 text-[11px]" title="复制这段提示词" onClick={() => { void navigator.clipboard.writeText(aiPrompt); toast.success('已复制提示词') }}>
                      <CopyIcon className="size-3" />
                      复制
                    </Button>
                    <span className="ml-auto tabular-nums">{aiPrompt.length} 字</span>
                  </div>
                  <Textarea rows={6} value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} className="bg-background text-xs leading-5" />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="glass-card rounded-[2px] border p-3">
            <div className="mb-1.5 text-xs font-semibold">出图模型（配置与图片生成台同源）</div>
            <div className="flex flex-col gap-2">
              <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={pid} onChange={(e) => setPid(e.target.value as ImageProviderId)}>
                {PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_META[p].name}</option>)}
              </select>
              <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs" value={curModel} onChange={(e) => setModel(e.target.value)}>
                {(models.length ? models : ['']).map((m) => <option key={m} value={m}>{m || '（设置页填模型ID）'}</option>)}
              </select>
            </div>
          </div>
          <div className="glass-card rounded-[2px] border p-3">
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
              参考图（{refs.length}）
              <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => fileRef.current?.click()}><UploadIcon className="size-3" /> 上传</Button>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {refs.map((u, i) => (
                <div key={u + i} className="group relative">
                  <button type="button" onClick={() => setZoomImg(u)} className="block cursor-zoom-in overflow-hidden rounded-lg" title="点击看大图"><img src={u} className="size-16 rounded-lg border object-cover transition hover:opacity-90" alt="" /></button>
                  <button type="button" onClick={() => setRefs((r) => r.filter((_, j) => j !== i))}
                    className="absolute right-0.5 top-0.5 rounded bg-black/60 p-0.5 opacity-0 group-hover:opacity-100"><XIcon className="size-3 text-white" /></button>
                </div>
              ))}
              {!refs.length && <div className="text-xs text-muted-foreground">参考图可选：上传人物/服装/构图底子可提高一致性；不传=纯文生图</div>}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">出图方式</span>
            <OutputModeSelect />
          </div>
          <Button size="lg" className={cn('w-full bg-foreground text-background hover:bg-foreground/90 rounded-[2px]', busy && 'opacity-70')} disabled={busy} onClick={() => void run()}>
            {busy ? <LoaderIcon className="size-4 animate-spin" /> : <SparklesIcon className="size-4" />} {busy ? `生成中 ${secs}s` : '开始生成'}
          </Button>
          {busy && (
            <div className="glass-card rounded-[2px] border p-3">
              <div className="flex items-center gap-2 text-xs font-medium">
                <LoaderIcon className="size-3.5 animate-spin text-primary" />{stage}
                <span className="ml-auto tabular-nums text-muted-foreground">{secs}s</span>
              </div>
              <div className="gen-progress mt-2" />
              <div className="mt-1.5 text-[11px] leading-4 text-muted-foreground">可以放心切到其它菜单，生成在后台继续；完成后弹提示，回到本页即见结果（整页刷新会中断本次等待）。</div>
            </div>
          )}
          {err && <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">{err}</div>}
          {result && (
            <div className="glass-card flex flex-col gap-2 rounded-[2px] border p-3">
              <button type="button" onClick={() => setZoomImg(result.imageUrl)} className="block w-full cursor-zoom-in overflow-hidden rounded-lg border" title="点击查看大图，可缩放/翻页式预览">
                <img src={result.imageUrl} alt="生成结果" className="w-full object-contain transition hover:opacity-95" />
              </button>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setRefs((r) => [...r, result.imageUrl])}><ImageIcon className="size-3.5" /> 追加为参考</Button>
                <a className="inline-flex" href={result.imageUrl} download={downloadFileName({ model: result.modelUsed, provider: pid, ts: task?.startedAt, src: result.imageUrl })}><Button size="sm" variant="outline"><DownloadIcon className="size-3.5" /> 下载</Button></a>
                <Button size="sm" variant="outline" disabled={savingCase} title="把这张图和提示词、模型收进提示词案例库；同一条提示词再出图只会追加样例" onClick={() => void saveCase()}>
                  <BookmarkPlusIcon className="size-3.5" /> {savingCase ? '收进案例库…' : '加入提示词案例库'}
                </Button>
              </div>
              {result.modelUsed && <div className="text-[10px] text-muted-foreground">模型：{result.modelUsed}</div>}
              {result.promptUsed && (
                <div className="rounded-lg border bg-muted/40 p-2.5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">最终发送的提示词</span>
                    <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard.writeText(result.promptUsed!); toast.success('已复制') }}><CopyIcon className="size-3.5" /> 复制</Button>
                  </div>
                  <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-all text-xs leading-relaxed">{result.promptUsed}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <ImageViewer imageUrl={zoomImg || ''} open={Boolean(zoomImg)} onOpenChange={(open) => !open && setZoomImg(null)} downloadName={downloadFileName({ model: result?.modelUsed, provider: pid, ts: task?.startedAt, src: zoomImg || undefined })} />
      <DrawPickerDialog open={!!draw} images={draw?.images || []} errors={draw?.errors || []} onPick={pickDraw} onClose={() => setDraw(null)} />
    </div>
  )
}
