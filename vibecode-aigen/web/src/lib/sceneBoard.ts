/// 画板合成：把多张图按网格排到一张大图上（纯前端 canvas，不耗额度、不走代理）。
/// 用于「场景道具生成台」的最后一步：勾选若干张 → 自动排列 → 导出一张成图。

const BOARD_W = 4096
const PAD = 40
const GAP = 26
const CELL_RATIO = 0.75 // 每个格子 4:3（横构图更贴合场景/道具）
const BG = '#f6f3ed'
const INK = '#2b2724'
const MUTED = '#7d766e'

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败，可能跨域或已失效'))
    img.src = src
  })
}

/** 等比缩放并居中（contain）：整张图都在，不裁切。 */
function containFit(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight)
  const dw = Math.max(1, Math.round(img.naturalWidth * scale))
  const dh = Math.max(1, Math.round(img.naturalHeight * scale))
  ctx.drawImage(img, Math.round(x + (w - dw) / 2), Math.round(y + (h - dh) / 2), dw, dh)
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const chars = Array.from(text)
  const lines: string[] = []
  let line = ''
  for (const ch of chars) {
    const next = line + ch
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line)
      line = ch
      if (lines.length >= maxLines) break
    } else {
      line = next
    }
  }
  if (lines.length < maxLines && line) lines.push(line)
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1]
    if (ctx.measureText(last).width > maxWidth - 18) lines[maxLines - 1] = last.slice(0, Math.max(0, last.length - 1)) + '…'
  }
  return lines
}

/**
 * 把多张图排成一张画板图。
 * @param urls 图片地址（站内路径 / dataURL；跨域图会失败）
 * @param opts.cols 列数 1–6
 * @param opts.title 顶部标题（可空）
 * @param opts.captions 每张图下方的说明（可空，按 urls 顺序）
 */
export async function composeBoard(urls: string[], opts: { cols?: number; title?: string; captions?: string[] } = {}): Promise<string> {
  if (!urls.length) throw new Error('先勾选至少一张图')
  const cols = Math.max(1, Math.min(6, Math.round(opts.cols || 3)))
  const rows = Math.ceil(urls.length / cols)
  const cellW = Math.floor((BOARD_W - PAD * 2 - GAP * (cols - 1)) / cols)
  const cellH = Math.round(cellW * CELL_RATIO)
  const capH = 44
  const titleH = opts.title?.trim() ? 132 : 0
  const boardH = PAD * 2 + titleH + rows * cellH + (rows - 1) * GAP + rows * capH

  const canvas = document.createElement('canvas')
  canvas.width = BOARD_W
  canvas.height = boardH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器不支持 canvas')
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, BOARD_W, boardH)

  if (titleH) {
    ctx.fillStyle = INK
    ctx.font = '600 62px "Noto Serif SC", "Songti SC", serif'
    ctx.textBaseline = 'top'
    ctx.fillText(wrapText(ctx, opts.title!.trim(), BOARD_W - PAD * 2, 1)[0] || '', PAD, PAD + 6)
    ctx.strokeStyle = '#d8d0c4'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(PAD, PAD + titleH - 30)
    ctx.lineTo(BOARD_W - PAD, PAD + titleH - 30)
    ctx.stroke()
  }

  const images = await Promise.all(urls.map((u) => loadImg(u)))
  images.forEach((img, i) => {
    const r = Math.floor(i / cols)
    const c = i % cols
    const x = PAD + c * (cellW + GAP)
    const y = PAD + titleH + r * (cellH + GAP + capH)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x, y, cellW, cellH)
    containFit(ctx, img, x, y, cellW, cellH)
    ctx.strokeStyle = '#e2dbcf'
    ctx.lineWidth = 2
    ctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2)

    const cap = (opts.captions?.[i] || '').trim()
    if (cap) {
      ctx.fillStyle = MUTED
      ctx.font = '400 26px "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.textBaseline = 'top'
      const lines = wrapText(ctx, cap, cellW, 1)
      if (lines[0]) ctx.fillText(lines[0], x, y + cellH + 10)
    }
  })

  // 4096 宽下 0.92 已能到 3–5MB；再高会逼近存库时 8MB 上传上限（超了会被压回 1400px）
  return canvas.toDataURL('image/jpeg', 0.92)
}