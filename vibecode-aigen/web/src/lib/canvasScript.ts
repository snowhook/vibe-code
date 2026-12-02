/**
 * 把综合画布编译成一段「单镜头」视频提示词。
 *
 * 用户口径（2026-12-02 确认）：只要**一段短视频**，不要多镜头拼接；关键是让模型
 * 「看到」画板上的**全部图、全部文字、以及箭头表示的关系**。
 *
 * 所以这里不做分镜排序，而是把画布读成一张**场景图**：
 *  - 每个图像节点 = 画面里的一个元素，按它在画布上的位置（左/中/右、上/中/下）描述；
 *  - 文字节点 = 落在某张图框内 / 与它连线的文字，归到那个元素上；其余算「全局设定」；
 *  - 箭头 = 元素之间的关系（有标签就用标签，没标签就说明二者相关）；
 *  - 首帧仍是**整张画布**的合成图，模型看到的就是完整版面，提示词负责把版面「读给它听」。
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

/** 画面里的一块元素（供弹窗预览核对） */
export type ScenePart = {
  id: string
  name: string
  where: string
  desc: string
}

/** 两块元素之间的关系 */
export type SceneRelation = {
  from: string
  to: string
  label: string
}

export type CanvasScene = {
  parts: ScenePart[]
  relations: SceneRelation[]
  globals: string[]
  prompt: string
  stats: { images: number; texts: number; links: number; described: number }
}

const MAX_PROMPT = 1400

const clean = (s?: string) => (s || '').replace(/\s+/g, ' ').trim()

const inside = (t: ScriptNode, img: ScriptNode) => {
  const cx = t.x + (t.w || 0) / 2
  const cy = t.y + (t.h || 0) / 2
  return cx >= img.x && cx <= img.x + (img.w || 0) && cy >= img.y && cy <= img.y + (img.h || 0)
}

/** 相对整块画布的位置说法：左中右 + 上中下 */
function whereOf(node: ScriptNode, bounds: { x0: number; y0: number; x1: number; y1: number }) {
  const W = Math.max(1, bounds.x1 - bounds.x0)
  const H = Math.max(1, bounds.y1 - bounds.y0)
  const cx = node.x + (node.w || 0) / 2
  const cy = node.y + (node.h || 0) / 2
  const rx = (cx - bounds.x0) / W
  const ry = (cy - bounds.y0) / H
  const cols = ['左侧', '中左', '中部', '中右', '右侧']
  const rows = ['上部', '中上', '中部', '中下', '下部']
  const ci = Math.min(4, Math.max(0, Math.round(rx * 4)))
  const ri = Math.min(4, Math.max(0, Math.round(ry * 4)))
  if (ci === 2 && ri === 2) return '画面正中'
  if (ri === 2) return `画面${cols[ci]}`
  if (ci === 2) return `画面${rows[ri]}`
  return `画面${rows[ri]}${cols[ci]}`
}

/** 把画布节点与连线读成一张场景描述 + 一段可编辑的提示词 */
export function compileCanvasScene(nodes: ScriptNode[], links: ScriptLink[]): CanvasScene {
  const all = Array.isArray(nodes) ? nodes : []
  const linkArr = Array.isArray(links) ? links : []
  const images = all.filter((n) => (n.kind || 'image') === 'image')
  const texts = all.filter((n) => n.kind === 'text' && clean(n.text))
  const imgById = new Map(images.map((n) => [n.id, n]))

  const xs = all.map((n) => n.x)
  const ys = all.map((n) => n.y)
  const xe = all.map((n) => n.x + (n.w || 0))
  const ye = all.map((n) => n.y + (n.h || 0))
  const bounds = {
    x0: xs.length ? Math.min(...xs) : 0,
    y0: ys.length ? Math.min(...ys) : 0,
    x1: xe.length ? Math.max(...xe) : 1,
    y1: ye.length ? Math.max(...ye) : 1,
  }

  // 文字归属：① 落在某张图框内 → ② 与某张图有直接连线 → ③ 全局设定
  const descOf = new Map<string, string[]>()
  const globals: string[] = []
  for (const t of [...texts].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const body = clean(t.text)
    if (!body) continue
    let owner: ScriptNode | undefined
    const hosts = images.filter((img) => inside(t, img))
    if (hosts.length === 1) owner = hosts[0]
    if (!owner) {
      const cands = linkArr
        .filter((l) => (l.from === t.id && imgById.has(l.to)) || (l.to === t.id && imgById.has(l.from)))
        .map((l) => imgById.get(l.from === t.id ? l.to : l.from)!)
        .filter(Boolean)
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

  const nameOf = (n: ScriptNode, i: number) => clean(n.label) || `素材 ${i + 1}`

  const parts: ScenePart[] = images.map((img, i) => ({
    id: img.id,
    name: nameOf(img, i),
    where: whereOf(img, bounds),
    desc: (descOf.get(img.id) || []).join('；'),
  }))

  // 箭头 = 关系（图上标签优先）
  const nameById = new Map<string, string>()
  images.forEach((img, i) => nameById.set(img.id, nameOf(img, i)))
  for (const t of texts) {
    const body = clean(t.text)
    if (body) nameById.set(t.id, body.length > 18 ? `${body.slice(0, 18)}…` : body)
  }
  const relations: SceneRelation[] = []
  for (const l of linkArr) {
    const from = nameById.get(l.from)
    const to = nameById.get(l.to)
    if (!from || !to || l.from === l.to) continue
    // 文字→图 的连线已经当作归属处理过，不再重复说一遍
    const fromIsText = all.some((n) => n.id === l.from && n.kind === 'text')
    if (fromIsText) continue
    const label = clean(l.label) || '两者相关联'
    relations.push({ from, to, label })
  }

  const globalText = globals.filter(Boolean).join('；')

  const lines: string[] = []
  const nImg = parts.length
  const nTxt = texts.length
  if (nImg === 0 && nTxt === 0) {
    lines.push('画面保持稳定，镜头缓慢推进，光线自然，轻微呼吸感，无闪烁与形变。')
  } else {
    lines.push(
      `这是一张完整画面，由 ${nImg} 块图像${nTxt ? `、${nTxt} 段文字` : ''}组成；请把整张版面当作一个整体场景来理解与运镜，保持所有元素的位置、比例与大小不变。`,
    )
    if (parts.length) {
      lines.push(
        `画面元素：${parts
          .map((p) => `${p.where}的「${p.name}」${p.desc ? `——${p.desc}` : ''}`)
          .join('；')}。`,
      )
    }
    if (relations.length) {
      lines.push(`元素关系：${relations.map((r) => `「${r.from}」指向「${r.to}」，表示${r.label}`).join('；')}。`)
    }
    if (globalText) lines.push(`整体设定：${globalText}。`)
    lines.push(
      '运镜：整体轻微推进或横向缓移，各元素按上述关系一起参与运动（如视线、朝向、动势相互呼应），不要单独拆走某一块、不要重排版面。',
    )
    lines.push('画面里的文字保持原样、清晰不变形，人物长相与服装保持一致，画面稳定不闪烁。')
  }

  let prompt = lines.join('')
  if (prompt.length > MAX_PROMPT) prompt = `${prompt.slice(0, MAX_PROMPT - 1)}…`

  return {
    parts,
    relations,
    globals,
    prompt,
    stats: {
      images: nImg,
      texts: nTxt,
      links: linkArr.length,
      described: parts.filter((p) => Boolean(p.desc)).length,
    },
  }
}

/** 一句话说明这次是怎么读画布的（弹窗提示行用） */
export function describeScene(s: CanvasScene): string {
  const bits = [`${s.stats.images} 块图`]
  if (s.stats.texts) bits.push(`${s.stats.texts} 段文字（${s.stats.described} 块图带描述）`)
  if (s.relations.length) bits.push(`${s.relations.length} 条关系`)
  if (s.globals.length) bits.push(`${s.globals.length} 段全局设定`)
  return `已读画布：${bits.join(' · ')}`
}

export type { ScriptNode as CanvasScriptNode, ScriptLink as CanvasScriptLink }
