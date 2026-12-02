/// 云端 API 配置（各厂商 Key）同步：服务端密文落库，换电脑/多设备共用一份。
/// 读也要写口令（X-Footprint-Token），避免裸 GET 拖走密钥。
import { token } from './kv'

const URL = '/api/aigen/app-config'

export interface ServerConfigSnapshot {
  value: Record<string, unknown> | null
  ver: number
}

export async function loadServerConfig(): Promise<ServerConfigSnapshot | null> {
  try {
    const res = await fetch(URL, {
      headers: { 'X-Footprint-Token': token() },
      cache: 'no-store',
    })
    if (!res.ok) return null
    const j = (await res.json()) as { ok?: boolean; value?: Record<string, unknown> | null; ver?: number }
    if (!j || j.ok !== true) return null
    return { value: j.value ?? null, ver: Number(j.ver) || 0 }
  } catch {
    return null
  }
}

export async function saveServerConfig(
  value: unknown,
  expectedVer?: number,
): Promise<{ ok: boolean; ver?: number; conflict?: boolean }> {
  try {
    const res = await fetch(URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Footprint-Token': token() },
      body: JSON.stringify(expectedVer === undefined ? { value } : { value, expected_ver: expectedVer }),
    })
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; ver?: number }
    if (res.status === 409) return { ok: false, conflict: true, ver: Number(j.ver) || undefined }
    return { ok: res.ok && j.ok !== false, ver: Number(j.ver) || undefined }
  } catch {
    return { ok: false }
  }
}