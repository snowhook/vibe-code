/// 下载文件名统一口径：YYMMDD-HHMM-[项目缩写-]模型简称.扩展名（例：261118-1136-XG-seedream5.5.png）
/// 取代以前写死的 image.png / gen-<id>.jpg / 裸 download（浏览器会把同名文件自动改成 image (3).png 之类）。
import { pinyinInitials } from './pinyin'

/** 把模型 ID 折成简短可读的文件名段。重点照顾 seedream（用户主力）与 kling/qwen，其余走通用清洗。 */
export function modelSlug(model?: string, provider?: string): string {
  const raw = (model || '').trim()
  // 没拿到模型/厂商时写 unknown，绝不写死 "model"（否则文件名里只有 model 两个字，看不出是哪家）
  if (!raw || raw === 'custom') return (provider || 'unknown').toLowerCase()
  const s = raw.toLowerCase()

  // 豆包 seedream / seededit：doubao-seedream-5-5-261028 -> seedream5.5；-lite 保留
  const seed = s.match(/seed(ream|edit)[-_]?(\d+)[-_](\d+)/)
  if (seed) return `seed${seed[1]}${seed[2]}.${seed[3]}${/lite/.test(s) ? 'lite' : ''}`

  // 可灵：kling-4.0 -> kling4.0；kling-v2-1 -> kling2.1；kling-v3-omni -> kling3.0omni；kling-image-o1 -> kling-o1
  if (/kling[-_]?image[-_]?o1/.test(s)) return 'kling-o1'
  const kl = s.match(/kling[-_]?v?(\d+)(?:[-_.](\d+))?/)
  if (kl) return `kling${kl[1]}.${kl[2] ?? '0'}${/omni/.test(s) ? 'omni' : ''}`

  // 千问：qwen-image-3.0-pro -> qwen3.0pro；qwen-image-edit-plus -> qwen-edit
  if (/qwen[-_]image[-_]edit/.test(s)) return 'qwen-edit'
  const qw = s.match(/qwen[-_]image[-_](\d+(?:\.\d+)?)(?:[-_](pro|turbo|plus))?/)
  if (qw) return `qwen${qw[1]}${qw[2] ?? ''}`

  // 通用清洗：去日期后缀(-251128)、去 -preview、去空白与非法字符，保留字母数字 . -，限长
  let g = s
    .replace(/[-_]\d{6}\b/g, '')
    .replace(/[-_]preview\b/g, '')
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9.\-]+/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  if (g.length > 28) g = g.slice(0, 28).replace(/-+$/, '')
  return g || (provider || 'unknown').toLowerCase()
}

/** 从 dataURL / URL 路径推断图片扩展名，推断不出用 fallback。 */
export function extFromSrc(src?: string, fallback = 'png'): string {
  if (!src) return fallback
  const norm = (e: string) => (e.toLowerCase() === 'jpeg' ? 'jpg' : e.toLowerCase())
  const data = src.match(/^data:image\/(png|jpe?g|webp|gif)/i)
  if (data) return norm(data[1])
  const path = src.split('?')[0].split('#')[0]
  const ext = path.match(/\.(png|jpe?g|webp|gif)$/i)
  if (ext) return norm(ext[1])
  return fallback
}

/** 生成下载文件名：[项目缩写-]日期时间(YYMMDD-HHMM)-模型简称.扩展名。ts 缺省用当前时间。 */
export function downloadFileName(opts: { model?: string; provider?: string; ts?: number; src?: string; ext?: string; project?: string } = {}): string {
  const d = new Date(opts.ts ?? Date.now())
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
  const ext = (opts.ext || extFromSrc(opts.src)).replace(/^\./, '').toLowerCase()
  const proj = pinyinInitials(opts.project, 2)
  // 顺序：项目缩写-日期-时间-模型（项目放最前，一眼能按项目排序）
  return [proj, stamp, modelSlug(opts.model, opts.provider)].filter(Boolean).join('-') + '.' + ext
}