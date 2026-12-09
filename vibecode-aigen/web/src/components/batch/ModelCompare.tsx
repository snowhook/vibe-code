/// 批量子模块①：多模型对比生成。同一提示词+参考图发给多个模型各出一张并排对比。
/// 支持「一键预设（各已配置厂商的默认模型）」+「完全自主勾选多厂商多模型」。
import { useEffect } from 'react'
import { LoaderIcon, SparklesIcon, WandSparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { PromptTransferButtons } from '@/components/common/PromptTransferButtons'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'
import { generateCharacterImage, PROVIDER_META } from '@/services/aiGenerator'
import type { ImageProviderId, RecipeState } from '@/types/gallery'
import { BATCH_CONCURRENCY, batchId, poolRun, type BatchResult } from '@/lib/batchPool'
import { compareStore, useRunState, useSlice } from '@/lib/batchState'
import { RefPicker } from './RefPicker'
import { AiExpandButton } from '@/components/common/AiExpandButton'
import { BatchResults } from './BatchResults'
import { BatchSizeSelect } from './BatchSizeSelect'

const PROVIDERS: ImageProviderId[] = ['qwen', 'doubao', 'kling', 'minimax', 'gpt', 'gemini', 'custom']
type Sel = { pid: ImageProviderId; model: string }
const keyOf = (s: Sel) => `${s.pid}::${s.model}`

export function ModelCompare() {
  const { apiConfig } = useStudio()
  // 状态放模块级 store（不是 useState）：切到别的菜单时组件会卸载，
  // 但生成任务还在跑——卸载后写入仍然有效，回来就能看到结果；localStorage 兜住整页刷新。
  const { prompt, refs, selected, results, size } = useSlice(compareStore)
  const { running, progress } = useRunState(compareStore)
  const setPrompt = (v: string) => compareStore.set({ prompt: v })
  const setSize = (v: string) => compareStore.set({ size: v })
  const setRefs = (v: string[]) => compareStore.set({ refs: v })
  const setSelected = (next: Sel[] | ((prev: Sel[]) => Sel[])) =>
    compareStore.set((prev) => ({ ...prev, selected: typeof next === 'function' ? next(prev.selected) : next }))
  const setResults = (next: BatchResult[] | ((prev: BatchResult[]) => BatchResult[])) =>
    compareStore.set((prev) => ({ ...prev, results: typeof next === 'function' ? next(prev.results) : next }))
  const setRunning = (v: boolean) => compareStore.setRun({ running: v })
  const setProgress = (p: { done: number; total: number } | null) => compareStore.setRun({ progress: p })

  const modelsFor = (pid: ImageProviderId): string[] => {
    const p = apiConfig.providers[pid]
    const hidden = p.hiddenModels ?? []
    if (pid === 'custom') return Array.from(new Set([p.customModel || p.model].filter(Boolean)))
    const pool = (p.modelPool ?? []).filter((id) => id && !hidden.includes(id))
    const base = pool.length ? pool : PROVIDER_META[pid].models.map((m) => m.value).filter((v) => v !== 'custom' && !hidden.includes(v))
    // 默认模型也要过 hidden：否则在设置里删掉的错误型号会一直挂在清单第一位
    return Array.from(new Set([...base, p.model].filter((m) => m && !hidden.includes(m))))
  }
  const configured = (pid: ImageProviderId) => Boolean(apiConfig.providers[pid].apiKey?.trim())
  const selKeys = new Set(selected.map(keyOf))
  const toggle = (s: Sel) => setSelected((prev) => prev.some((x) => keyOf(x) === keyOf(s)) ? prev.filter((x) => keyOf(x) !== keyOf(s)) : [...prev, s])

  // 已选里如果有模型已经被删掉/隐藏（设置页里清掉的错误型号），自动从选择里剔除，
  // 否则它会一直留在「生成清单」里继续跑。
  useEffect(() => {
    if (!selected.length) return
    const keep = selected.filter((s) => modelsFor(s.pid).includes(s.model))
    if (keep.length !== selected.length) {
      setSelected(keep)
      toast.info(`已移除 ${selected.length - keep.length} 个已失效的模型`, { duration: 4000 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiConfig, selected])

  const preset = () => {
    const picks: Sel[] = []
    for (const pid of PROVIDERS) {
      if (!configured(pid)) continue
      const m = apiConfig.providers[pid].model || modelsFor(pid)[0]
      if (m) picks.push({ pid, model: m })
    }
    if (!picks.length) return toast.warning('没有已配置 API Key 的厂商，先去设置页填 Key')
    setSelected(picks)
    toast.success(`已选 ${picks.length} 个厂商的默认模型，可继续增减`)
  }

  const run = async () => {
    const text = prompt.trim()
    if (!text) return toast.error('先写提示词')
    if (!selected.length) return toast.error('至少选一个模型')
    if (running) return
    const recipe: RecipeState = { portrait: null, costume: null, pose: null, extraImages: refs.map((u, i) => ({ id: `b${i}`, name: '参考', url: u })) }
    const init: BatchResult[] = selected.map((s) => ({ id: batchId('cmp'), label: s.model, sublabel: PROVIDER_META[s.pid].name, prompt: text, provider: s.pid, model: s.model, status: 'pending' }))
    setResults(init)
    setRunning(true)
    setProgress({ done: 0, total: init.length })
    const settled = await poolRun(selected, async (s, i) => {
      setResults((prev) => prev.map((r, j) => (j === i ? { ...r, status: 'running' } : r)))
      const cfg = { ...apiConfig, activeProvider: s.pid, providers: { ...apiConfig.providers, [s.pid]: { ...apiConfig.providers[s.pid], model: s.model } } }
      return generateCharacterImage({ recipe, prompt: text, config: cfg, size: size || 'auto' })
    }, BATCH_CONCURRENCY, (done, total) => setProgress({ done, total }))
    setResults((prev) => prev.map((r, i) => {
      const s = settled[i]
      return s.ok
        ? { ...r, status: 'done', imageUrl: s.value.imageUrl, model: s.value.modelUsed || r.model, provider: s.value.providerUsed }
        : { ...r, status: 'error', error: s.error }
    }))
    setRunning(false)
    const okCount = settled.filter((s) => s.ok).length
    toast.success(`对比完成：${okCount}/${selected.length} 张成功`)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="glass-card rounded-[2px] border p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold">提示词（所有模型共用）</span>
        </div>
        <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="写一段提示词，下面勾选的每个模型都会用它各出一张…" className="text-xs" />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <AiExpandButton value={prompt} kind="general" onDone={setPrompt} />
          <PromptTransferButtons onPaste={setPrompt} />
        </div>
        <div className="mt-2"><RefPicker refs={refs} onChange={setRefs} label="共用参考图" /></div>
      </div>

      <div className="glass-card rounded-[2px] border p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">选择对比模型（已选 {selected.length}）</span>
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={preset}>
            <SparklesIcon className="size-3" /> 一键预设：各厂商默认模型
          </Button>
          {selected.length > 0 && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setSelected([])}>清空选择</Button>
          )}
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <BatchSizeSelect value={size} onChange={setSize} />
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
                      <button
                        key={m}
                        type="button"
                        disabled={!ok}
                        onClick={() => toggle({ pid, model: m })}
                        className={cn('rounded-md border px-2 py-1 text-[11px] transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-transparent hover:bg-muted', !ok && 'cursor-not-allowed opacity-40')}
                      >
                        {m}
                      </button>
                    )
                  }) : <span className="text-[11px] text-muted-foreground">（设置页填模型 ID 后可选）</span>}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <Button className="h-9" disabled={running || !selected.length || !prompt.trim()} onClick={() => void run()}>
        {running ? <LoaderIcon className="size-4 animate-spin" /> : <WandSparklesIcon className="size-4" />}
        {running ? `对比生成中 ${progress?.done ?? 0}/${progress?.total ?? selected.length}` : `开始对比生成（${selected.length} 个模型）`}
      </Button>

      <BatchResults results={results} running={running} progress={progress} onClear={() => setResults([])} />
    </div>
  )
}