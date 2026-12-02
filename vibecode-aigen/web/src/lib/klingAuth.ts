// 可灵官方 API 鉴权：Authorization: Bearer <API Key>
// 文档：https://klingai.com/document-api/api/get-started/authentication
//   · 新平台（所有模型）：控制台创建 API Key，直接 "Bearer <API Key>"，不需要签名
//   · 老口径（3.0 及更早模型）：AccessKey + SecretKey 用 HS256 现场签 JWT（30 分钟有效）
// 这里两种都吃：
//   1) 粘贴 API Key / 已签好的 JWT → 原样放进 Bearer 头
//   2) 填「AccessKey:SecretKey」→ 用 Web Crypto 现场签 JWT（只有这种写法会触发签名）

const JWT_HINT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

export interface KlingCredential {
  ak?: string
  sk?: string
  jwt?: string
  apiKey?: string
}

function base64url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function parseKlingKey(raw: string): KlingCredential {
  const v = (raw || '').trim().replace(/^Bearer\s+/i, '')
  if (!v) return {}
  if (JWT_HINT.test(v)) return { jwt: v }
  const idx = v.indexOf(':')
  if (idx > 0) {
    const ak = v.slice(0, idx).trim()
    const sk = v.slice(idx + 1).trim()
    if (ak && sk) return { ak, sk }
  }
  return { apiKey: v }
}

async function signJwt(ak: string, sk: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const enc = new TextEncoder()
  const head = base64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = base64url(enc.encode(JSON.stringify({ iss: ak, exp: now + 1800, nbf: now - 5 })))
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(sk),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${head}.${body}`)))
  return `${head}.${body}.${base64url(sig)}`
}

/** 生成 Authorization 头的值（含 'Bearer ' 前缀） */
export async function klingAuthHeader(raw: string): Promise<string> {
  const cred = parseKlingKey(raw)
  if (cred.jwt) return `Bearer ${cred.jwt}`
  if (cred.ak && cred.sk) return `Bearer ${await signJwt(cred.ak, cred.sk)}`
  if (cred.apiKey) return `Bearer ${cred.apiKey}`
  throw new Error('[Kling] 请先在设置里填写可灵 API Key')
}
