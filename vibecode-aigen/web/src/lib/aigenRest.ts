/**
 * aigen REST 数据层客户端（同源 /api/aigen/*，SQLite 底座 aigen.db）。
 * 存储统一改造·阶段二：增量写 + 行级 CAS + 分页 + 单文件备份。
 * 读：REST 优先，网络失败回退旧 KV（见 merged.ts / 各 lib）。
 * 写：REST 主写 + 旧 KV 整包镜像（观察期保留，供回滚/对账）。
 */
import { token } from './kv'

const BASE = '/api/aigen'

export interface RestResult<T = any> {
  ok: boolean
  status: number
  data: T
}

/** 通用请求：非 GET 带 X-Footprint-Token；网络抖动退避重试；最终失败抛错（调用方决定回退）。 */
async function req<T = any>(method: string, path: string, body?: unknown, tries = 2): Promise<RestResult<T>> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    headers['content-type'] = 'application/json'
    headers['X-Footprint-Token'] = token()
  }
  let lastErr: unknown = null
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(BASE + path, {
        method,
        headers,
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      })
      let data: any = null
      try { data = await res.json() } catch { /* 空体 */ }
      return { ok: res.ok, status: res.status, data: data as T }
    } catch (e) {
      lastErr = e
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 400 * (i + 1)))
    }
  }
  throw lastErr ?? new Error(`[aigenRest] ${method} ${path} 网络失败`)
}

// ── 元信息 / 运维 ────────────────────────────────────────────────
export const restMeta = () => req('GET', '/meta')
export const restReconcile = () => req('GET', '/reconcile')
export const restImportKv = () => req('POST', '/import-kv')
export const restBackup = () => req('POST', '/backup')
export const restSetReadSource = (src: 'kv' | 'rest') => req('POST', '/read-source', { source: src })

// ── entries（图库条目：portrait/costume/pose/expression，raw 整行）──────
export interface EntryRow {
  key: string
  kind: string
  id: string
  num_key?: string
  raw: any
  arch?: number
  ts?: number
  name?: string
  thumb?: string
  orig?: string
  ver?: number
  expected_ver?: number
}
export async function restEntries(kind?: string): Promise<EntryRow[]> {
  const q = kind ? `?kind=${encodeURIComponent(kind)}` : ''
  const r = await req<{ ok: boolean; items: EntryRow[] }>('GET', `/entries${q}`)
  if (!r.ok) throw new Error(`[aigenRest] entries list HTTP ${r.status}`)
  return r.data.items || []
}
export async function restEntriesUpsert(rows: EntryRow[]): Promise<{ ok: boolean; conflict?: boolean }> {
  if (!rows.length) return { ok: true }
  const r = await req<{ ok: boolean; conflict?: boolean }>('POST', '/entries/upsert', { rows })
  if (!r.ok && r.status !== 409) throw new Error(`[aigenRest] entries upsert HTTP ${r.status}`)
  return { ok: r.ok || r.status === 409, conflict: r.status === 409 }
}
export async function restEntryDelete(key: string): Promise<boolean> {
  const r = await req('DELETE', `/entries/${key}`)
  return r.ok
}

// ── docs（overlay / arch / tagpool / cats / presets，整文档 CAS）──────
export async function restDocGet(key: string): Promise<{ value: any; ver: number } | null> {
  const r = await req<{ ok: boolean; value: any; ver: number }>('GET', `/docs/${key}`)
  if (!r.ok) return null
  return { value: r.data.value ?? null, ver: r.data.ver ?? 0 }
}
export async function restDocPut(key: string, value: unknown, expectedVer?: number): Promise<{ ok: boolean; ver: number; conflict?: boolean }> {
  const r = await req<{ ok: boolean; ver: number }>('PUT', `/docs/${key}`, { value, expected_ver: expectedVer })
  return { ok: r.ok, ver: r.data?.ver ?? 0, conflict: r.status === 409 }
}

// ── 行级表（vault / records / prompts，分页 + 单行增量）──────────────
export type RowTable = 'vault' | 'records' | 'prompts' | 'characters' | 'asset_images' | 'projects' | 'scene_items'
export async function restTableList(table: RowTable, limit = 100, offset = 0, extraQuery = ''): Promise<{ items: any[]; total: number }> {
  const r = await req<{ ok: boolean; items: any[]; total: number }>('GET', `/${table}?limit=${limit}&offset=${offset}${extraQuery}`)
  if (!r.ok) throw new Error(`[aigenRest] ${table} list HTTP ${r.status}`)
  return { items: r.data.items || [], total: r.data.total ?? 0 }
}
export async function restTableUpsert(table: RowTable, obj: any): Promise<{ ok: boolean; ver: number }> {
  const r = await req<{ ok: boolean; ver: number }>('POST', `/${table}`, obj)
  if (!r.ok) throw new Error(`[aigenRest] ${table} upsert HTTP ${r.status}`)
  return { ok: true, ver: r.data?.ver ?? 0 }
}
export async function restTablePatch(table: RowTable, id: string, patch: any): Promise<{ ok: boolean; ver: number; conflict?: boolean }> {
  const r = await req<{ ok: boolean; ver: number }>('PATCH', `/${table}/${encodeURIComponent(id)}`, patch)
  return { ok: r.ok, ver: r.data?.ver ?? 0, conflict: r.status === 409 }
}
export async function restTableDelete(table: RowTable, id: string): Promise<boolean> {
  const r = await req('DELETE', `/${table}/${encodeURIComponent(id)}`)
  return r.ok
}