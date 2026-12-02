/**
 * 把综合画布编译成一段视频提示词。
 *
 * 画布的语义约定（与用户在 2026-12-02 确认的一致）：
 *  - 图像节点 = 镜头里的主体；有连线的图按箭头**先后顺序**排成镜头序列（A→B 表示先 A 后 B）。
 *  - 文字节点 = 描述。规则「自动判断」：连到某张图 / 摆在这张图的框里 → 属于这张图的镜头描述；
 *    都没连也没落进任何图 → 当作全局设定（风格、镜头语言、情绪、光线）。
 *  - 连线上的标签（双击可改）会作为「转场说明」插在两句之间。
 *
 * 输出：shots（逐镜头的结构化结果，供 UI 预览）+ prompt（真正发给模型的一段话）。
 */

export type ScriptNode = {
  id: string
  kind?: 'image' | 'text'
  label?: string
  text?: string
  url?: string
  x: number
  y: number
  w: number
  h: number
  z?: number
  rot?: number
}

export type ScriptLink = {
  from: string
  to: string
  label?: string
}

export type ScriptShot = {
  id: string
  order: number
  name: string
  desc: string
  via: string
}

export type CanvasScript = {
  shots: ScriptShot[]
  globals: string[]
  prompt: string
  usedArrows: boolean
  stats: { images: number; texts: number; links: number; shotFromText: number }
}

const MAX_PROMPT = 1400

const readingOrder = (a: ScriptNode, b: ScriptNode) => {
  const ay = a.y + (a.h || 0) / 2
  const by = b.y + (b.h || 0) / 2
  if (Math.abs(ay - by) > 48) return ay - by
  return a.x - b.x
}

const inside = (t: ScriptNode, img: ScriptNode) => {
  const cx = t.x + (t.w || 0) / 2
  const cy = t.y + (t.h || 0) / 2
  return cx >= img.x && cx <= img.x + (img.w || 0) && cy >= img.y && cy <= img.y + (img.h || 0)
}

const clean = (s?: string) => (s || '').replace(/\s+/g, ' ').trim()

/** 把画布节点与连线编译成镜头序列 + 一段可编辑的提示词 */
export function compileCanvasScript(nodes: ScriptNode[], links: ScriptLink[]): CanvasScript {
  const all = Array.isArray(nodes) ? nodes : []
  const images = all.filter((n) => (n.kind || 'image') === 'image')
  const texts = all.filter((n) => n.kind === 'text' && clean(n.text))
  const imgById = new Map(images.map((n) => [n.id, n]))

  // 只在「图 → 图」之间的箭头才决定镜头顺序
  const imgEdges = (Array.isArray(links) ? links : []).filter(
    (l) => imgById.has(l.from) && imgById.has(l.to) && l.from !== l.to,
  )

  const next = new Map<string, ScriptLink[]>()
  const indeg = new Map<string, number>()
  for (const img of images) indeg.set(img.id, 0)
  for (const e of imgEdges) {
    const arr = next.get(e.from) || []
    arr.push(e)
    next.set(e.from, arr)
    indeg.set(e.to, (indeg.get(e.to) || 0) + 1)
  }

  // 镜头顺序：先从没有入边的图开始按箭头走，再补上孤立/环里的图（按阅读顺序）
  const seq: ScriptNode[] = []
  const seen = new Set<string>()
  const push = (n: ScriptNode) => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    seq.push(n)
  }
  const walk = (start: ScriptNode) => {
    if (seen.has(start.id)) return
    push(start)
    for (const e of next.get(start.id) || []) {
      const nb = imgById.get(e.to)
      if (nb && !seen.has(nb.id)) walk(nb)
    }
  }

  const roots = images.filter((n) => (indeg.get(n.id) || 0) === 0).sort(readingOrder)
  for (const r of roots) walk(r)
  for (const n of [...images].sort(readingOrder)) if (!seen.has(n.id)) walk(n)

  // 文字归属：① 落在某张图框内 → ② 与某张图有直接连线 → ③ 全局
  const descOf = new Map<string, string[]>()
  const globals: string[] = []
  const orderIndex = new Map(seq.map((n, i) => [n.id, i]))
  const textsSorted = [...texts].sort(readingOrder)
  for (const t of textsSorted) {
    const body = clean(t.text)
    if (!body) continue
    let owner: ScriptNode | undefined
    const hosts = images.filter((img) => inside(t, img))
    if (hosts.length === 1) owner = hosts[0]
    if (!owner) {
      const cands = (Array.isArray(links) ? links : [])
        .filter((l) => (l.from === t.id && imgById.has(l.to)) || (l.to === t.id && imgById.has(l.from)))
        .map((l) => imgById.get(l.from === t.id ? l.to : l.from)!)
        .filter(Boolean)
        .sort((a, b) => (orderIndex.get(a.id) ?? 99) - (orderIndex.get(b.id) ?? 99))
      owner = cands[0]
    }
    if (!owner) {
      globals.push(body)
      continue
    }
    const arr = descOf.get(owner.id) || []
    arr.push(body)
    descOf.set(owner.id, arr)
  }

  const videos = seq.map((img, i) => {
    const name = clean(img.label) || `素材 ${i + 1}`
    const desc = (descOf.get(img.id) || []).join('；')
    return { id: img.id, order: i + 1, name, desc, via: '' }
  })

  // 箭头标签当转场说明（只取图→图且同属序列的那条）
  const shotIds = new Set(videos.map((v) => v.id))
  for (const e of imgEdges) {
    if (!shotIds.has(e.from) || !shotIds.has(e.to)) continue
    const label = clean(e.label)
    if (!label) continue
    const v = videos.find((x) => x.id === e.to)
    if (v && !v.via) v.via = label
  }

  const globalText = globals.filter(Boolean).join('；')
  const shotLine = videos
    .map((v) => {
      const head = `第 ${v.order} 镜（${v.name}）`
      const trans = v.via ? `〔转场：${v.via}〕` : ''
      return `${trans}${head}${v.desc ? `：${v.desc}` : '：保持画面主体不动，轻微景深变化'}`
    })
    .join('；')

  const parts: string[] = []
  if (globalText) parts.push(`整体设定：${globalText}。`)
  if (videos.length === 0) {
    parts.push('画面主体保持稳定，镜头缓慢推进，光线自然，轻微呼吸感，无闪烁与形变。')
  } else if (videos.length === 1) {
    parts.push(
      `以${videos[0].name}为主体：${videos[0].desc || '镜头缓缓推进，主体轻轻动作'}。镜头缓慢推进，光线自然，画面稳定。`,
    )
  } else {
    parts.push(`按顺序推进 ${videos.length} 个画面：${shotLine}。`)
    parts.push('镜头之间过渡自然、动作连贯，不出现硬切闪烁。')
  }
  parts.push('保持同一人物的脸型、发型、服装与整体色调一致；画面里不要出现任何文字水印、界面按钮或画布边框。')

  let prompt = parts.join('')
  if (prompt.length > MAX_PROMPT) prompt = `${prompt.slice(0, MAX_PROMPT - 1)}…`

  return {
    shots: videos,
    globals,
    prompt,
    usedArrows: imgEdges.length > 0,
    stats: {
      images: images.length,
      texts: texts.length,
      links: (Array.isArray(links) ? links : []).length,
      shotFromText: videos.filter((v) => Boolean(v.desc)).length,
    },
  }
}

/** 一句话说明这次编译是怎么读画布的（给弹窗里的提示行用） */
export function describeScript(s: CanvasScript): string {
  const order = s.usedArrows ? '按箭头顺序' : '按位置顺序（左→右 / 上→下）'
  const g = s.globals.length ? `，${s.globals.length} 段文字当作全局设定` : ''
  return `${s.shots.length} 个镜头（${order}），${s.stats.shotFromText} 个镜头带文字描述${g}`
}

export type { ScriptNode as CanvasScriptNode, ScriptLink as CanvasScriptLink }
