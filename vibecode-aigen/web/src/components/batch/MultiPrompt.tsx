/// 批量子模块②：多提示词连续生成。一行一条提示词、每条可单独配参考图，共用一个模型逐条出图（小并发）。
import { AiExpandButton } from '@/components/common/AiExpandButton'
import { useMemo, useState } from 'react'
import { ListPlusIcon, LoaderIcon, PlusIcon, Trash2Icon, WandSparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { PromptTransferButtons } from '@/components/common/PromptTransferButtons'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'
import { generateCharacterImage, PROVIDER_META } from '@/services/aiGenerator'
import { readLastGoodModel, rememberLastGoodModel } from '@/lib/lastModel'
import type { ImageProviderId, RecipeState } from '@/types/gallery'
import { BATCH_CONCURRENCY, batchId, poolRun, type BatchResult } from '@/lib/batchPool'
import { multiStore, useRunState, useSlice, type BatchRow as Row } from '@/lib/batchState'
import { RefPicker } from './RefPicker'
import { BatchResults } from './BatchResults'
import { BatchSizeSelect } from './BatchSizeSelect'

const PROVIDERS: ImageProviderId[] = ['qwen', 'doubao', 'kling', 'minimax', 'gpt', 'gemini', 'custom']

export function MultiPrompt() {
  const { apiConfig } = useStudio()
  const [lastGood] = useState(() => readLastGoodModel())
  // 同 ModelCompare：状态放模块级 store，切页/卸载不中断、结果不丢。
  const { pid: savedPid, model, rows, bulk, results, size } = useSlice(multiStore)
  const { running, progress } = useRunState(multiStore)
  const setSize = (v: string) => multiStore.set({ size: v })
  const pid: ImageProviderId =
    savedPid && PROVIDERS.includes(savedPid as ImageProviderId)
      ? (savedPid as ImageProviderId)
      : lastGood.pid && PROVIDERS.includes(lastGood.pid)
        ? lastGood.pid
        : apiConfig.activeProvider === 'comfyui'
          ? 'qwen'
          : apiConfig.activeProvider
  const setPid = (p: ImageProviderId) => multiStore.set({ pid: p, model: '' })
  const setModel = (m: string) => multiStore.set({ model: m })
  const setRows = (next: Row[] | ((prev: Row[]) => Row[])) =>
    multiStore.set((prev) => ({ ...prev, rows: typeof next === 'function' ? next(prev.rows) : next }))
  const setBulk = (v: string) => multiStore.set({ bulk: v })
  const setResults = (next: BatchResult[] | ((prev: BatchResult[]) => BatchResult[])) =>
    multiStore.set((prev) => ({ ...prev, results: typeof next === 'function' ? next(prev.results) : next }))
  const setRunning = (v: boolean) => multiStore.setRun({ running: v })
  const setProgress = (p: { done: number; total: number } | null) => multiStore.setRun({ progress: p })

  const models = useMemo(() => {
    const p = apiConfig.providers[pid]
    const hidden = p.hiddenModels ?? []
    if (pid === 'custom') return Array.from(new Set([p.customModel || p.model, model].filter(Boolean)))
    const pool = (p.modelPool ?? []).filter((id) => id && !hidden.includes(id))
    const base = pool.length ? pool : PROVIDER_META[pid].models.map((m) => m.value).filter((v) => v !== 'custom' && !hidden.includes(v))
    // 默认模型与上次选的模型也要过 hidden：删掉的错误型号不许再出现在下拉里
    return Array.from(new Set([...base, p.model, model].filter((m) => m && !hidden.includes(m))))
  }, [apiConfig, pid, model])
  const curModel = models.includes(model) ? model : (models[0] || '')

  const addRow = () => setRows((r) => [...r, { id: batchId('row'), prompt: '', refs: [] }])
  const removeRow = (id: string) => setRows((r) => (r.length > 1 ? r.filter((x) => x.id !== id) : r))
  const patchRow = (id: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const bulkAdd = () => {
    const lines = bulk.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    if (!lines.length) return toast.warning('没有可添加的提示词')
    setRows((r) => [...r.filter((x) => x.prompt.trim() || x.refs.length), ...lines.map((p) => ({ id: batchId('row'), prompt: p, refs: [] }))])
    setBulk('')
    toast.success(`已添加 ${lines.length} 条提示词`)
  }

  const run = async () => {
    const valid = rows.filter((r) => r.prompt.trim())
    if (!valid.length) return toast.error('至少填一条提示词')
    if (!curModel) return toast.error('先在设置页填模型 ID')
    if (running) return
    const init: BatchResult[] = valid.map((r) => ({ id: batchId('mp'), label: r.prompt.trim().slice(0, 28), sublabel: curModel, prompt: r.prompt.trim(), provider: pid, model: curModel, status: 'pending' }))
    setResults(init)
    setRunning(true)
    setProgress({ done: 0, total: init.length })
    const settled = await poolRun(valid, async (r, i) => {
      setResults((prev) => prev.map((x, j) => (j === i ? { ...x, status: 'running' } : x)))
      const recipe: RecipeState = { portrait: null, costume: null, pose: null, extraImages: r.refs.map((u, k) => ({ id: `r${k}`, name: '参考', url: u })) }
      const cfg = { ...apiConfig, activeProvider: pid, providers: { ...apiConfig.providers, [pid]: { ...apiConfig.providers[pid], model: curModel } } }
      return generateCharacterImage({ recipe, prompt: r.prompt.trim(), config: cfg, size: size || 'auto' })
    }, BATCH_CONCURRENCY, (done, total) => setProgress({ done, total }))
    setResults((prev) => prev.map((x, i) => {
      const s = settled[i]
      return s.ok
        ? { ...x, status: 'done', imageUrl: s.value.imageUrl, model: s.value.modelUsed || x.model, provider: s.value.providerUsed }
        : { ...x, status: 'error', error: s.error }
    }))
    setRunning(false)
    const firstOk = settled.find((s) => s.ok)
    if (firstOk && firstOk.ok) rememberLastGoodModel(pid, firstOk.value.modelUsed || curModel)
    const okCount = settled.filter((s) => s.ok).length
    toast.success(`连续生成完成：${okCount}/${valid.length} 张成功`)
  }

  const validCount = rows.filter((r) => r.prompt.trim()).length
  return (
    <div className="flex flex-col gap-4">
      <div className="glass-card rounded-[2px] border p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">出图模型（所有提示词共用）</span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <select className="h-8 rounded-md border border-input bg-transparent px-2 text-xs sm:w-44" value={pid} onChange={(e) => { setPid(e.target.value as ImageProviderId); setModel('') }}>
            {PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_META[p].name}</option>)}
          </select>
          <select className="h-8 flex-1 rounded-md border border-input bg-transparent px-2 text-xs" value={curModel} onChange={(e) => setModel(e.target.value)}>
            {(models.length ? models : ['']).map((m) => <option key={m} value={m}>{m || '（设置页填模型 ID）'}</option>)}
          </select>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <BatchSizeSelect value={size} onChange={setSize} />
        </div>
      </div>

      <div className="glass-card rounded-[2px] border p-3">
        <div className="mb-1.5 text-xs font-semibold">批量粘贴（一行一条提示词）</div>
        <Textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={3} placeholder={'每行一条提示词，例如：\n红裙少女站在樱花树下\n赛博朋克城市夜景中的机械师'} className="text-xs" />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <AiExpandButton
            value={bulk}
            kind="general"
            label="AI 扩写（逐行）"
            onDone={(t) => setBulk(t.split(/\n+/).map((x) => x.trim()).filter(Boolean).join('\n'))}
          />
          <PromptTransferButtons
            onPaste={(t) => setRows((r) => [...r, { id: batchId('row'), prompt: t, refs: [] }])}
          />
        </div>
        <Button size="sm" variant="outline" className="mt-2 h-7 px-2 text-[11px]" onClick={bulkAdd}>
          <ListPlusIcon className="size-3" /> 添加为多行
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold">提示词列表（{validCount} 条有效）</span>
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={addRow}><PlusIcon className="size-3" /> 添加一行</Button>
        </div>
        {rows.map((r, i) => (
          <div key={r.id} className="glass-card flex flex-col gap-2 rounded-[2px] border p-2.5">
            <div className="flex items-start gap-2">
              <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded bg-muted text-[10px] text-muted-foreground">{i + 1}</span>
              <Textarea value={r.prompt} onChange={(e) => patchRow(r.id, { prompt: e.target.value })} rows={2} placeholder="这条提示词…" className="flex-1 text-xs" />
              <Button size="sm" variant="ghost" className="h-7 px-1.5 text-muted-foreground" disabled={rows.length <= 1} onClick={() => removeRow(r.id)} aria-label="删除此行"><Trash2Icon className="size-3.5" /></Button>
            </div>
            <div className="pl-7"><RefPicker refs={r.refs} onChange={(refs) => patchRow(r.id, { refs })} label="本条参考图" /></div>
          </div>
        ))}
      </div>

      <Button className="h-9" disabled={running || !validCount || !curModel} onClick={() => void run()}>
        {running ? <LoaderIcon className="size-4 animate-spin" /> : <WandSparklesIcon className="size-4" />}
        {running ? `连续生成中 ${progress?.done ?? 0}/${progress?.total ?? validCount}` : `开始连续生成（${validCount} 条）`}
      </Button>

      <BatchResults results={results} running={running} progress={progress} onClear={() => setResults([])} />
    </div>
  )
}