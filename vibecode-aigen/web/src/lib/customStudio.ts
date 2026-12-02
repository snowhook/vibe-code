/// 全定制化生成台：结构化要素词库 + 预设扩展 + 记录值持久化
/// 存储统一改造·阶段二：记录走 REST 单行增量（消除 3.4MB 整读整写）+ 旧 KV 整包镜像（观察期）。
import { kvLoad, kvSave } from './kv'
import { restTableList, restTableUpsert, restTableDelete, restDocGet, restDocPut } from './aigenRest'

export const PRESETS_KEY = 'aigen_custom_presets_v1'
export const RECORDS_KEY = 'aigen_custom_records_v1'

export type FieldKind = 'once' | 'multi' | 'text'
export interface FieldDef { key: string; label: string; kind: FieldKind; group: string; placeholder?: string; presets: string[] }

export const FIELDS: FieldDef[] = [
  { key: 'size', label: '尺寸', kind: 'once', group: '镜头与构图', presets: ['3:4 竖构图', '1:1 方形', '4:3 横构图', '9:16 手机壁纸', '16:9 宽银幕'] },
  { key: 'composition', label: '构图', kind: 'once', group: '镜头与构图', presets: ['中心构图', '三分法构图', '对称构图', '对角线构图', '框架构图', '留白构图', '特写', '中景', '半身特写', '全身构图', '俯视', '仰视', '倾斜镜头'] },
  { key: 'lens', label: '镜头', kind: 'once', group: '镜头与构图', presets: ['85mm人像镜头', '50mm标准镜头', '35mm人文焦段', '135mm长焦压缩', '广角镜头', '微距镜头', '鱼眼镜头', '长焦背景虚化', '近景镜头', '远景镜头'] },
  { key: 'camerapos', label: '机位', kind: 'once', group: '镜头与构图', presets: ['正面平视机位', '水平眼平机位', '侧面机位', '斜侧45度机位', '背面机位', '过肩镜头', '低角度仰拍机位', '高角度俯拍机位', '顶视俯拍机位', '贴地低机位', '主观视角POV', '航拍机位'] },
  { key: 'scene', label: '场景', kind: 'once', group: '镜头与构图', presets: ['棚拍纯色背景纸', '办公室', '咖啡馆', '街头', '地铁站', '图书馆', '教室', '天台', '停车场', '海边', '泳池', '森林', '草原', '雪山', '老街巷', '废墟', '演唱会', '雨天窗边', '雪夜灯火', '烟花晚会'] },
  { key: 'aperture', label: '光圈', kind: 'once', group: '镜头与构图', presets: ['f/1.2 梦幻虚化', 'f/1.8 大光圈虚化', 'f/2.8 柔和景深', 'f/4 均衡景深', 'f/8 清晰全景', 'f/11 风光级锐利', '星芒光斑', '奶油般焦外', '全景深细节'] },
  { key: 'gender', label: '性别', kind: 'once', group: '人物特征', presets: ['女性', '男性', '中性'] },
  { key: 'age', label: '年龄段', kind: 'once', group: '人物特征', presets: ['幼年', '少年', '青年', '中年', '老年'] },
  { key: 'race', label: '人种', kind: 'once', group: '人物特征', presets: ['东亚裔', '中国古典长相', '东南亚裔', '欧美白人', '拉丁裔', '中东裔', '非洲裔', '混血'] },
  { key: 'face', label: '脸型', kind: 'once', group: '人物特征', presets: ['鹅蛋脸', '圆脸', '方脸', '心形脸', '长方脸', '高颧骨棱角脸', '月脸', '小脸高颧骨'] },
  { key: 'eye', label: '眼型', kind: 'once', group: '人物特征', presets: ['杏眼', '圆眼鹿眼', '桃花眼', '丹凤眼', '狐狸眼', '瑞凤眼', '柳叶眼', '狗狗眼', '猫眼', '内双细长眼', '单眼皮细长眼', '欧式大双', '内眼角锐利', '眼尾微微上扬'] },
  { key: 'nose', label: '鼻型', kind: 'once', group: '人物特征', presets: ['直鼻', '小翘鼻', '水滴鼻', '希腊直鼻', '鹰钩鼻', '驼峰鼻', '蒜头鼻', '肉肉鼻', '鼻梁高挺', '鼻梁窄细', '鼻头圆润', '鼻翼收窄'] },
  { key: 'lip', label: '唇型', kind: 'once', group: '人物特征', presets: ['樱桃小口', '薄唇', '厚唇', 'M字唇', '花瓣唇', '微笑唇', '唇角上扬', '唇角微垂', '下唇饱满', '唇珠明显', '阔唇', '唇线清晰'] },
  { key: 'beauty', label: '颜值', kind: 'once', group: '人物特征', presets: ['邻家自然美', '精致骨相', '惊艳大美', '清冷系', '甜美可爱', '知性优雅', '个性高级脸'] },
  { key: 'skin', label: '皮肤', kind: 'once', group: '人物特征', presets: ['瓷白通透', '水光肌', '哑光高级质感', '真实皮肤纹理', '小麦色健康肤色', '毛孔细节特写', '胶片柔肤'] },
  { key: 'body', label: '身材', kind: 'once', group: '人物特征', presets: ['纤瘦', '匀称健美', '曲线S型', '娇小小只', '高挑大长腿', '超模身材', '微胖丰满'] },
  { key: 'temperament', label: '气质', kind: 'once', group: '人物特征', presets: ['清冷疏离', '温柔邻家', '自信大女主', '书卷气', '慵懒随性', '灵动活泼', '端庄大气', '酷飒中性', '妩媚动人', '少年感'] },
  { key: 'expression', label: '表情', kind: 'once', group: '人物特征', presets: ['浅浅微笑', '开怀大笑', '冷艳无表情', '眨眼', '挑眉', '害羞低头', '惊讶捂嘴', '轻蔑斜视', '沉思侧目', '委屈咬唇', '愤怒皱眉', '温柔注视', '坏笑', '平静自然'] },
  { key: 'action', label: '动作', kind: 'once', group: '人物特征', presets: ['自然站立', '行走', '坐姿', '蹲姿', '奔跑', '回眸', '侧身回头', '倚靠墙面', '躺卧', '跳跃', '舞蹈', '挥手', '托腮', '撩发', '叉腰', '抱臂', '伸懒腰', '低头沉思', '抬头仰望', '撑伞', '喝咖啡', '看书', '弹琴', '牵手'] },
  { key: 'hair', label: '发型', kind: 'once', group: '造型', presets: ['黑色长直发', '波浪卷', '齐肩短发', '丸子头', '编发盘发', '高马尾', '双马尾', '狼尾短发', '银灰短发', '空气刘海'] },
  { key: 'makeup', label: '妆容', kind: 'once', group: '造型', presets: ['伪素颜', '韩式水光妆', '欧美浓妆', '复古港风妆', '小烟熏', '日常通勤妆', '新娘妆', 'Y2K晒伤妆', ' vamp 暗黑妆'] },
  { key: 'outfit', label: '服装', kind: 'multi', group: '造型', presets: ['白裙', '西装通勤', 'JK制服', 'Lolita', '汉服', '苗疆银饰', '旗袍', '街头卫衣', '运动装', '针织开衫', '工装风', '极简通勤'] },
  { key: 'shoes', label: '鞋', kind: 'once', group: '造型', presets: ['白色运动鞋', '细跟凉鞋', '过膝长靴', '马丁靴', '芭蕾平底鞋', '乐福鞋', '细高跟', '帆布鞋', '毛绒拖鞋', '赤脚'] },
  { key: 'bag', label: '包', kind: 'once', group: '造型', presets: ['托特包', '链条小方包', '双肩包', '草编包', '手拿包', '帆布布袋', '腰包', '不背包'] },
  { key: 'hat', label: '帽', kind: 'once', group: '造型', presets: ['贝雷帽', '棒球帽', '渔夫帽', '宽檐草帽', '针织毛线帽', '报童帽', '发带', '不戴帽'] },
  { key: 'scarf', label: '围巾', kind: 'once', group: '造型', presets: ['羊绒围巾', '真丝小方巾', '针织围脖', '流苏披肩', '运动魔术巾', '无围巾'] },
  { key: 'feature', label: '特征', kind: 'multi', group: '造型', presets: ['雀斑', '酒窝', '泪沟痣', '眉钉', '耳钉', '眼镜', '纹身', '红唇', '卧蚕', '戒指项链'] },
  { key: 'light', label: '光', kind: 'multi', group: '光线与质感', presets: ['自然光', '窗边光', '逆光', '侧光', '伦勃朗光', '分割光', '黄金时刻', '夕阳余晖', '霓虹灯', '氛围光', '烛光', '影棚柔光箱'] },
  { key: 'texture', label: '质感', kind: 'multi', group: '光线与质感', presets: ['胶片颗粒', '数码锐利', '浅景深', '低饱和', '哈苏色彩', '电影级调色', '哑光质感', '高光通透'] },
  // 2026-11-20：电影导演 / 摄影家的「大师风格」，选一条即把该风格的影像语言写进提示词
  {
    key: 'auteur', label: '大师风格', kind: 'once', group: '大师风格',
    presets: [
      '王家卫式，霓虹招牌与慢门拖影，浓郁红绿对比，潮湿夜街，疏离独白感',
      '张艺谋式，高饱和红黄大色块，严格对称构图，仪式感群像',
      '黑泽明式，硬光黑白影调，戏剧性风雨云，长焦压缩的动势',
      '库布里克式，一点透视，绝对对称，冷调工业光，广角压近',
      '韦斯·安德森式，粉彩低饱和，正面平铺构图，平面化色块',
      '大卫·芬奇式，冷绿低饱和，硬光切出深影，克制的中景',
      '丹尼斯·维伦纽瓦式，巨物感留白，雾霭冷灰，极简色块与压迫感',
      '侯孝贤式，长镜头自然光，远景留白，生活质感的静默',
      '是枝裕和式，柔和日光，低对比，日常室内细节',
      '罗杰·迪金斯式，自然逆光与实景光，深景深，剪影与轮廓光',
      '斯托拉罗式，暖橙与冷蓝对撞，浓重阴影，油画般的光比',
      '卢贝兹基式，广角长镜，自然光流动，逆光炫光与呼吸感',
      '戈登·威利斯式，低调布光，脸沉入阴影，只留眼神亮部',
      '森山大道式，高反差粗颗粒，街头抓拍，晃动与失焦',
      '杉本博司式，长时间曝光，极简海平线，灰阶渐变',
      '安妮·莱柏维兹式，戏剧化布景肖像，强叙事道具，广角环境人像',
      '何藩式，光影切分街巷，逆光剪影，市井烟火气',
      '塔可夫斯基式，长镜缓慢推移，水与火与雾，湿漉的废墟，诗意的时间感',
      '蔡明亮式，极长的固定镜头，城市空景与雨，人物沉默的疏离',
      '杜可风式，手持晃动与失焦，浓烈绿红色光，烟雾里的脸，广角畸变',
      '李屏宾式，自然光与暖色胶片，风与树影，克制的长镜',
    ],
  },
  { key: 'color', label: '色调', kind: 'once', group: '氛围', presets: ['莫兰迪高级灰', '好莱坞青橙', '奶油暖调', '暗调冷色 Dark&Moody', '高饱和糖果色', '黑白灰', '复古胶片色', '蓝金电影', '日系低饱和', '港风浓彩', '赛博霓虹', '矩阵冷绿', '法式柔粉', '秋日暖棕'] },
  { key: 'premium', label: '高级感提示', kind: 'multi', group: '氛围', presets: ['editorial', '时尚杂志封面', '高定广告大片', '低调奢华', '文艺片质感', '顶模出镜', '杂志级修图', '大面积留白高级感'] },
  { key: 'positive', label: '正向补充', kind: 'text', group: '提示词', placeholder: '补充描述：动作、场景、情绪、故事感…（可空）', presets: [] },
  { key: 'negative', label: '反向提示', kind: 'text', group: '提示词', placeholder: '要避免的内容，逗号分隔', presets: [] },
]

export const DEFAULT_NEGATIVE = '畸形手指、多余肢体、脸部崩坏、模糊、低分辨率、水印、文字、噪点、过曝、表情僵硬'

/// 性别跟随：选「男性」时这些维度改用男性化预设（不再满屏女性化标签）；
/// 切换性别时生成台会自动清掉不在新预设集里的已选值。
export const MALE_PRESETS: Record<string, string[]> = {
  face: ['方脸棱角', '长方脸', '国字脸', '高颧骨棱角脸', '圆脸', '鹅蛋脸', '下颌线清晰', '颧骨微凸'],
  eye: ['细长单眼皮', '内双细长眼', '深邃眼窝', '剑眉星目', '三角眼', '瑞凤眼', '眼尾微垂', '目光锐利'],
  lip: ['薄唇', '厚唇', '阔唇', '唇线清晰', '唇角微垂', '下唇饱满', '唇珠明显', '嘴角方正'],
  beauty: ['硬朗帅', '清冷系', '少年感', '成熟稳重', '个性高级脸', '邻家自然', '粗犷硬汉'],
  body: ['匀称健美', '精瘦肌肉', '高大魁梧', '宽肩窄腰', '运动员体格', '微壮结实', '高挑修长'],
  temperament: ['清冷疏离', '沉稳内敛', '书卷气', '慵懒随性', '阳光少年', '酷飒中性', '威严霸气', '儒雅绅士'],
  expression: ['浅浅微笑', '开怀大笑', '冷峻无表情', '挑眉', '沉思侧目', '愤怒皱眉', '平静自然', '坏笑', '坚毅凝视'],
  hair: ['黑色短寸', '侧分油头', '狼尾短发', '银灰短发', '微卷中分', '背头', '碎盖刘海', '光头', '长发束起'],
  makeup: ['素颜净面', '男士修容', '胡茬造型', '战损妆', '舞台浓妆', '无妆', '眉形修整'],
  outfit: ['西装通勤', '街头卫衣', '运动装', '工装风', '极简通勤', '汉服', '中山装', '皮夹克', '牛仔外套', '衬衫西裤', '风衣', '战甲'],
  shoes: ['白色运动鞋', '马丁靴', '乐福鞋', '帆布鞋', '皮鞋牛津', '工装靴', '篮球鞋', '赤脚'],
  bag: ['双肩包', '腰包', '帆布布袋', '托特包', '公文包', '胸包', '不背包'],
  feature: ['雀斑', '眉钉', '耳钉', '眼镜', '纹身', '戒指项链', '胡茬', '疤痕'],
}

/** 该维度出厂预设（按性别切换）+（若加载过）云端扩展 */
export function presetsFor(def: FieldDef, extras?: Record<string, string[]>, gender?: string): string[] {
  if (def.kind === 'text') return def.presets
  const base = (gender === '男性' && MALE_PRESETS[def.key]) || def.presets
  return [...base, ...((extras?.[def.key] || []).filter((v) => !base.includes(v)))]
}

let extrasCache: Record<string, string[]> | null = null
let presetsVer = 0
export async function loadPresetExtras(force = false): Promise<Record<string, string[]>> {
  if (extrasCache && !force) return extrasCache
  try {
    const d = await restDocGet('presets')
    if (d) { presetsVer = d.ver; extrasCache = (d.value && typeof d.value === 'object' ? d.value : {}) as Record<string, string[]>; return extrasCache }
  } catch { /* 回退 KV */ }
  const v = await kvLoad<Record<string, string[]>>(PRESETS_KEY)
  extrasCache = v && typeof v === 'object' ? v : {}
  return extrasCache
}
/** 用户新填的值存入预设库（云端共享） */
export async function addPresetValue(key: string, value: string): Promise<boolean> {
  const cur = { ...(await loadPresetExtras(true)) }
  const arr = cur[key] || []
  if (arr.includes(value)) return true
  cur[key] = [...arr, value]
  try {
    let r = await restDocPut('presets', cur, presetsVer)
    if (r.conflict) r = await restDocPut('presets', cur)
    if (r.ok) { presetsVer = r.ver; extrasCache = cur; kvSave(PRESETS_KEY, cur).catch(() => {}); return true }
  } catch { /* 回退 KV */ }
  const ok = await kvSave(PRESETS_KEY, cur)
  if (ok) extrasCache = cur
  return ok
}

export interface CustomRecord {
  id: string
  name: string
  ts: number
  mode: 'free' | 'structured'
  prompt: string
  values?: Record<string, string[]>
  refs?: string[]
  lastImage?: string
}
let recordsCache: CustomRecord[] | null = null
/** 旧 KV 整包镜像（fire-and-forget，观察期保留旧键供回滚/对账） */
function mirrorRecords() {
  if (!recordsCache) return
  const items: Record<string, CustomRecord> = {}
  for (const x of recordsCache) items[x.id] = x
  kvSave(RECORDS_KEY, { items }).catch(() => {})
}
export async function loadRecords(force = false): Promise<CustomRecord[]> {
  if (recordsCache && !force) return recordsCache
  try {
    const { items } = await restTableList('records', 1000, 0)
    recordsCache = (items as CustomRecord[]).sort((a, b) => b.ts - a.ts)
    return recordsCache
  } catch { /* 回退 KV */ }
  const v = await kvLoad<{ items: Record<string, CustomRecord> }>(RECORDS_KEY)
  recordsCache = Object.values(v?.items || {}).sort((a, b) => b.ts - a.ts)
  return recordsCache
}
export async function saveRecord(r: CustomRecord): Promise<boolean> {
  try {
    await restTableUpsert('records', r)
    const all = (recordsCache || []).filter((x) => x.id !== r.id)
    recordsCache = [...all, r].sort((a, b) => b.ts - a.ts)
    mirrorRecords()
    return true
  } catch { /* 回退 KV 整包 */ }
  const all = await loadRecords(true)
  const items: Record<string, CustomRecord> = {}
  for (const x of all) items[x.id] = x
  items[r.id] = r
  const ok = await kvSave(RECORDS_KEY, { items })
  if (ok) recordsCache = Object.values(items).sort((a, b) => b.ts - a.ts)
  return ok
}
export async function deleteRecord(id: string): Promise<boolean> {
  try {
    await restTableDelete('records', id)
    recordsCache = (recordsCache || []).filter((x) => x.id !== id)
    mirrorRecords()
    return true
  } catch { /* 回退 KV 整包 */ }
  const all = (await loadRecords(true)).filter((x) => x.id !== id)
  const items: Record<string, CustomRecord> = {}
  for (const x of all) items[x.id] = x
  const ok = await kvSave(RECORDS_KEY, { items })
  if (ok) recordsCache = all
  return ok
}

/** 结构化要素 → 一段完整提示词（按分组顺序拼；反向单独返回） */
export function assemblePrompt(values: Record<string, string[]>): { prompt: string; negative: string } {
  const parts: string[] = []
  const want = (k: string) => (values[k] || []).filter(Boolean)
  const one = (k: string) => want(k)[0] || ''
  const size = one('size'); if (size) parts.push(`构图比例${size}`)
  const person = [one('race'), one('face'), one('eye'), one('nose'), one('lip'), one('beauty'), one('skin'), one('body')].filter(Boolean)
  const gender = one('gender') || '女性'
  const age = one('age') || '青年'
  const noun = gender === '男性' ? '男性' : gender === '中性' ? '中性人物' : '女性'
  parts.push(person.length ? person.join('，') + `的${age}${noun}` : `${age}${noun}`)
  if (one('temperament')) parts.push('气质' + one('temperament'))
  if (one('expression')) parts.push('表情' + one('expression'))
  if (one('action')) parts.push('动作' + one('action'))
  const styleParts = [one('hair'), one('makeup'), ...want('outfit'), one('shoes'), one('bag'), one('hat'), one('scarf'), ...want('feature')].filter(Boolean)
  if (styleParts.length) parts.push(styleParts.join('，'))
  const camera = [one('scene'), one('composition'), one('camerapos'), one('lens'), one('aperture')].filter(Boolean)
  if (camera.length) parts.push(camera.join('，'))
  const mood = [one('color'), ...want('light'), ...want('texture'), ...want('premium'), one('auteur')].filter(Boolean)
  if (mood.length) parts.push(mood.join('，'))
  const pos = (values.positive || []).join('，').trim()
  if (pos) parts.push(pos)
  const neg = (values.negative || []).join('，').trim() || DEFAULT_NEGATIVE
  const prompt = parts.join('，') + (parts.length ? '，超高细节，专业摄影' : '')
  return { prompt, negative: neg }
}
