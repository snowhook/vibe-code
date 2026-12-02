/** 提示词库：存储统一改造·阶段二 REST 单行增量（prompts 表）+ 旧 KV 整包镜像（观察期）。首用自动种入内置模板 */
import { kvLoad, kvSave } from './kv'
import { restTableList, restTableUpsert, restTableDelete } from './aigenRest'

export const PROMPTS_KEY = 'aigen_prompts_v1'

/** 每条提示词最多挂几张样例图（编辑弹窗与「加入案例库」共用同一上限） */
export const MAX_PROMPT_SAMPLES = 12

export type PromptType = 'static' | 'dynamic'

export interface PromptEntry {
  id: string
  type: PromptType
  title: string
  text: string
  tags: string[]
  favorite?: boolean
  ts: number
  /** 生成图片类型：一级分类名 */
  cat?: string
  /** 二级分类名（属于 cat） */
  sub?: string
  /** 样例图片 URL（/footprint-images/…，走上传口） */
  samples?: string[]
  /** 逐张样例的生成模型备注：URL → 模型 ID（每张可以不同） */
  sampleModels?: Record<string, string>
  /** 旧字段：整条记录一个模型备注，仅用于兼容显示 */
  model?: string
}

type Store = Record<string, PromptEntry>

let cache: Store | null = null

export const SEED_PROMPTS: PromptEntry[] = [
  { id: 'seed-st-1', type: 'static', title: '写实人像·正脸参考', text: '一张专业棚拍人像照片，{人物描述}，正面特写，柔和三点布光，85mm 镜头，肤色自然，细节丰富，纯色浅灰背景，高质量，masterpiece', tags: ['人像', '写实'], ts: 0 },
  { id: 'seed-st-2', type: 'static', title: '服装设定图·三视图', text: '角色服装设计设定图，{服装描述}，正面/侧面/背面三视图，白色背景，无人物面部特写，清晰面料与结构细节，概念设计风格', tags: ['服装', '设定'], ts: 0 },
  { id: 'seed-st-3', type: 'static', title: '姿势参考·九宫格', text: '9宫格姿势参考表，同一角色同一服装，{姿势主题}，每格一个不同全身姿势，简洁线稿/灰模质感，白色背景，构图均匀', tags: ['姿势', '网格'], ts: 0 },
  { id: 'seed-st-4', type: 'static', title: '表情九宫格', text: '角色表情参考表，3x3 网格，同一正脸，{表情范围：喜/怒/哀/惊/羞/平静…}，每种表情一格，头部特写，白底，一致性高', tags: ['表情'], ts: 0 },
  { id: 'seed-dy-1', type: 'dynamic', title: '服装展示·转身循环', text: '镜头固定，模特身着{服装描述}，缓慢原地转身360度展示服装细节，自然发丝与衣物物理摆动，柔和影棚光， seamless loop', tags: ['服装', '循环'], ts: 0 },
  { id: 'seed-dy-2', type: 'dynamic', title: '表情变化特写', text: '面部特写，同一角色从平静逐渐过渡到微笑再到惊讶，口型闭合集，细腻微表情变化，浅景深，柔和光', tags: ['表情', '特写'], ts: 0 },
  { id: 'seed-dy-3', type: 'dynamic', title: '走路镜头·侧面跟拍', text: '侧面跟拍，{人物+服装}，自然走路循环，镜头与人物同速平移，城市街道背景轻虚化，电影感', tags: ['全身', '运镜'], ts: 0 },
  { id: 'seed-dy-4', type: 'dynamic', title: '氛围空镜·风吹发丝', text: '慢镜头特写，{人物描述}，微风拂过发丝与衣角，逆光轮廓光，尘埃粒子，安静氛围，浅景深', tags: ['氛围'], ts: 0 },
]

export async function loadPrompts(force = false): Promise<Store> {
  // 返回浅拷贝：React Query 靠结构共享判断数据有没有变，直接把同一个对象交回去
  // 会让「保存后失效重取」拿到和旧快照同引用的一份数据，界面因此不刷新。
  if (cache && !force) return { ...cache }
  try {
    const { items } = await restTableList('prompts', 1000, 0)
    if (items.length) {
      const m: Store = {}
      for (const x of items as PromptEntry[]) m[x.id] = { ...x, favorite: x.favorite ? true : undefined }
      cache = m
      return { ...cache }
    }
    cache = seedStore()
    void persistRest()
    return { ...cache }
  } catch { /* 回退 KV */ }
  const v = await kvLoad<{ items?: Store }>(PROMPTS_KEY)
  cache = v?.items && Object.keys(v.items).length ? v.items : seedStore()
  // 种子首读即落库：不然只活在本页内存，刷新/换设备又空（2026-11-16 空库案）
  if (!v?.items || !Object.keys(v.items).length) void persist()
  return { ...cache }
}

function seedStore(): Store {
  const m: Store = {}
  for (const p of SEED_PROMPTS) m[p.id] = { ...p, ts: Date.now() }
  return m
}

/** 旧 KV 整包镜像（fire-and-forget，观察期保留旧键供回滚/对账） */
function mirrorPrompts() {
  kvSave(PROMPTS_KEY, { items: cache }).catch(() => {})
}
async function persist(): Promise<boolean> {
  return kvSave(PROMPTS_KEY, { items: cache })
}
/** 种子/全量 REST 落库（首用） */
async function persistRest(): Promise<boolean> {
  try {
    for (const p of Object.values(cache || {})) await restTableUpsert('prompts', p)
    mirrorPrompts()
    return true
  } catch { return persist() }
}

export async function savePrompt(entry: PromptEntry): Promise<boolean> {
  await loadPrompts()
  const e = { ...entry, ts: Date.now() }
  // 换新对象而不是原地改：原地改会让失效重取拿到"旧快照已含新数据"的结果
  cache = { ...(cache || {}), [entry.id]: e }
  try {
    await restTableUpsert('prompts', e)
    mirrorPrompts()
    return true
  } catch { /* 回退 KV */ }
  return persist()
}

export async function deletePrompt(id: string): Promise<boolean> {
  await loadPrompts()
  const next: Store = { ...(cache || {}) }
  delete next[id]
  cache = next
  try {
    await restTableDelete('prompts', id)
    mirrorPrompts()
    return true
  } catch { /* 回退 KV */ }
  return persist()
}

/** 正文归一：只用来判「是不是同一条」，不做展示 */
/**
 * 判重口径（2026-11-20 起「稍宽松」）：
 *   1. 丢掉尾部「避免：…」/「需要避免：…」一段（结构化台会拼上，自由台不会）
 *   2. NFKC 归一（全角标点/数字/英文 → 半角）
 *   3. 去掉所有标点与空白，只留汉字/字母/数字
 *   4. 转小写
 * 这样「标点不同」「空格不同」「全半角不同」「带不带避免段」都算同一条。
 */
const sameText = (s: string) =>
  s
    .replace(/[，,。.；;]?\s*(?:需要)?避免[:：][\s\S]*$/, '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase()

/**
 * 收一次生成结果进提示词案例库。
 * 同一条提示词（空白归一后相同）→ 并入既有条目的样例图与逐图模型，不新建；
 * 否则新建一条，正文取实际发送的提示词、模型记在这一张样例上。
 */
export async function capturePromptCase(input: {
  text: string
  sampleUrl: string
  model?: string
  type?: PromptType
  title?: string
}): Promise<{ ok: boolean; created: boolean; title?: string; reason?: string }> {
  const text = (input.text || '').trim()
  if (!text) return { ok: false, created: false, reason: '没有提示词' }
  const model = (input.model || '').trim()
  // 强制取最新：另一页刚存过的话，本地缓存可能是旧的，会误判成"新建"
  const store = await loadPrompts(true)
  const key = sameText(text)
  const hit = Object.values(store).find((e) => sameText(e.text) === key)
  if (hit) {
    const samples = hit.samples || []
    if (samples.includes(input.sampleUrl)) return { ok: true, created: false, title: hit.title, reason: 'already' }
    if (samples.length >= MAX_PROMPT_SAMPLES) {
      return { ok: false, created: false, title: hit.title, reason: `这条已有 ${MAX_PROMPT_SAMPLES} 张样例，先删几张再加` }
    }
    const next: PromptEntry = {
      ...hit,
      samples: [...samples, input.sampleUrl],
      sampleModels: model ? { ...(hit.sampleModels || {}), [input.sampleUrl]: model } : hit.sampleModels,
      ts: Date.now(),
    }
    const ok = await savePrompt(next)
    return { ok, created: false, title: hit.title }
  }
  const first = text.split('\n')[0].trim()
  const entry: PromptEntry = {
    id: `p-${Date.now().toString(36)}`,
    type: input.type || 'static',
    title: (input.title || first).slice(0, 24),
    text,
    tags: [],
    samples: [input.sampleUrl],
    sampleModels: model ? { [input.sampleUrl]: model } : undefined,
    ts: Date.now(),
  }
  const ok = await savePrompt(entry)
  return { ok, created: true, title: entry.title }
}
