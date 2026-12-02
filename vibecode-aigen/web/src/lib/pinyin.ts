/// 汉字 → 拼音首字母（用于下载文件名里的项目缩写，例：星港系列 -> XG）。
/// 不引第三方拼音库：用 Intl.Collator 的 zh 拼音排序做二分查找——
/// 先算出每个首字母组的下界锚点（同音节多声调各取一个再取最小），再拿字符串与锚点比大小。
/// 若运行环境不支持拼音排序（老浏览器），自动退化为空串，调用方要容忍没有缩写。
const LETTERS = 'abcdefghjklmnopqrstwxyz'

/** 每个首字母取 2–4 个同音节不同声调的字，取拼音序最小者当该字母组的下界。 */
const CANDIDATES: Record<string, string> = {
  a: '阿啊', b: '八拔把爸', c: '擦才采菜', d: '搭答打大', e: '额饿', f: '发罚法',
  g: '噶尬', h: '哈蛤', j: '击及几记', k: '喀卡', l: '拉啦辣', m: '妈麻马骂',
  n: '拿哪那', o: '哦噢', p: '趴爬怕', q: '七其起气', r: '然染', s: '撒洒萨',
  t: '他塔踏', w: '挖娃瓦袜', x: '夕西习喜细', y: '压牙哑亚', z: '匝杂咋',
}

let anchors: { letter: string; ch: string }[] | null = null
let supported: boolean | null = null

function getAnchors(): { letter: string; ch: string }[] {
  if (anchors) return anchors
  const collator = new Intl.Collator('zh-Hans-u-co-pinyin', { sensitivity: 'base' })
  const list: { letter: string; ch: string }[] = []
  for (const letter of LETTERS) {
    const pool = CANDIDATES[letter]
    let best = pool[0]
    for (const ch of pool) if (collator.compare(ch, best) < 0) best = ch
    list.push({ letter, ch: best })
  }
  list.sort((x, y) => collator.compare(x.ch, y.ch))
  // 能力探测：拼音序里「阿(a)」必须早于「匝(z)」；不支持拼音排序时会乱序或按码位排
  supported = collator.compare('阿', '匝') < 0 && collator.compare(list[0].ch, list[list.length - 1].ch) < 0
  anchors = list
  return anchors
}

/** 单个汉字的拼音首字母（大写）；非汉字/无法判定返回空串。 */
export function initialOf(ch: string): string {
  if (!ch) return ''
  if (/[a-zA-Z0-9]/.test(ch)) return ch.toUpperCase()
  if (!/[\u4e00-\u9fa5]/.test(ch)) return ''
  const list = getAnchors()
  if (!supported) return ''
  const collator = new Intl.Collator('zh-Hans-u-co-pinyin', { sensitivity: 'base' })
  let lo = 0
  let hi = list.length - 1
  let ans = ''
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (collator.compare(ch, list[mid].ch) >= 0) {
      ans = list[mid].letter
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans.toUpperCase()
}

/** 取前 n 个字的拼音首字母，例：pinyinInitials('星港系列') -> 'XG'。 */
export function pinyinInitials(text: string | undefined | null, count = 2): string {
  const s = (text || '').trim()
  if (!s) return ''
  let out = ''
  for (const ch of Array.from(s)) {
    if (out.length >= count) break
    if (/\s/.test(ch)) continue
    const ini = initialOf(ch)
    if (ini) out += ini
  }
  return out
}