/** 门户 KV API 客户端（同源 /api/load|save；开发态由 vite 桥接到 gr.czyuma.com） */

const TOKEN_LS = 'footprint-token'
/** 测试期构建时注入（vite define，见 vite.config.ts）；线上产物=空串则回退 localStorage→弹窗 */
declare const __AIGEN_WRITE_TOKEN__: string
const EMBEDDED_TOKEN = typeof __AIGEN_WRITE_TOKEN__ === 'string' ? __AIGEN_WRITE_TOKEN__ : ''

export function token(): string {
  // 口令已从程序移除：构建期注入优先，其次沿用浏览器已存值；不再向用户询问
  return EMBEDDED_TOKEN || localStorage.getItem(TOKEN_LS) || ''
}

async function post<T = any>(url: string, body: unknown, tries = 3): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.ok) return (await res.json()) as T
    } catch {
      /* 网络掐连 → 退避重试（对 gr 的 TLS 偶发 reset） */
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 500 * (i + 1)))
  }
  return null
}

/** 只读：键不存在/未落盘时 **重试后仍失败必须抛错**（kvLoadEx.netOk=false），调用方 catch=网络故障，别和「键确实为空」混淆 */
export async function kvLoadEx<T = any>(key: string): Promise<{ netOk: boolean; value: T | null }> {
  const j = await post<{ ok?: boolean; value?: T }>('/api/load', { key })
  if (!j) return { netOk: false, value: null }
  if (j.ok === false) return { netOk: true, value: null }
  let value = (j.value ?? null) as T | null
  if (typeof value === 'string') {
    try { value = JSON.parse(value as unknown as string) as T } catch { /* 非 JSON 串按空处理 */ }
  }
  return { netOk: true, value }
}

export async function kvLoad<T = any>(key: string): Promise<T | null> {
  return (await kvLoadEx<T>(key)).value
}

export async function kvSave(key: string, value: unknown): Promise<boolean> {
  const j = await post<{ ok?: boolean }>('/api/save', { key, value, token: token() })
  return Boolean(j?.ok)
}

export async function kvDelete(key: string): Promise<boolean> {
  const j = await post<{ ok?: boolean }>('/api/delete', { key, token: token() })
  return Boolean(j?.ok)
}
