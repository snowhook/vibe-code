// AIKit 前端封装——门户后端 /api/aikit/*（连通性检测 + 可用模型列表）
// 契约见 D:\DSH\output\aipose\AIKIT-API.md：POST JSON，CORS *，不落 Key，限流 30 次/60s/IP。
import type { ImageProviderId } from '@/types/gallery'
import { klingAuthHeader } from '@/lib/klingAuth'

export interface AikitModel {
  id: string
  label?: string
}

export interface AikitResult {
  ok?: boolean
  auth?: boolean
  via?: 'models' | 'probe' | string
  count?: number
  models?: AikitModel[]
  error?: string
  tries?: { url: string; status: number; body?: string }[]
}

/** 哪些厂商在 AIKit 服务端有预设（其余走直连 /models 兜底） */
export const AIKIT_PRESET: Partial<Record<ImageProviderId, string>> = {
  gemini: 'gemini',
  gpt: 'openai',
  qwen: 'qwen',
  doubao: 'ark',
}

async function postJson(url: string, body: Record<string, unknown>): Promise<Response> {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

/** 服务端 AIKit：models（拉列表，顺带测连通） */
export async function aikitModels(opts: { provider?: string; apiKey?: string; baseUrl?: string; model?: string }): Promise<AikitResult> {
  const body: Record<string, unknown> = {}
  if (opts.provider) body.provider = opts.provider
  if (opts.baseUrl) body.baseUrl = opts.baseUrl
  if (opts.apiKey) body.apiKey = opts.apiKey
  if (opts.model) body.model = opts.model
  const r = await postJson('/api/aikit/models', body)
  const j = (await r.json().catch(() => null)) as (AikitResult & { detail?: string }) | null
  if (!j) return { ok: false, error: `HTTP ${r.status}` }
  if (!r.ok && !j.error) j.error = `${r.status === 403 ? '端点不在服务端白名单：' : ''}${j.detail || `HTTP ${r.status}`}`
  return j
}

/** 服务端 AIKit：test（只测连通，允许无列表接口的厂商） */
export async function aikitTest(opts: { provider?: string; apiKey?: string; baseUrl?: string; model?: string }): Promise<AikitResult> {
  const body: Record<string, unknown> = {}
  if (opts.provider) body.provider = opts.provider
  if (opts.baseUrl) body.baseUrl = opts.baseUrl
  if (opts.apiKey) body.apiKey = opts.apiKey
  if (opts.model) body.model = opts.model
  const r = await postJson('/api/aikit/test', body)
  const j = (await r.json().catch(() => null)) as (AikitResult & { detail?: string }) | null
  if (!j) return { ok: false, error: `HTTP ${r.status}` }
  if (!r.ok && !j.error) j.error = `${r.status === 403 ? '端点不在服务端白名单：' : ''}${j.detail || `HTTP ${r.status}`}`
  return j
}

/** 预设外厂商兜底：经同源 /api/proxy 打 GET {v1}/models（避免浏览器直连被 CORS 掩盖真实错误） */
export async function directModels(baseUrl: string, apiKey: string): Promise<AikitResult> {
  let base = (baseUrl || '').trim().replace(/\/+$/, '')
  if (!base) return { ok: false, error: '未填 Base URL' }
  if (!/^https?:\/\//.test(base)) return { ok: false, error: 'Base URL 需以 http(s):// 开头' }
  if (!/\/models$/.test(base)) base = /\/v\d+$/.test(base) ? `${base}/models` : `${base}/v1/models`
  const host = (() => {
    try {
      return new URL(base).hostname
    } catch {
      return ''
    }
  })()
  try {
    const r = await fetch('/api/proxy', {
      method: 'GET',
      headers: { 'x-target-url': base, ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    })
    const text = await r.text().catch(() => '')
    if (r.status === 403 && /Target origin not allowed/i.test(text)) {
      return { ok: false, error: `域名未放行：${host} 不在服务端代理白名单里，需要在 server.py 的 POSE_PROXY_ALLOWED_HOSTS/SUFFIXES 加一条` }
    }
    if (r.status === 401 || r.status === 403) return { ok: false, auth: false, error: `Key 被拒（HTTP ${r.status}）：${text.slice(0, 220)}` }
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}：${text.slice(0, 220)}` }
    let j: { data?: { id: string }[] } | null = null
    try {
      j = JSON.parse(text) as { data?: { id: string }[] }
    } catch {
      return { ok: true, auth: true, via: 'probe', error: '端点可达，但返回的不是模型列表（该服务可能没有 /models）' }
    }
    const models = Array.isArray(j?.data) ? j.data.map((m) => ({ id: String(m.id) })) : []
    if (!models.length) return { ok: true, auth: true, via: 'probe', count: 0, error: '接口返回 200 但无模型列表' }
    return { ok: true, auth: true, via: 'models', count: models.length, models }
  } catch (e) {
    return { ok: false, error: `探测失败：${String((e as Error)?.message ?? e)}` }
  }
}

/** 可灵官方 API 没有 /models，用「查任务列表」轻量接口验 Key（走同源代理避 CORS） */
async function klingProbe(baseUrl: string, apiKey: string): Promise<AikitResult> {
  const base = (baseUrl || 'https://api-beijing.klingai.com').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) return { ok: false, error: 'Base URL 需以 http(s):// 开头' }
  const v1 = /\/v1$/.test(base) ? base : `${base}/v1`
  const target = `${v1}/images/generations?pageNum=1&pageSize=1`
  try {
    const auth = await klingAuthHeader(apiKey)
    const r = await fetch('/api/proxy', {
      method: 'GET',
      headers: { 'x-target-url': target, Authorization: auth },
    })
    if (r.status === 401 || r.status === 403) return { ok: false, auth: false, error: `Key 被拒（HTTP ${r.status}）` }
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}` }
    const j = (await r.json().catch(() => null)) as { code?: number; message?: string } | null
    if (j && typeof j.code === 'number' && j.code !== 0) {
      const extra =
        j.code === 1002
          ? '（这把 Key 不是三段式 JWT：确认填的是控制台「API 密钥」本身，而不是 AK 或 SK 中的一段）'
          : j.code === 1003
            ? '（JWT 未被认可：AK/SK 填错或已失效）'
            : ''
      return { ok: false, auth: false, error: `可灵返回 code=${j.code}：${j.message || '鉴权失败'}${extra}` }
    }
    return { ok: true, auth: true, via: 'probe' }
  } catch (e) {
    return { ok: false, error: `探测失败：${String((e as Error)?.message ?? e)}` }
  }
}

/** 统一入口：厂商有服务端预设走 AIKit（403 再兜底直连）；没有就直接 GET /models */
export async function probeProvider(
  provider: ImageProviderId,
  opts: { apiKey: string; baseUrl: string; model?: string; want: 'models' | 'test' }
): Promise<AikitResult> {
  if (provider === 'kling') return klingProbe(opts.baseUrl, opts.apiKey)
  const preset = AIKIT_PRESET[provider]
  if (preset) {
    const j = await (opts.want === 'models' ? aikitModels : aikitTest)({
      provider: preset,
      apiKey: opts.apiKey || undefined,
      baseUrl: opts.baseUrl || undefined,
      model: opts.model || undefined,
    })
    if (j.ok || !/白名单|403/.test(String(j.error ?? ''))) return j
  }
  if (opts.want === 'models') return directModels(opts.baseUrl, opts.apiKey)
  const d = await directModels(opts.baseUrl, opts.apiKey)
  return d.ok || d.auth === false ? d : { ok: false, error: d.error }
}

/** 把 AikitResult 归一成人话 + 颜色 */
export function probeSummary(j: AikitResult): { text: string; tone: 'ok' | 'bad' | 'warn' } {
  if (j.ok && j.auth !== false) {
    if (j.via === 'models' && (j.count ?? 0) > 0) return { text: `✓ 连通，Key 有效（拉到 ${j.count} 个模型）`, tone: 'ok' }
    return { text: '✓ 连通，Key 有效', tone: 'ok' }
  }
  if (j.ok === false && j.auth === false) return { text: `✗ ${j.error || 'Key 无效（401/403）'}`, tone: 'bad' }
  if (j.ok && j.auth === undefined && j.via === 'probe') return { text: '✓ 端点可达（上游未鉴权拒绝）', tone: 'ok' }
  return { text: `✗ ${j.error || '未知错误'}`, tone: 'bad' }
}
