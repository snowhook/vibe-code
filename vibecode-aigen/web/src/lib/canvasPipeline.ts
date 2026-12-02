/**
 * 画布流水线：把「一块画布 = 一个制作意图」翻译成的步骤计划真正跑出来。
 *
 * 一张画板常见表达是：人物 → 穿上这套服装 → 进入这个场景 → 让场景动起来。
 * 这不是"一段场景描述"，而是**一串操作**：先合成静帧，再拿静帧当首帧生成视频。
 * 所以这里按 plan 的 steps 逐步执行：image 步 = 多图参考合成一张图，video 步 = 首帧生视频。
 */
import { generateCharacterImage, toPublicHttpsUrl } from '@/services/aiGenerator'
import { referenceImageUrl } from '@/lib/recipeImages'
import { generateVideo } from '@/lib/videoGen'
import type { ApiConfig, ExtraReferenceImage, RecipeState } from '@/types/gallery'
import type { BoardPlan } from '@/lib/boardReader'

export interface PipelineStepResult {
  index: number
  kind: 'image' | 'video'
  prompt: string
  note?: string
  url: string
  model?: string
}

export interface PipelineRunResult {
  steps: PipelineStepResult[]
  /** 最后一张静帧（视频步的首帧来源） */
  lastImage: string
  /** 若计划里有 video 步 */
  videoUrl?: string
}

/**
 * 素材 URL 归一：站点相对路径（/footprint-images/…）→ 绝对 https，供厂商侧拉取。
 * 已经是 https/data: 的原样返回。
 */
export function normalizeRefUrl(url: string): string {
  const u = (url || '').trim()
  if (!u) return u
  if (/^(https?:|data:|blob:)/i.test(u)) return u
  return toPublicHttpsUrl(referenceImageUrl(u))
}

/** 把若干张参考图塞进一个空 RecipeState（顺序即提示词里的「第1张/第2张」） */
export function recipeFromRefs(urls: string[]): RecipeState {
  const extraImages: ExtraReferenceImage[] = urls.map((url, i) => ({
    id: `canvas-ref-${i + 1}`,
    name: `第${i + 1}张`,
    url,
  }))
  return { portrait: null, costume: null, pose: null, extraImages }
}

/** 执行画布计划；每步完成即回调，便于界面边跑边显示 */
export async function runCanvasPlan(opts: {
  plan: BoardPlan
  /** 画布素材节点 id → 图片 URL（data: 或站点相对路径都行） */
  nodeUrls: Record<string, string>
  config: ApiConfig
  signal?: AbortSignal
  onStep?: (r: PipelineStepResult, done: number, total: number) => void
  onProgress?: (text: string) => void
}): Promise<PipelineRunResult> {
  const { plan, nodeUrls, config, signal, onStep, onProgress } = opts
  const steps = plan.steps
  const results: PipelineStepResult[] = []
  let lastImage = ''

  const resolve = (refs: string[]): string[] =>
    refs
      .map((r) => {
        const key = String(r || '').trim()
        if (!key) return ''
        if (key === '$prev') return lastImage
        const url = nodeUrls[key] || nodeUrls[key.replace(/^img:/, '')] || ''
        return normalizeRefUrl(url)
      })
      .filter(Boolean)

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    if (signal?.aborted) throw new Error('已取消')

    if (step.kind === 'image') {
      const refs = resolve(step.refs)
      if (!refs.length) throw new Error(`第 ${i + 1} 步没有可用的参考图（检查连线是否指向图片素材）`)
      onProgress?.(`第 ${i + 1}/${steps.length} 步：合成画面…`)
      const out = await generateCharacterImage({
        recipe: recipeFromRefs(refs),
        prompt: step.prompt,
        config,
        signal,
      })
      lastImage = out.imageUrl
      const r: PipelineStepResult = {
        index: i,
        kind: 'image',
        prompt: step.prompt,
        note: step.note,
        url: out.imageUrl,
        model: out.modelUsed,
      }
      results.push(r)
      onStep?.(r, i + 1, steps.length)
      continue
    }

    // video 步
    const refs = resolve(step.refs)
    const first = refs[0] || lastImage
    if (!first) throw new Error(`第 ${i + 1} 步是视频步，但没有首帧图`)
    const vm = config.videoModel
    const provider = (vm?.active || 'kling') as keyof typeof vm
    onProgress?.(`第 ${i + 1}/${steps.length} 步：生成视频（${String(provider)}）…`)
    const v = await generateVideo({
      config,
      provider: vm?.active || 'kling',
      prompt: step.prompt,
      image: first,
      duration: 5,
      ratio: '16:9',
      signal,
      onProgress,
    })
    lastImage = first
    const r: PipelineStepResult = {
      index: i,
      kind: 'video',
      prompt: step.prompt,
      note: step.note,
      url: v.url,
      model: v.model || String(provider),
    }
    results.push(r)
    onStep?.(r, i + 1, steps.length)
  }

  return {
    steps: results,
    lastImage,
    videoUrl: results.find((r) => r.kind === 'video')?.url,
  }
}
