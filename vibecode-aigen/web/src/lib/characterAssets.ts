/**
 * 人物角色资产库数据层（SQLite 底座 aigen.db 的 characters / asset_images 两表）。
 * 角色 = 身份锚点（上传照片 + 描述 + 定妆照封面）；资产图 = 六大模块产出的设定图。
 * 读：REST；写：REST 单行增量（与 vault/records 同口径，无 KV 镜像——新表无旧键）。
 */
import { restTableList, restTableUpsert, restTablePatch, restTableDelete } from './aigenRest'
import { token } from './kv'

/** identity / identity_thumb 有两种存法：历史数据是单条 URL；多张（最多 3 张）时存 JSON 数组。 */
export function parseRefList(v?: string | null): string[] {
  const s = (v || '').trim()
  if (!s) return []
  if (s.startsWith('[')) {
    try {
      const a = JSON.parse(s)
      return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string' && !!x) : []
    } catch { return [s] }
  }
  return [s]
}

/** 写回列值：1 条写裸 URL（兼容老数据/老前端），多条写 JSON 数组。 */
export function joinRefList(list: string[]): string {
  const clean = list.filter(Boolean)
  return clean.length > 1 ? JSON.stringify(clean) : clean[0] || ''
}

/** 身份锚点最多几张 */
export const IDENTITY_MAX = 3

export type AssetCategory = 'lookdev' | 'base' | 'turnaround' | 'headless' | 'macro' | 'expression' | 'pose' | 'wardrobe' | 'props' | 'sheet'

/** 人物参数表（选填）：只用于记录与提示词补充，不影响必填校验 */
export interface CharacterProfile {
  name?: string    // 姓名（与角色名可不同，这里是设定里的全名）
  age?: string
  job?: string
  height?: string
  weight?: string
  bust?: string    // 三围：胸
  waist?: string   // 腰
  hip?: string     // 臀
  cup?: string     // 罩杯
  body?: string    // 体型（匀称/纤细/丰腴/健美…）
}

export interface CharacterAsset {
  id: string
  ts: number
  name: string
  descr?: string
  profile?: CharacterProfile
  identity?: string        // 上传的身份照片（站内路径）
  identity_thumb?: string
  cover?: string           // 基础定妆照（视觉锚点）
  cover_thumb?: string
  /** 锚点来源：lookdev=形象探索里点靶心选定；base=定妆照；upload=上传图 */
  cover_from?: 'lookdev' | 'base' | 'upload' | string
  project_id?: string      // 所属项目（一个项目下多个角色）
  ver?: number
}

export interface AssetProject {
  id: string
  ts: number
  name: string
  descr?: string
  cover?: string
  cover_thumb?: string
  ver?: number
}

export interface AssetImage {
  id: string
  character_id: string
  category: AssetCategory
  label: string
  url: string
  thumb?: string
  prompt?: string
  provider?: string
  model?: string
  ts: number
  ver?: number
}

export const ASSET_CATEGORY_META: Record<AssetCategory, { name: string; desc: string }> = {
  lookdev: { name: '形象探索', desc: '先抽几张定下人物长相：全身/大半身、正面偏侧、自然站姿、纯色背景，重点看脸型五官比例、发型、体型与气质；选中一张「设为锚点」后，再用它出定妆照与其它设定图。' },
  base: { name: '基础定妆照', desc: '基因锚点：光线均匀、五官极清的正脸/微侧半身像，锁死骨相发际线瞳孔肤质' },
  turnaround: { name: '标准三视图', desc: '同一横画布并排 正面/四分之三侧/背面 全身站立，解决转身结构崩坏' },
  headless: { name: '无头服装表', desc: '无头模特 正/侧/背 全身穿搭比例，与面部特写拆分保证服装准确' },
  macro: { name: '面部大特写', desc: '超大尺寸面部特写，保留痣/雀斑/睫毛微纹理，供特写镜头' },
  expression: { name: '表情包矩阵', desc: '六/九宫格同一张脸的喜怒哀樂惊恐冷漠等微表情，防面瘫防扭曲' },
  pose: { name: '姿势变体', desc: '同脸同身材换姿态（站/坐/蹲/行走/舞蹈…），可从文字预置或姿势库选，一次出多张' },
  wardrobe: { name: '换装变体', desc: '同脸同身材换日常/正装/战损/季节服装，避免换衣顺带改脸' },
  props: { name: '道具细节', desc: '标志性物品（眼镜/怀表/武器/纹身/伤疤/鞋履）独立特写，降低穿帮' },
  sheet: { name: '合成设定板', desc: '把七类资产拼成的 1~2 张交付大图（角色设定板/服装分解表版式）' },
}

export async function loadCharacters(projectId?: string): Promise<CharacterAsset[]> {
  const q = projectId ? `&project_id=${encodeURIComponent(projectId)}` : ''
  const r = await restTableList('characters', 1000, 0, q)
  return (r.items || []) as CharacterAsset[]
}

export async function loadProjects(): Promise<AssetProject[]> {
  const r = await restTableList('projects', 1000, 0)
  return (r.items || []) as AssetProject[]
}
export async function saveProject(p: AssetProject): Promise<void> {
  await restTableUpsert('projects', p)
}
export async function patchProject(id: string, patch: Partial<AssetProject>): Promise<void> {
  await restTablePatch('projects', id, patch)
}
/** 删除项目：级联删除其下角色与角色资产图。 */
export async function deleteProject(id: string): Promise<void> {
  const chars = await loadCharacters(id)
  await Promise.all(chars.map((c) => deleteCharacter(c.id)))
  await restTableDelete('projects', id)
}
export async function saveCharacter(c: CharacterAsset): Promise<void> {
  await restTableUpsert('characters', c)
}
export async function patchCharacter(id: string, patch: Partial<CharacterAsset>): Promise<void> {
  await restTablePatch('characters', id, patch)
}
export async function deleteCharacter(id: string): Promise<void> {
  await restTableDelete('characters', id)
  const imgs = await loadAssetImages(id)
  await Promise.all(imgs.map((i) => restTableDelete('asset_images', i.id)))
}

export async function loadAssetImages(characterId: string): Promise<AssetImage[]> {
  const r = await restTableList('asset_images', 1000, 0, `&character_id=${encodeURIComponent(characterId)}`)
  return (r.items || []) as AssetImage[]
}
export async function addAssetImage(img: AssetImage): Promise<void> {
  await restTableUpsert('asset_images', img)
}
export async function deleteAssetImage(id: string): Promise<void> {
  await restTableDelete('asset_images', id)
}

/** 上传身份照片：保留原图字节（服务端按文件头判格式并生成 800px 缩略图）。 */
export async function uploadIdentity(file: File): Promise<{ url: string; thumb?: string }> {
  const data = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('读取照片失败'))
    fr.readAsDataURL(file)
  })
  const res = await fetch('/api/footprint/upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Footprint-Token': token() },
    body: JSON.stringify({ name: `identity-${Date.now().toString(36)}`, data, token: token() }),
  })
  const j = await res.json().catch(() => null)
  if (!res.ok || !j?.ok || !j.url) throw new Error(j?.error || `上传失败 HTTP ${res.status}`)
  return { url: j.url, thumb: j.thumb }
}

/** 「送入生成台」：把资产图写入待接收参考图，自由/结构化生成台挂载时并入 refs。 */
const PENDING_REFS_KEY = 'aigen_pending_studio_refs_v1'
export function sendRefsToStudio(urls: string[]): void {
  try { localStorage.setItem(PENDING_REFS_KEY, JSON.stringify(urls)) } catch { /* ignore */ }
}
export function takePendingStudioRefs(): string[] {
  try {
    const raw = localStorage.getItem(PENDING_REFS_KEY)
    if (!raw) return []
    localStorage.removeItem(PENDING_REFS_KEY)
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []
  } catch { return [] }
}