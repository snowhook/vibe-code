/// 角色设定大图合成：把某角色已存的七类资产图，在客户端 canvas 拼成 1~2 张
/// 专业「角色设定板 / Character Sheet」交付大图（参考身份板/解剖图谱/服装分解表版式）。
/// 纯前端合成，不耗模型额度；同源图片无 CORS 问题。输出 JPEG dataURL 可下载/存库。
import type { AssetImage, AssetCategory } from './characterAssets'
import { DETAIL_EN, DETAIL_LABEL, FACE_KEYS, OUTFIT_KEYS, type DetailKey, type SheetDetails } from './detailPicker'

/** 设计稿尺寸（所有槽位坐标都按这个基准写） */
export const SHEET_W = 3200
export const SHEET_H = 1800
/**
 * 输出倍率：1.5 → 成品 4800×2700（约 1.5 倍像素，图源 2K/4K 时肉眼可见更锐）。
 * 再往上（2 倍 = 6400×3600）JPEG 会到 8–12MB，超过服务端单图 8MB 限制，存生成库会被压缩，故取 1.5。
 */
const RENDER_SCALE = 1.5

type Rect = [number, number, number, number]
export interface Slot { cat: AssetCategory; rect: Rect; label: string; cols?: number }

/// 固定版式：每类图占固定槽位，缺图留空占位（不再用其它类顶替），便于补生成后位置不变。
/// 槽内自动网格摆下该类的【全部】图，且每张完整显示（contain，不裁切）。
const ONE: Slot[] = [
  { cat: 'base', rect: [40, 130, 620, 420], label: '身份锁定 · 面部' },
  { cat: 'macro', rect: [40, 570, 620, 420], label: '面部大特写' },
  { cat: 'turnaround', rect: [680, 130, 1160, 860], label: '标准三视图' },
  { cat: 'expression', rect: [1860, 130, 660, 420], label: '表情矩阵' },
  { cat: 'headless', rect: [1860, 570, 660, 420], label: '服装表' },
  { cat: 'wardrobe', rect: [40, 1010, 1200, 390], label: '换装变体' },
  { cat: 'props', rect: [1260, 1010, 1260, 390], label: '道具细节' },
  // 右侧原本空着的 640×1270 竖列：姿势变体正好一槽放得下（窄槽固定 2 列，避免姿势图被压成细条）
  { cat: 'pose', rect: [2548, 130, 612, 1270], label: '姿势变体', cols: 2 },
]
const TWO_A: Slot[] = [
  { cat: 'base', rect: [40, 130, 700, 610], label: '身份锁定 · 面部' },
  { cat: 'expression', rect: [40, 760, 700, 640], label: '表情矩阵' },
  { cat: 'turnaround', rect: [760, 130, 1760, 1270], label: '标准三视图' },
  { cat: 'pose', rect: [2548, 130, 612, 1270], label: '姿势变体', cols: 2 },
]
const TWO_B: Slot[] = [
  { cat: 'headless', rect: [40, 130, 1200, 790], label: '无头服装表' },
  { cat: 'wardrobe', rect: [1260, 130, 1260, 790], label: '换装变体' },
  { cat: 'props', rect: [40, 940, 2480, 460], label: '道具与局部细节' },
]

/** 某版式下的固定槽位（供 UI 列出缺图类别）。 */
export function sheetSlots(mode: 'one' | 'two'): Slot[] {
  return mode === 'one' ? ONE : [...TWO_A, ...TWO_B]
}
/** 该版式中尚未存图的类别（去重），供「补生成」入口。 */
export function missingCategories(images: AssetImage[], mode: 'one' | 'two'): AssetCategory[] {
  const have = new Set(images.map((i) => i.category))
  const out: AssetCategory[] = []
  for (const s of sheetSlots(mode)) if (!have.has(s.cat) && !out.includes(s.cat)) out.push(s.cat)
  return out
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => reject(new Error('加载图片失败: ' + url))
    im.src = url
  })
}

function containFit(ctx: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, w: number, h: number) {
  // 完整显示整张图（不裁切）：等比缩放到槽内居中，留白补纸色
  const s = Math.min(w / im.width, h / im.height)
  const dw = im.width * s, dh = im.height * s
  ctx.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

function placeholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string) {
  ctx.save()
  ctx.strokeStyle = '#c9c2b4'
  ctx.lineWidth = 2
  ctx.setLineDash([10, 8])
  ctx.strokeRect(x, y, w, h)
  ctx.setLineDash([])
  ctx.fillStyle = '#a89f8f'
  ctx.font = '400 24px "Noto Sans SC", "PingFang SC", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(text, x + w / 2, y + h / 2)
  ctx.textAlign = 'left'
  ctx.restore()
}

function drawSlot(ctx: CanvasRenderingContext2D, slot: Slot, imgs: AssetImage[], cache: Map<string, HTMLImageElement>) {
  const [x, y, w, h] = slot.rect
  ctx.fillStyle = '#6b6459'
  ctx.font = '600 26px "Noto Sans SC", "PingFang SC", sans-serif'
  ctx.fillText(slot.label, x, y + 26)
  const iy = y + 40, ih = h - 40
  const pool = imgs.filter((im) => cache.has(im.url))
  if (!pool.length) {
    placeholder(ctx, x, iy, w, ih, '未生成 · 到生成台补该模块')
    return
  }
  // 该类【全部】图都摆进槽内自动网格，每张 contain 完整显示，不裁切、不丢图
  const n = pool.length
  const cols = slot.cols || (n === 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4)
  const rows = Math.ceil(n / cols)
  const gw = (w - (cols - 1) * 12) / cols
  // 格子按 3:4 竖幅定高、从槽顶往下排：图少时不会把单图撑满整列、悬在中间（上下留白难看）
  const cellH = Math.min((ih - (rows - 1) * 12) / rows, gw / 0.75)
  pool.forEach((im, i) => {
    const cx = x + (i % cols) * (gw + 12)
    const cy = iy + Math.floor(i / cols) * (cellH + 12)
    containFit(ctx, cache.get(im.url)!, cx, cy, gw, cellH)
  })
}

/// 细节条：由用户在资产库里「框选」指定（每个细节 = 一张图上的一个框），合成时按框裁切。
/// 没框选的格子只画虚线占位，不再用固定比例自动猜位置。
const DETAIL_CELL = 236
const DETAIL_GAP = 20
const GROUP_GAP = 64
const GROUP_W = 4 * DETAIL_CELL + 3 * DETAIL_GAP

function drawDetailGroup(
  ctx: CanvasRenderingContext2D,
  title: string,
  keys: DetailKey[],
  x0: number,
  y: number,
  details: SheetDetails | undefined,
  cache: Map<string, HTMLImageElement>,
) {
  ctx.fillStyle = '#6b6459'
  ctx.font = '600 24px "Noto Sans SC", "PingFang SC", sans-serif'
  ctx.fillText(title, x0, y + 24)
  const top = y + 44
  keys.forEach((key, i) => {
    const x = x0 + i * (DETAIL_CELL + DETAIL_GAP)
    const pick = details?.[key]
    const src = pick ? cache.get(pick.src) : undefined
    if (!src || !pick) {
      // 未选：只留一块浅色空位，不写任何文字（图上不要提示语）
      ctx.fillStyle = '#efe9df'
      ctx.fillRect(x, top, DETAIL_CELL, DETAIL_CELL)
      ctx.strokeStyle = '#e2dbcf'
      ctx.lineWidth = 2
      ctx.strokeRect(x + 1, top + 1, DETAIL_CELL - 2, DETAIL_CELL - 2)
    } else {
      const sx = Math.round(pick.box.x * src.width)
      const sy = Math.round(pick.box.y * src.height)
      const sw = Math.max(1, Math.round(pick.box.w * src.width))
      const sh = Math.max(1, Math.round(pick.box.h * src.height))
      // 按方块 cover 显示，细节才够大；边框与其余版式一致
      const scale = Math.max(DETAIL_CELL / sw, DETAIL_CELL / sh)
      const dw = sw * scale, dh = sh * scale
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, top, DETAIL_CELL, DETAIL_CELL)
      ctx.clip()
      ctx.drawImage(src, sx, sy, sw, sh, x + (DETAIL_CELL - dw) / 2, top + (DETAIL_CELL - dh) / 2, dw, dh)
      ctx.restore()
      ctx.strokeStyle = '#e2dbcf'
      ctx.lineWidth = 2
      ctx.strokeRect(x + 1, top + 1, DETAIL_CELL - 2, DETAIL_CELL - 2)
    }
    ctx.fillStyle = '#8a8276'
    ctx.font = '400 18px "Noto Sans SC", "PingFang SC", sans-serif'
    ctx.fillText(`${DETAIL_LABEL[key]} · ${DETAIL_EN[key]}`, x, top + DETAIL_CELL + 24)
  })
}

async function renderSheet(name: string, slots: Slot[], byCat: Partial<Record<AssetCategory, AssetImage[]>>, cache: Map<string, HTMLImageElement>, descr: string, sheetNo?: number, withDetails = false, details?: SheetDetails, profile?: SheetProfile): Promise<string> {
  const notes = (descr || '').trim()
  const band = notes ? 220 : 0
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(SHEET_W * RENDER_SCALE)
  canvas.height = Math.round((SHEET_H + band) * RENDER_SCALE)
  const ctx = canvas.getContext('2d')!
  // 之后所有绘制都用 3200×1800 的设计坐标，由变换矩阵放大到实际像素
  ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0)
  ctx.fillStyle = '#f6f3ed'
  ctx.fillRect(0, 0, SHEET_W, SHEET_H + band)
  // 页眉
  ctx.fillStyle = '#2a2620'
  ctx.font = '700 56px "Noto Sans SC", "PingFang SC", sans-serif'
  ctx.fillText(name || '未命名角色', 40, 78)
  ctx.fillStyle = '#8a8276'
  ctx.font = '400 26px "Noto Sans SC", "PingFang SC", sans-serif'
  ctx.fillText(sheetNo ? `角色设定板${sheetNo} · CHARACTER SHEET ${sheetNo}` : '角色设定板 · CHARACTER SHEET', 40 + ctx.measureText(name || '未命名角色').width + 220, 78)
  ctx.strokeStyle = '#d8d2c6'
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(40, 104); ctx.lineTo(SHEET_W - 40, 104); ctx.stroke()
  for (const slot of slots) drawSlot(ctx, slot, byCat[slot.cat] || [], cache)
  // 细节条：面部（优先大特写→定妆照）+ 服饰（优先无头服装表→换装），全部从已有图上裁切
  if (withDetails) {
    const y = SHEET_H - 360
    drawDetailGroup(ctx, '面部细节 · FACE DETAILS（按框选裁切）', FACE_KEYS, 40, y, details, cache)
    drawDetailGroup(ctx, '服饰细节 · OUTFIT DETAILS（按框选裁切）', OUTFIT_KEYS, 40 + GROUP_W + GROUP_GAP, y, details, cache)
    // 右侧空白放人物参数表（不与细节格重叠）
    if (profile?.length) drawProfile(ctx, profile, 2120, y, 1000)
  }
  if (notes) {
    ctx.strokeStyle = '#d8d2c6'
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(40, SHEET_H + 16); ctx.lineTo(SHEET_W - 40, SHEET_H + 16); ctx.stroke()
    ctx.fillStyle = '#6b6459'
    ctx.font = '600 26px "Noto Sans SC", "PingFang SC", sans-serif'
    ctx.fillText('人物介绍 · CHARACTER NOTES', 40, SHEET_H + 52)
    ctx.fillStyle = '#3a352c'
    ctx.font = '400 28px "Noto Sans SC", "PingFang SC", sans-serif'
    const lines = wrapText(ctx, notes, SHEET_W - 80, 3)
    lines.forEach((ln, i) => ctx.fillText(ln, 40, SHEET_H + 92 + i * 42))
  }
  // 0.92：4800×2700 下约 3–5MB，兼顾清晰与存库体积
  return canvas.toDataURL('image/jpeg', 0.92)
}

/** 按像素宽换行（中文逐字、英文尽量整词），最多 maxLines 行，超出加省略号。 */
/** 人物参数表：一页 key-value（姓名/年龄/职业/身高/体重/三围/罩杯/体型…），只画已填项 */
export type SheetProfile = { label: string; value: string }[]

function drawProfile(ctx: CanvasRenderingContext2D, items: SheetProfile, x0: number, y0: number, w: number) {
  const rows = items.filter((it) => (it.value || '').trim())
  if (!rows.length) return
  ctx.fillStyle = '#8a8276'
  ctx.font = '600 24px "Noto Sans SC", "PingFang SC", sans-serif'
  ctx.textBaseline = 'top'
  ctx.fillText('人物参数 · PROFILE', x0, y0)
  ctx.strokeStyle = '#d8d2c6'
  ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x0, y0 + 34); ctx.lineTo(x0 + w, y0 + 34); ctx.stroke()
  const colW = w / 2
  const rowH = 40
  rows.forEach((it, i) => {
    const cx = x0 + (i % 2) * colW
    const cy = y0 + 48 + Math.floor(i / 2) * rowH
    ctx.fillStyle = '#8a8276'
    ctx.font = '400 20px "Noto Sans SC", "PingFang SC", sans-serif'
    ctx.fillText(it.label, cx, cy)
    ctx.fillStyle = '#2a2620'
    ctx.font = '600 22px "Noto Sans SC", "PingFang SC", sans-serif'
    ctx.fillText(it.value, cx + 96, cy - 1)
  })
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const ch of text.replace(/\s+/g, ' ')) {
    if (ch === ' ' && !cur) continue
    const test = cur + ch
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur)
      cur = ch === ' ' ? '' : ch
      if (lines.length === maxLines) break
    } else cur = test
  }
  if (lines.length < maxLines && cur) lines.push(cur)
  else if (lines.length === maxLines && cur) lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…'
  return lines
}

/** 合成 1~2 张设定大图（含人物介绍文字带），返回 JPEG dataURL 数组。 */
export async function composeCharacterSheets(name: string, images: AssetImage[], mode: 'one' | 'two', descr = '', details?: SheetDetails, profile?: SheetProfile): Promise<string[]> {
  const byCat: Partial<Record<AssetCategory, AssetImage[]>> = {}
  for (const im of images) (byCat[im.category] ||= []).push(im)
  const urls = new Set<string>()
  for (const list of Object.values(byCat)) for (const im of list || []) urls.add(im.url)
  const cache = new Map<string, HTMLImageElement>()
  await Promise.all([...urls].map(async (u) => { try { cache.set(u, await loadImg(u)) } catch { /* 跳过坏图 */ } }))
  if (mode === 'one') return [await renderSheet(name, ONE, byCat, cache, descr, undefined, true, details, profile)]
  return [await renderSheet(name, TWO_A, byCat, cache, descr, 1, true, details, profile), await renderSheet(name, TWO_B, byCat, cache, descr, 2)]
}