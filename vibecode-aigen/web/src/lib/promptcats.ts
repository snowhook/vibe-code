/** 提示词「生成图片类型」分类树：存储统一改造·阶段二 REST docs（cats）+ 旧 KV 镜像（观察期）；出厂预设整理自公开 AI 绘图风格分类资料 */
import { kvLoad, kvSave, token } from './kv'
import { restDocGet, restDocPut } from './aigenRest'
import type { PromptType } from './prompts'

export const CATS_KEY = 'aigen_prompt_cats_v1'

export interface CatNode { name: string; subs: string[] }
export type CatTree = Record<PromptType, CatNode[]>

export const DEFAULT_CATS: CatTree = {
  static: [
    { name: '写实摄影', subs: ['室内写真', '户外写真', '棚拍人像', '街拍', '时尚大片', '生活照Plog'] },
    { name: '电影与胶片', subs: ['电影感大片', '胶片质感', '复古港风', '法式电影', '韩式电影', 'CCD相机'] },
    { name: '国风古韵', subs: ['古风人像', '汉服古装', '山水意境', '水墨画', '工笔重彩', '敦煌壁画'] },
    { name: '动漫二次元', subs: ['日漫', '赛璐璐上色', '国漫', '复古动漫', '漫画分镜', 'Q版头像'] },
    { name: '插画与艺术', subs: ['油画', '水彩', '彩铅', '扁平插画', '概念原画', '儿童绘本'] },
    { name: '数字与渲染', subs: ['3D渲染', '黏土风', '像素风', '赛博朋克', '科幻机甲', '奇幻魔法'] },
  ],
  dynamic: [
    { name: '人物动作', subs: ['转身', '走路', '舞蹈', '发丝飘动', '微表情'] },
    { name: '运镜', subs: ['推拉摇移', '跟拍', '环绕', '航拍', '手持感'] },
    { name: '光影氛围', subs: ['光影变化', '天气效果', '粒子特效', '慢镜头'] },
    { name: '转场玩法', subs: ['出场转场', '场景替换', '风格变换', '无缝循环'] },
  ],
}

let cache: CatTree | null = null
let catsVer = 0

export async function loadCats(force = false): Promise<CatTree> {
  if (cache && !force) return cache
  try {
    const r = await restDocGet('cats')
    if (r && r.value != null) {
      catsVer = r.ver || 0
      const v = r.value as { static?: CatNode[]; dynamic?: CatNode[] }
      cache = { static: v.static || DEFAULT_CATS.static, dynamic: v.dynamic || DEFAULT_CATS.dynamic }
      return cache
    }
    // REST 文档尚未灌入（导入前窗口）→ 落到 KV 读
  } catch { /* 回退 KV */ }
  const v = await kvLoad<{ static?: CatNode[]; dynamic?: CatNode[] }>(CATS_KEY)
  const seeded = !!(v && (v.static || v.dynamic))
  const base: CatTree = seeded
    ? { static: v.static || DEFAULT_CATS.static, dynamic: v.dynamic || DEFAULT_CATS.dynamic }
    : JSON.parse(JSON.stringify(DEFAULT_CATS))
  cache = base
  if (!seeded) void persist(base) // 出厂树首读落库，与 prompts 种子同口径
  return base
}

async function persist(next: CatTree): Promise<boolean> {
  cache = next
  try {
    let r = await restDocPut('cats', next, catsVer)
    if (!r.ok && r.conflict) r = await restDocPut('cats', next)
    if (r.ok) { catsVer = r.ver ?? catsVer; kvSave(CATS_KEY, next).catch(() => {}); return true }
  } catch { /* 回退 KV */ }
  return kvSave(CATS_KEY, next)
}

export async function addCat(type: PromptType, name: string): Promise<boolean> {
  const t = await loadCats(true)
  const arr = t[type]
  if (!name.trim() || arr.some((c) => c.name === name.trim())) return false
  return persist({ ...t, [type]: [...arr, { name: name.trim(), subs: [] }] })
}

export async function removeCat(type: PromptType, name: string): Promise<boolean> {
  const t = await loadCats(true)
  if (!t[type].some((c) => c.name === name)) return false
  return persist({ ...t, [type]: t[type].filter((c) => c.name !== name) })
}

export async function addSub(type: PromptType, cat: string, sub: string): Promise<boolean> {
  const t = await loadCats(true)
  const node = t[type].find((c) => c.name === cat)
  if (!node || !sub.trim() || node.subs.includes(sub.trim())) return false
  return persist({ ...t, [type]: t[type].map((c) => (c.name === cat ? { ...c, subs: [...c.subs, sub.trim()] } : c)) })
}

export async function removeSub(type: PromptType, cat: string, sub: string): Promise<boolean> {
  const t = await loadCats(true)
  const node = t[type].find((c) => c.name === cat)
  if (!node || !node.subs.includes(sub)) return false
  return persist({ ...t, [type]: t[type].map((c) => (c.name === cat ? { ...c, subs: c.subs.filter((s) => s !== sub) } : c)) })
}

/** 样例图：客户端压到长边 1400 JPEG，走旧系统同源上传口 /api/footprint/upload，返回 /footprint-images/… 绝对路径 */
export async function uploadSample(file: File): Promise<string> {
  const dataUrl = await compressJpeg(file, 1400, 0.86)
  const res = await fetch('/api/footprint/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name || 'prompt-sample.jpg', data: dataUrl.data, token: token() }),
  })
  const j = (await res.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null
  if (!j?.ok || !j.url) throw new Error(j?.error || '上传失败：服务器未确认')
  return j.url.startsWith('/') ? j.url : '/' + j.url
}

function compressJpeg(file: File, maxSide: number, quality: number): Promise<{ data: string; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
      const cw = Math.max(1, Math.round(img.naturalWidth * k))
      const ch = Math.max(1, Math.round(img.naturalHeight * k))
      const c = document.createElement('canvas')
      c.width = cw; c.height = ch
      c.getContext('2d')!.drawImage(img, 0, 0, cw, ch)
      URL.revokeObjectURL(url)
      resolve({ data: c.toDataURL('image/jpeg', quality), w: cw, h: ch })
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读不出来')) }
    img.src = url
  })
}
