/**
 * 让多模态模型「读画板」：把参考板（多张素材 + 文字标注 + 箭头关系）读成一段真实场景的视频描述。
 *
 * 为什么需要它：视频模型的 image2video 只吃「一张照片」。把拼贴板直接当首帧，模型会把
 * 拼贴当成一张真实画面去重新想象 → 版式、人物、文字全乱。正确做法是把板当**参考**：
 * 先让能看多图的模型把板读成一句话场景描述，再拿这句描述 + 一张干净的首帧去生成。
 *
 * 注意：读板**必须用视觉对话模型**（qwen-vl / gpt-4o / gemini-flash 这类），
 * 生图模型（qwen-image、seedream、kling、wanx…）根本不能「看图说话」，必须排除。
 */
import { smartFetch } from '@/services/aiGenerator'
import type { ApiConfig } from '@/types/gallery'

const SYSTEM = `你是影视分镜与场景设计师。用户给你一张「参考板」截图，以及一份结构化清单（板上每块素材的位置与说明、素材之间的箭头关系、整体设定）。
请把这张参考板读成**一个真实拍摄场景的单镜头视频描述**。

硬规则：
1. 板上的文字、箭头、标注框、拼贴边界都是**注释**，不是画面内容；成片里不许出现箭头、边框、标注文字、分栏拼贴的感觉。
2. 把多块素材理解为同一场景里的不同元素或不同视角（例如正面/侧面/环境），把它们统一成一个连贯空间里的具体人物与景物。
3. 只输出一段中文描述（120–260 字），不分点、不解释、不加标题。
4. 描述里要包含：场景与时间/光线、主体（年龄气质、发型、服装材质与颜色）、动作与情绪、与前后的互动关系、镜头运动（推/拉/摇/跟随）、整体氛围。
5. 不要出现「素材1」「画板」「拼贴」「参考图」「如图」这类词，也不要提到这是图片。`

/** 各家能看图的对话模型（顺序即优先级：越靠前越便宜好用） */
const VISION_MODELS: Record<string, string[]> = {
  qwen: ['qwen-vl-max-latest', 'qwen-vl-max', 'qwen-vl-plus'],
  openai: ['gpt-4o', 'gpt-4o-mini'],
  gemini: ['gemini-2.5-flash', 'gemini-2.0-flash'],
  deepseek: ['deepseek-vl2'],
}

/** 画布 => 执行计划：每一步要么是「合成一张图」，要么是「把一张图变成视频」 */
export interface BoardPlanStep {
  kind: 'image' | 'video'
  /** 参考图：素材节点 id（如 img1）或上一步的结果 $prev */
  refs: string[]
  prompt: string
  /** 给用户看的一行说明 */
  note?: string
}

export interface BoardPlan {
  summary: string
  steps: BoardPlanStep[]
}

const PLAN_SYSTEM = `你是「画布编排器」。用户在一张无限画布上摆素材图、写文字、用箭头把它们连起来，表达一个制作意图：**用哪几张素材、做什么、最后要什么**。
文字是用户写的口语指令，箭头表示素材之间的参与关系与先后。

请把它翻译成一串可执行的步骤（JSON），规则：
1. 只为最终交付做**最少**的步骤。典型链路：① 让人物穿上服装 → ② 把穿上服装的人物放进场景 → ③ 让这个场景动起来。
2. 每一步只能引用清单里真实存在的素材节点 id（如 "img2"），或上一步结果 "$prev"。同一步最多 3 张参考图。
3. 参考图**顺序即指代**：prompt 里必须写「第1张…第2张…」来说明谁是谁、做什么，不能写「素材1」。
4. 人物 + 服装 → 该步 prompt 必须要求：正面全身、保留原脸、真实照片质感、服装细节（颜色/材质/版型）与参考一致、干净背景、不要拼贴。
5. 人物 + 场景（含上一步结果）→ 该步 prompt 必须要求：把这个人放进该场景、全身或膝盖以上、符合场景透视与光线、不要文字与边框。
6. 视频步骤：prompt 只写**什么在动**（人群往来、旋转木马转动、风吹头发与衣角、镜头缓缓推近、主体轻微转头），不要重述人物设定；steps 里只能有 1 个 video 步，且必须是最后一步。
7. 若画布只有一个素材、没有可用指令，就只出 1 步（image 或 video）。
8. 最多 4 步。只输出 JSON，不要解释、不要 markdown 代码块。

JSON 形状：
{"summary":"一句话说清要做什么","steps":[{"kind":"image","refs":["img1","img2"],"prompt":"…","note":"让她穿上这套衣服"},{"kind":"video","refs":["$prev"],"prompt":"…","note":"让场景动起来"}]}`

const cleanKey = (s?: string) => (s || '').replace(/[\s"'`]/g, '').trim()

/** 明显不是「能看图的对话模型」的型号（生图 / 视频 / 向量 / 语音），读板时绝不能用 */
const NOT_VISION =
  /(image|wanx|wan-|seedream|seedance|kolors|kling|flux|dall|midjourney|sdxl|stable-diffusion|veo|sora|hailuo|minimax-image|embedding|rerank|tts|audio|asr)/i

/** 型号看起来像不像「能读图」的对话模型（用户手填的型号要过这一关） */
export function isVisionModelId(id: string): boolean {
  const s = (id || '').trim()
  if (!s) return false
  return !NOT_VISION.test(s)
}

interface VisionTarget {
  provider: string
  endpoint: string
  apiKey: string
  models: string[]
}

function toChatEndpoint(baseUrl: string): string {
  const base = (baseUrl || '').trim().replace(/\/+$/, '')
  if (!base) return ''
  if (/\/chat\/completions$/i.test(base)) return base
  if (/\/(v1|openai|compatible-mode\/v1)$/i.test(base)) return `${base}/chat/completions`
  return `${base}/v1/chat/completions`
}

/**
 * 读板候选（只含配了 Key 的厂商）：
 * ① 用户「文本模型」里选中的那家（若它填了自己偏好的模型且像视觉模型，排第一）；
 * ② 其它已配 Key 的厂商（qwen / gemini / openai）。
 */
export function visionTargets(config: ApiConfig): VisionTarget[] {
  const out: VisionTarget[] = []
  const seen = new Set<string>()
  const push = (provider: string, baseUrl: string, apiKey: string, preferred?: string) => {
    const key = cleanKey(apiKey)
    if (!key) return
    const endpoint = toChatEndpoint(baseUrl)
    if (!endpoint || seen.has(endpoint)) return
    seen.add(endpoint)
    const models = Array.from(
      new Set(
        [
          isVisionModelId(preferred || '') ? String(preferred).trim() : '',
          ...(VISION_MODELS[provider] || []),
        ].filter(Boolean),
      ),
    )
    if (!models.length) return
    out.push({ provider, endpoint, apiKey: key, models })
  }

  const tm = config.textModel as unknown as
    | Record<string, { baseUrl?: string; apiKey?: string; model?: string }>
    | undefined
  const active = (config.textModel?.active || 'qwen') as string
  const entry = tm?.[active] || tm?.qwen
  push(
    active,
    (entry?.baseUrl || '').trim() ||
      (active === 'qwen' ? (config.providers?.qwen?.baseUrl || '').trim() : ''),
    cleanKey(entry?.apiKey) ||
      (active === 'qwen' ? cleanKey(config.providers?.qwen?.apiKey) : ''),
    (entry?.model || '').trim(),
  )

  const q = config.providers?.qwen
  if (q) push('qwen', q.baseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1', q.apiKey)
  const g = config.providers?.gemini
  if (g) push('gemini', g.baseUrl || 'https://generativelanguage.googleapis.com/v1beta/openai', g.apiKey)
  const o = config.providers?.gpt
  if (o) push('openai', o.baseUrl || 'https://api.openai.com/v1', o.apiKey)
  return out
}

/** 正在用哪些模型读板（给界面显示，避免用户不知道是谁在读） */
export function visionPlanLabel(config: ApiConfig): string {
  const t = visionTargets(config)
  if (!t.length) return '未配置视觉模型'
  const first = t[0]
  return `${first.provider} / ${first.models[0]}${t.length > 1 ? `（另有 ${t.length - 1} 家兜底）` : ''}`
}

/**
 * 统一的多模态调用：逐家厂商、逐个视觉模型尝试，全部失败才报错，
 * 错误里带上每一次尝试的状态，方便判断是"没权限"还是"型号不对"。
 */
async function askVision(opts: {
  system: string
  userText: string
  image: string
  config: ApiConfig
  signal?: AbortSignal
  temperature?: number
  maxTokens?: number
  /** 要求模型只吐 JSON（支持 OpenAI 兼容的 response_format） */
  jsonMode?: boolean
}): Promise<{ text: string; model: string; provider: string }> {
  const { system, userText, image, config, signal, temperature = 0.3, maxTokens = 1000, jsonMode = false } = opts
  const targets = visionTargets(config)
  if (!targets.length) {
    throw new Error(
      '读板需要视觉模型：请到「系统环境设置」填「阿里云百炼 Qwen」（用 qwen-vl）或 Gemini / OpenAI 的 Key',
    )
  }
  const attempts: string[] = []
  for (const t of targets) {
    for (const model of t.models) {
      if (signal?.aborted) throw new Error('已取消')
      try {
        const send = async (withJsonMode: boolean) => {
          return await smartFetch(
            t.endpoint,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.apiKey}` },
              body: JSON.stringify({
                model,
                messages: [
                  { role: 'system', content: system },
                  {
                    role: 'user',
                    content: [
                      { type: 'text', text: userText },
                      { type: 'image_url', image_url: { url: image } },
                    ],
                  },
                ],
                temperature,
                max_tokens: maxTokens,
                // Gemini / 百炼的 OpenAI 兼容层认这个字段，能强制只吐 JSON 对象
                ...(withJsonMode ? { response_format: { type: 'json_object' } } : {}),
              }),
              signal,
            },
            // 读板一律走服务端代理：dashscope / gemini / openai 都在白名单里，
            // 直连会被浏览器 CORS 拦成 "Failed to fetch"，与模型无关却看不出原因。
            true,
          )
        }
        let res = await send(jsonMode)
        // 少数兼容层不认 response_format → 同一个模型去掉它重试一次
        if (!res.ok && jsonMode && res.status === 400) res = await send(false)
        if (!res.ok) {
          // 401/403 说明这家 Key 没有多模态权限 → 只跳过这家，继续试别家
          attempts.push(`${t.provider}/${model}: HTTP ${res.status}`)
          if (res.status === 401 || res.status === 403) break
          continue
        }
        const json: any = await res.json().catch(() => null)
        const raw = json?.choices?.[0]?.message?.content
        const text =
          typeof raw === 'string'
            ? raw
            : Array.isArray(raw)
              ? raw.map((c: any) => (typeof c === 'string' ? c : c?.text || '')).join(' ')
              : ''
        const clean = text.replace(/\s*\n+\s*/g, ' ').trim()
        if (!clean) {
          attempts.push(`${t.provider}/${model}: 返回空内容`)
          continue
        }
        return { text: clean.replace(/^["“]|["”]$/g, ''), model, provider: t.provider }
      } catch (e) {
        const msg = String((e as Error)?.message || e)
        if (signal?.aborted) throw new Error('已取消')
        attempts.push(`${t.provider}/${model}: ${msg}`)
      }
    }
  }
  throw new Error(`读板失败，已尝试：${attempts.join('；') || '无可用模型'}`)
}

/** 读板（结构化）：把画布读成可执行的步骤计划 */
export async function planBoardFromCanvas(opts: {
  image: string
  brief: string
  config: ApiConfig
  signal?: AbortSignal
}): Promise<{ plan: BoardPlan; model: string; raw: string }> {
  const { image, brief, config, signal } = opts
  const base = `画布清单：\n${brief}\n\n请输出 JSON 计划。`
  const strict =
    '只输出一个 JSON 对象：第一个字符必须是 {，最后一个字符必须是 }；不要解释、不要 markdown 代码块、不要用中文全角引号。' +
    '形状如 {"summary":"…","steps":[{"kind":"image","refs":["img1"],"prompt":"…"}]}'
  let lastRaw = ''
  let model = ''
  for (const [i, userText] of [base, `${strict}\n\n${base}`].entries()) {
    const out = await askVision({
      system: PLAN_SYSTEM,
      userText,
      image,
      config,
      signal,
      temperature: i === 0 ? 0.2 : 0,
      // JSON 计划里有 4 段长提示词，1200 tokens 会被截断 → 直接给足
      maxTokens: 3000,
      jsonMode: true,
    })
    model = out.model
    lastRaw = out.text
    const plan = parsePlan(out.text)
    if (plan) return { plan, model, raw: out.text }
  }
  const peek = lastRaw.slice(0, 160).replace(/\s+/g, ' ')
  throw new Error(`模型（${model}）没按 JSON 出计划，返回开头是：「${peek}…」（可再点一次，或在「系统环境设置 → 文本模型」换一家）`)
}

/** 从模型输出里抠出 JSON 计划并做基本校验 */
export function parsePlan(raw: string): BoardPlan | null {
  const text = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let obj: any
  try {
    obj = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  const stepsIn = Array.isArray(obj?.steps) ? obj.steps : Array.isArray(obj) ? obj : []
  const steps: BoardPlanStep[] = []
  for (const s of stepsIn) {
    const rawKind = String(s?.kind || s?.type || '').toLowerCase()
    const kind: 'image' | 'video' = rawKind.includes('video') ? 'video' : 'image'
    const refsIn = s?.refs ?? s?.ref ?? s?.images ?? s?.inputs ?? []
    const refs = (Array.isArray(refsIn) ? refsIn : [refsIn])
      .map((r: any) => String(typeof r === 'object' && r ? (r.id ?? r.ref ?? '') : r))
      .filter(Boolean)
      .slice(0, 3)
    const prompt = String(s?.prompt || s?.description || s?.text || '').trim()
    if (!prompt) continue
    steps.push({ kind, refs, prompt, note: String(s?.note || s?.title || '').trim() || undefined })
    if (steps.length >= 4) break
  }
  if (!steps.length) return null
  // 视频步必须最后且只有一个
  const firstVideo = steps.findIndex((s) => s.kind === 'video')
  if (firstVideo >= 0) {
    const v = steps[firstVideo]
    const kept = steps.filter((s) => s.kind !== 'video')
    kept.push(v)
    return { summary: String(obj?.summary || '').trim(), steps: kept }
  }
  return { summary: String(obj?.summary || '').trim(), steps }
}

/** 读板（散文）：返回一段可直接交给视频模型的场景描述 */
export async function readBoardToPrompt(opts: {
  image: string
  brief: string
  config: ApiConfig
  signal?: AbortSignal
}): Promise<{ text: string; model: string }> {
  const { image, brief, config, signal } = opts
  const out = await askVision({
    system: SYSTEM,
    userText: `参考板清单：\n${brief}\n\n请按上面的规则，把它读成一个真实场景的单镜头描述。`,
    image,
    config,
    signal,
    temperature: 0.7,
    maxTokens: 900,
  })
  return { text: out.text, model: out.model }
}
