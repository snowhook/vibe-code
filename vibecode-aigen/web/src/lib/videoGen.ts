// 图生视频 / 文生视频：四家厂商适配（可灵 / 阿里云百炼 Wan / 豆包 Seedance / MiniMax 海螺）
// 与生图共用同一份厂商 baseUrl + apiKey，只有「视频模型」在系统环境设置里单独选。
import type { ApiConfig, VideoModelConfig, VideoProviderId } from '@/types/gallery'
import { smartFetch } from '@/services/aiGenerator'
import { klingAuthHeader } from './klingAuth'

export interface VideoMeta {
  name: string
  /** 内置可选模型（下拉提示，可手输） */
  models: string[]
  defaultBase: string
  /** 支持的首帧图生视频？ */
  image2video: boolean
  hint: string
}

export const VIDEO_PROVIDER_IDS: VideoProviderId[] = ['gemini', 'kling', 'qwen', 'doubao', 'minimax']

export const VIDEO_META: Record<VideoProviderId, VideoMeta> = {
  gemini: {
    name: 'Google Gemini（Veo）',
    models: ['veo-3.1-fast-generate-preview', 'veo-3.1-generate-preview', 'veo-3.0-fast-generate-001', 'veo-2.0-generate-001'],
    defaultBase: 'https://generativelanguage.googleapis.com/v1beta',
    image2video: true,
    hint: '用 Gemini API Key（与生图同一把）；Veo 按秒计费，账号需已开通视频生成权限',
  },
  kling: {
    name: '可灵',
    models: ['kling-v2-6', 'kling-v2-5-turbo', 'kling-v1-6'],
    defaultBase: 'https://api-beijing.klingai.com',
    image2video: true,
    hint: '按秒计费，5 秒约 1 元档；首帧图 + 动作描述效果最好',
  },
  qwen: {
    name: '阿里云百炼',
    models: ['wan2.5-i2v-preview', 'wan2.2-i2v-plus', 'wan2.1-i2v-turbo'],
    defaultBase: 'https://dashscope.aliyuncs.com',
    image2video: true,
    hint: '与生图同一把百炼 Key；异步任务，通常 1–3 分钟出片',
  },
  doubao: {
    name: '豆包 Seedance',
    models: [
      'doubao-seedance-2-0-260128',
      'doubao-seedance-2-5-260628',
      'doubao-seedance-2-5-flash-261115',
      'doubao-seedance-2-0-fast-260128',
      'doubao-seedance-2-0-mini-260615',
    ],
    defaultBase: 'https://ark.cn-beijing.volces.com/api/v3',
    image2video: true,
    hint: '与生图同一把方舟 Key；视频模型要在火山方舟「开通管理」里单独开通（图片能出、视频 403 就是没开通）',
  },
  minimax: {
    name: 'MiniMax 海螺',
    models: ['MiniMax-Hailuo-02', 'MiniMax-Hailuo-2.3', 'T2V-01'],
    defaultBase: 'https://api.minimaxi.com/v1',
    image2video: true,
    hint: '按条计费；首帧图必传，成片 6 秒或 10 秒',
  },
}

export interface VideoGenParams {
  config: ApiConfig
  provider: VideoProviderId
  model?: string
  prompt: string
  /** 首帧图（data URL 或 http URL）；纯文生视频时留空 */
  image?: string
  duration?: number
  ratio?: '16:9' | '9:16' | '1:1'
  signal?: AbortSignal
  onProgress?: (text: string) => void
}

export interface VideoResult {
  url: string
  taskId: string
  provider: VideoProviderId
  model: string
}

const trimSlash = (s: string) => (s || '').trim().replace(/\/+$/, '')

/** 各家视频模型 ID 长什么样：用来从「模型清单」里挑出视频那几个，也用来把生图池里的视频模型剔掉 */
const VIDEO_ID_HINT: Record<VideoProviderId, RegExp> = {
  gemini: /veo/i,
  kling: /(video|i2v|t2v|kling-v\d)/i,
  qwen: /(wan.*(i2v|t2v|video)|video-synthesis|wanx.*video)/i,
  doubao: /seedance/i,
  minimax: /(hailuo|video)/i,
}

export function isVideoModelId(provider: VideoProviderId, rawId: string): boolean {
  const id = String(rawId || '').replace(/^models\//, '')
  return VIDEO_ID_HINT[provider]?.test(id) ?? false
}

/** 某家厂商的视频模型候选：内置清单 + 用户加的池，去掉用户删掉的 */
export function videoModelOptions(provider: VideoProviderId, cfg?: VideoModelConfig): string[] {
  const hidden = cfg?.hidden ?? []
  const out: string[] = []
  for (const id of [...(VIDEO_META[provider]?.models ?? []), ...(cfg?.pool ?? [])]) {
    if (!id || hidden.includes(id) || out.includes(id)) continue
    out.push(id)
  }
  if (cfg?.model && !out.includes(cfg.model)) out.unshift(cfg.model)
  return out
}
const stripDataUrl = (s: string) => s.replace(/^data:[^;]+;base64,/, '')
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new Error('已取消'))
    }, { once: true })
  })

function providerCfg(config: ApiConfig, provider: VideoProviderId) {
  const meta = VIDEO_META[provider]
  const p = config.providers[provider]
  const base = trimSlash(p?.baseUrl || '') || meta.defaultBase
  const key = (p?.apiKey || '').trim()
  if (!key) throw new Error(`先在「系统环境设置」里填 ${meta.name} 的 API Key（与生图共用那一份）`)
  const cfg = config.videoModel?.[provider]
  const chosen = (cfg?.model || '').trim()
  // 视频模型栏里可能留着生图型号（如 MiniMax-H3 是图片模型），不能拿它打视频接口
  const usable = videoModelOptions(provider, cfg).filter((m) => isVideoModelId(provider, m))
  const model = chosen && isVideoModelId(provider, chosen) ? chosen : usable[0] || ''
  if (!model) {
    throw new Error(
      `「${meta.name}」没有可用的视频模型：当前填的是 ${chosen || '（空）'}，不在视频型号清单里。` +
        `请到「系统环境设置 → ${meta.name} → 视频模型」里换一个（可用：${meta.models.join(' / ')}）`,
    )
  }
  return { meta, base, key, model }
}

async function readJson(res: Response): Promise<any> {
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    throw new Error(`响应不是完整 JSON（HTTP ${res.status}）：${text.slice(0, 160)}`)
  }
  if (!res.ok) {
    const msg =
      json?.error?.message ||
      json?.message ||
      json?.base_resp?.status_msg ||
      json?.output?.message ||
      text.slice(0, 200)
    throw new Error(`HTTP ${res.status}：${msg}`)
  }
  return json
}

async function postJson(url: string, body: unknown, headers: Record<string, string>, config: ApiConfig, signal?: AbortSignal) {
  const res = await smartFetch(
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    },
    config.useProxy,
  )
  return readJson(res)
}

async function getJson(url: string, headers: Record<string, string>, config: ApiConfig, signal?: AbortSignal) {
  const res = await smartFetch(url, { method: 'GET', headers, signal }, config.useProxy)
  return readJson(res)
}

/** 统一轮询：每 6 秒一次，最长 15 分钟 */
async function poll(
  fn: () => Promise<{ done: boolean; url?: string; error?: string; wait?: string }>,
  onProgress?: (text: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const started = Date.now()
  for (let i = 0; i < 150; i++) {
    if (signal?.aborted) throw new Error('已取消')
    const r = await fn()
    if (r.error) throw new Error(r.error)
    if (r.done && r.url) return r.url
    const sec = Math.round((Date.now() - started) / 1000)
    onProgress?.(r.wait || `生成中… 已等待 ${sec} 秒`)
    await sleep(6000, signal)
  }
  throw new Error('等待超时（15 分钟还没出片），到厂商控制台看任务状态')
}

/** 各家支持的秒数档位（null = 任意整数）；不支持的档位就取最接近的那一档，交给模型自己的内置规则 */
const DURATION_STEPS: Record<VideoProviderId, number[] | null> = {
  gemini: [4, 6, 8],
  kling: [5, 10],
  qwen: [5, 10],
  doubao: null,
  minimax: [6, 10],
}

export function snapDuration(provider: VideoProviderId, seconds: number): number {
  const steps = DURATION_STEPS[provider]
  if (!steps || !steps.length) return seconds
  return steps.reduce((best, s) => (Math.abs(s - seconds) < Math.abs(best - seconds) ? s : best), steps[0])
}

/** 生成一段视频，返回成片 URL（厂商临时地址，建议立刻下载） */
/** 记住每家「上一次真正成功的视频型号」：账号权限不同，不必每次都先撞 403 */
const LAST_GOOD_KEY = 'aigen_last_good_video_model_v1'
function lastGoodModel(provider: VideoProviderId): string {
  try {
    const m = JSON.parse(localStorage.getItem(LAST_GOOD_KEY) || '{}')
    return String(m?.[provider] || '')
  } catch {
    return ''
  }
}
function rememberGoodModel(provider: VideoProviderId, model: string): void {
  try {
    const m = JSON.parse(localStorage.getItem(LAST_GOOD_KEY) || '{}')
    m[provider] = model
    localStorage.setItem(LAST_GOOD_KEY, JSON.stringify(m))
  } catch {
    /* localStorage 不可用时静默跳过 */
  }
}

export async function generateVideo(p: VideoGenParams): Promise<VideoResult> {  const { config, provider, signal, onProgress } = p
  const { meta, base, key, model } = providerCfg(config, provider)
  const prompt = (p.prompt || '').trim() || '镜头缓缓推进，人物轻微呼吸与转头，画面稳定，光线自然'
  /** 界面给 5/10/15 三档，原值发给模型；某家只认固定档位时取最接近的那一档 */
  const duration = snapDuration(provider, p.duration || 5)
  const ratio = p.ratio || '16:9'
  const image = p.image || ''
  if (!image && !meta.image2video) throw new Error(`${meta.name} 需要首帧图`)

  onProgress?.('已提交任务，等待厂商受理…')
  const remembered = lastGoodModel(provider)

  if (provider === 'gemini') {
    // Veo：Gemini API 的 long-running operation，比别家多一次「拿 operation」的轮询
    const rawBase = trimSlash(base)
    const gBase = /\/v1(beta)?$/.test(rawBase) ? rawBase : `${rawBase}/v1beta`
    const imagePart = image
      ? { bytesBase64Encoded: stripDataUrl(image), mimeType: image.match(/^data:(image\/[a-z+]+)/i)?.[1] || 'image/jpeg' }
      : undefined
    // 不同账号/地区可用的 Veo 型号不一样，404 就换下一个型号再试
    const candidates = Array.from(
      new Set([
        remembered,
        model,
        'veo-3.1-fast-generate-preview',
        'veo-3.1-generate-preview',
        'veo-3.0-fast-generate-001',
        'veo-3.0-generate-001',
        'veo-2.0-generate-001',
      ].filter(Boolean)),
    )
    let sub: any = null
    let usedModel = model
    const tried: string[] = []
    for (const m of candidates) {
      try {
        sub = await postJson(
          `${gBase}/models/${encodeURIComponent(m)}:predictLongRunning`,
          {
            instances: [{ prompt, ...(imagePart ? { image: imagePart } : {}) }],
            parameters: { aspectRatio: ratio, resolution: '720p', durationSeconds: duration, personGeneration: 'allow_adult' },
          },
          { 'x-goog-api-key': key },
          config,
          signal,
        )
        usedModel = m
        break
      } catch (e) {
        const msg = String((e as Error)?.message || e)
        tried.push(`${m}: ${msg.slice(0, 80)}`)
        if (/HTTP 40[04]|not found|NOT_FOUND/i.test(msg)) continue
        throw e
      }
    }
    if (!sub) {
      throw new Error(
        `Google 这个 Key 没有可用的视频模型（Veo）：${tried.join('；')}。` +
          `Veo 需要在 Google AI Studio 单独开通并计费（免费 Key 一律 404 model not found）。` +
          `可以先改用可灵 / 千问 / 豆包 / MiniMax 出视频。`,
      )
    }
    const opName = String(sub?.name || '')
    if (!opName) throw new Error(`Veo 没返回 operation：${sub?.error?.message || JSON.stringify(sub).slice(0, 160)}`)
    const rawUrl = await poll(async () => {
      const j = await getJson(`${gBase}/${opName}`, { 'x-goog-api-key': key }, config, signal)
      if (j?.error) return { done: false, error: `Veo 失败：${j.error.message || '未知原因'}` }
      if (!j?.done) return { done: false, wait: '生成中…' }
      const samples = j?.response?.generateVideoResponse?.generatedSamples || j?.response?.generatedVideos || []
      const uri = samples?.[0]?.video?.uri || samples?.[0]?.video?.videoBytes
      if (!uri) return { done: false, error: 'Veo 完成了但没给出视频地址' }
      return { done: true, url: String(uri) }
    }, onProgress, signal)
    // 文件地址不带 Key 打不开，这里补上（只在本机使用）
    const url = /^https?:/.test(rawUrl) && !/[?&]key=/.test(rawUrl)
      ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`
      : rawUrl
    rememberGoodModel(provider, usedModel)
    return { url, taskId: opName, provider, model: usedModel }
  }

  if (provider === 'kling') {
    const auth = await klingAuthHeader(key)
    const path = image ? '/v1/videos/image2video' : '/v1/videos/text2video'
    const body: Record<string, unknown> = {
      model_name: model,
      prompt,
      duration: String(duration),
      mode: 'std',
      cfg_scale: 0.5,
      aspect_ratio: ratio,
    }
    if (image) body.image = stripDataUrl(image).startsWith('http') ? image : stripDataUrl(image)
    const sub = await postJson(`${base}${path}`, body, { Authorization: auth }, config, signal)
    if (sub?.code !== 0 && sub?.code !== undefined) throw new Error(`可灵：${sub?.message || sub?.code}`)
    const taskId = String(sub?.data?.task_id || '')
    if (!taskId) throw new Error('可灵没返回 task_id，检查模型名是否已开通')
    const url = await poll(async () => {
      const j = await getJson(`${base}${path}/${taskId}`, { Authorization: auth }, config, signal)
      const st = String(j?.data?.task_status || '')
      if (st === 'succeed') return { done: true, url: j?.data?.task_result?.videos?.[0]?.url }
      if (st === 'failed') return { done: false, error: `可灵生成失败：${j?.data?.task_status_msg || '未知原因'}` }
      return { done: false, wait: st === 'submitted' ? '排队中…' : '生成中…' }
    }, onProgress, signal)
    return { url, taskId, provider, model }
  }

  if (provider === 'qwen') {
    const origin = new URL(base).origin
    const sub = await postJson(
      `${origin}/api/v1/services/aigc/video-generation/video-synthesis`,
      {
        model,
        input: { prompt, ...(image ? { img_url: image } : {}) },
        parameters: { resolution: '720P', duration, prompt_extend: true, watermark: false },
      },
      { Authorization: `Bearer ${key}`, 'X-DashScope-Async': 'enable' },
      config,
      signal,
    )
    const taskId = String(sub?.output?.task_id || '')
    if (!taskId) throw new Error(`百炼没返回 task_id：${sub?.message || JSON.stringify(sub).slice(0, 160)}`)
    const url = await poll(async () => {
      const j = await getJson(`${origin}/api/v1/tasks/${taskId}`, { Authorization: `Bearer ${key}` }, config, signal)
      const st = String(j?.output?.task_status || '')
      if (st === 'SUCCEEDED') return { done: true, url: j?.output?.video_url }
      if (st === 'FAILED' || st === 'CANCELED' || st === 'UNKNOWN')
        return { done: false, error: `百炼生成失败：${j?.output?.message || st}` }
      return { done: false, wait: st === 'PENDING' ? '排队中…' : '生成中…' }
    }, onProgress, signal)
    return { url, taskId, provider, model }
  }

  if (provider === 'doubao') {
    const content: any[] = [{ type: 'text', text: `${prompt}\n--ratio ${ratio} --duration ${duration}` }]
    if (image) content.push({ type: 'image_url', image_url: { url: image } })
    // 方舟账号能用的 Seedance 型号因开通情况而异：403 AccessDenied / 404 NotFound 就换下一个再试
    const candidates = Array.from(
      new Set([
        remembered,
        model,
        'doubao-seedance-2-0-260128',
        'doubao-seedance-2-5-flash-261115',
        'doubao-seedance-2-5-260628',
        'doubao-seedance-2-0-fast-260128',
        'doubao-seedance-2-0-mini-260615',
      ].filter(Boolean)),
    )
    let sub: any = null
    let usedModel = model
    const tried: string[] = []
    for (const m of candidates) {
      try {
        sub = await postJson(`${base}/contents/generations/tasks`, { model: m, content }, { Authorization: `Bearer ${key}` }, config, signal)
        usedModel = m
        break
      } catch (e) {
        const msg = String((e as Error)?.message || e)
        tried.push(`${m}: ${msg.slice(0, 90)}`)
        if (/HTTP 40[034]|AccessDenied|NotFound|not exist|do not have access/i.test(msg)) continue
        throw e
      }
    }
    if (!sub) {
      throw new Error(
        `豆包这个 Key 没有可用的视频模型（Seedance）：${tried.join('；')}。` +
          `请到火山方舟控制台「开通管理」里开通 Seedance 视频模型（图片能出、视频报 403 就是没开通视频）。`,
      )
    }
    const taskId = String(sub?.id || '')
    if (!taskId) throw new Error(`方舟没返回任务 id：${sub?.error?.message || JSON.stringify(sub).slice(0, 160)}`)
    const url = await poll(async () => {
      const j = await getJson(`${base}/contents/generations/tasks/${taskId}`, { Authorization: `Bearer ${key}` }, config, signal)
      const st = String(j?.status || '')
      if (st === 'succeeded') return { done: true, url: j?.content?.video_url }
      if (st === 'failed') return { done: false, error: `Seedance 失败：${j?.error?.message || '未知原因'}` }
      return { done: false, wait: st === 'queued' ? '排队中…' : `生成中… ${j?.progress ?? ''}` }
    }, onProgress, signal)
    rememberGoodModel(provider, usedModel)
    return { url, taskId, provider, model: usedModel }
  }

  // minimax
  const sub = await postJson(
    `${base}/video_generation`,
    {
      model,
      prompt,
      duration,
      resolution: '1080P',
      ...(image ? { first_frame_image: image } : {}),
    },
    { Authorization: `Bearer ${key}` },
    config,
    signal,
  )
  const baseResp = sub?.base_resp
  const taskId = String(sub?.task_id || '')
  if (!taskId) {
    const msg = String(baseResp?.status_msg || JSON.stringify(sub || {}).slice(0, 160))
    const hint =
      baseResp?.status_code === 2013
        ? '（这个型号不能用于视频生成，换成 MiniMax-Hailuo-02 / MiniMax-Hailuo-2.3 / T2V-01）'
        : baseResp?.status_code === 1004
          ? '（Key 被拒：确认填的是 MiniMax 控制台的 API Key）'
          : baseResp?.status_code === 1008
            ? '（余额或额度不足）'
            : ''
    throw new Error(`海螺没返回 task_id（code=${baseResp?.status_code ?? '-'}）：${msg}${hint}`)
  }
  const url = await poll(async () => {
    const q = await getJson(`${base}/query/video_generation?task_id=${encodeURIComponent(taskId)}`, { Authorization: `Bearer ${key}` }, config, signal)
    const st = String(q?.status || '')
    if (st === 'Fail') return { done: false, error: `海螺生成失败：${q?.base_resp?.status_msg || '未知原因'}` }
    if (st !== 'Success') return { done: false, wait: st === 'Queueing' ? '排队中…' : '生成中…' }
    const fileId = String(q?.file_id || '')
    if (!fileId) return { done: false, error: '海螺返回 Success 但没有 file_id' }
    const f = await getJson(`${base}/files/retrieve?file_id=${encodeURIComponent(fileId)}`, { Authorization: `Bearer ${key}` }, config, signal)
    const dl = String(f?.file?.download_url || '')
    if (!dl) return { done: false, error: '海螺没给出下载地址' }
    return { done: true, url: dl }
  }, onProgress, signal)
  return { url, taskId, provider, model }
}

/** 最近生成的视频（本地记录，最多 30 条） */
export interface VideoRecord {
  id: string
  ts: number
  url: string
  provider: VideoProviderId
  model: string
  prompt: string
  thumb?: string
}

const REC_KEY = 'aigen_video_records_v1'

export function loadVideoRecords(): VideoRecord[] {
  try {
    const raw = localStorage.getItem(REC_KEY)
    const arr = raw ? (JSON.parse(raw) as VideoRecord[]) : []
    return Array.isArray(arr) ? arr.filter((r) => r && r.url) : []
  } catch {
    return []
  }
}

export function addVideoRecord(rec: Omit<VideoRecord, 'id' | 'ts'>): VideoRecord[] {
  const item: VideoRecord = { ...rec, id: `vid-${Date.now().toString(36)}`, ts: Date.now() }
  const next = [item, ...loadVideoRecords()].slice(0, 30)
  try {
    localStorage.setItem(REC_KEY, JSON.stringify(next))
  } catch {
    /* 配额满就算了，不影响出片 */
  }
  return next
}

export function removeVideoRecord(id: string): VideoRecord[] {
  const next = loadVideoRecords().filter((r) => r.id !== id)
  try {
    localStorage.setItem(REC_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  return next
}
