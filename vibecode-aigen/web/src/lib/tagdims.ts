import type { GalleryKind } from '@/types/gallery'

/**
 * 维度化标签：统一 `维度:值` 记法（性别:男、机位:正面），与旧「我的图库」fields 写法对齐。
 * 平铺旧词通过 VALUE2DIM 反查自动补维度前缀；查不到归入 `自定义:`。
 */
export const CUSTOM_DIM = '自定义'
export const RAW_DIM = '未分类'

export const DIMS: Record<GalleryKind, { dim: string; values: string[] }[]> = {
  portrait: [
    { dim: '分区', values: ['正脸', '侧脸', '背影', '半身', '全身', '氛围感'] },
    { dim: '性别', values: ['男', '女'] },
    { dim: '年龄段', values: ['儿童', '少年', '青年', '中年', '老年'] },
    { dim: '发长', values: ['短发', '中长发', '长发', '超长发'] },
    { dim: '发型', values: ['双马尾', '马尾', '披发', '盘发', '齐刘海', '卷发', '直发', '麻花辫', '丸子头'] },
    { dim: '妆造', values: ['清纯', '冷艳', '甜美', '成熟', '英气', '少年感', '御姐'] },
    { dim: '风格', values: ['日系', '韩系', '欧美', '国风', '证件照', '二次元'] },
    { dim: '表情', values: ['笑容', '无表情', '眨眼', '咬唇', '侧目', '仰头', '低头'] },
    { dim: '国家', values: ['中国', '日本', '法国', '加拿大', '韩国', '美国', '英国', '泰国', '越南', '俄罗斯', '巴西', '印度'] },
    { dim: '省份', values: ['北京', '天津', '河北', '山西', '内蒙古', '辽宁', '吉林', '黑龙江', '上海', '江苏', '浙江', '安徽', '福建', '江西', '山东', '河南', '湖北', '湖南', '广东', '广西', '海南', '重庆', '四川', '贵州', '云南', '西藏', '陕西', '甘肃', '青海', '宁夏', '新疆', '香港', '澳门', '台湾'] },
    { dim: '民族', values: ['汉族', '藏族', '蒙古族', '维吾尔族', '回族', '苗族', '壮族', '朝鲜族', '和族', '泰族', '京族', '马来族', '缅族', '印度族', '波斯族', '阿拉伯族', '犹太族', '俄罗斯族', '乌克兰族', '波兰族', '德意志族', '法兰西族', '不列颠族', '意大利族', '西班牙族', '葡萄牙族', '荷兰族', '瑞典族', '挪威族', '丹麦族', '芬兰族', '希腊族', '土耳其族'] },
    { dim: '地区', values: ['东亚', '东南亚', '南亚', '中亚', '西亚', '北亚', '中东', '西欧', '东欧', '南欧', '北欧', '北美', '拉美', '大洋洲', '北非', '东非', '西非', '南非'] },
    { dim: '姓名', values: [] },
  ],
  costume: [
    { dim: '一级分类', values: ['现实', '二次元'] },
    { dim: '类型', values: ['连衣裙', 'T恤', '衬衫', '卫衣', '外套', '风衣', '西装', '制服', '洛丽塔', '汉服', '旗袍', '古装', '和服', '婚纱', '礼服', '运动装', '工装', '牛仔', '针织', '毛衣', '羽绒服', '大衣', '短裙', '长裤', '短裤', '阔腿裤', '百褶裙'] },
    { dim: '风格', values: ['学院风', '通勤', '街头', '复古', '极简', '甜酷', '性感', '可爱', '国风'] },
    { dim: '季节', values: ['春', '夏', '秋', '冬'] },
    { dim: '主色', values: ['白', '黑', '红', '蓝', '粉', '灰', '绿', '黄', '紫', '橙', '棕', '多色'] },
    { dim: '来源', values: [] },
  ],
  pose: [
    { dim: '机位', values: ['正面', '侧面', '背面', '俯视', '仰视', '斜侧'] },
    { dim: '姿势', values: ['站姿', '坐姿', '蹲姿', '跪姿', '躺姿', '行走', '奔跑', '跳跃', '回眸', '托腮', '抱臂', '插兜', '叉腰', '举手', '伸展', '蜷缩'] },
    { dim: '场景', values: ['室内', '室外', '街景', '自然', '纯色背景'] },
    { dim: '构图', values: ['半身构图', '全身构图', '特写'] },
    { dim: '状态', values: ['动态', '静态', '舞蹈', '武术', '慵懒', '紧张', '舒展'] },
    { dim: '体系', values: [] },
  ],
  expression: [
    { dim: '情绪', values: ['喜', '怒', '哀', '惊', '羞', '冷漠', '哭', '笑', '大笑', '微笑', '冷笑', '瞪眼', '眨眼', '呆滞', '困惑', '不屑', '傲娇', '温柔', '陶醉', '困倦'] },
    { dim: '强度', values: ['轻', '中', '强'] },
    { dim: '眼神', values: ['直视', '回避', '仰望', '俯视', '侧目'] },
    { dim: '口型', values: ['抿嘴', '张嘴', '咬牙', '眨眼'] },
    { dim: '分组', values: [] },
  ],
}

/** 二级分类：点开父维度时嵌套渲染子维度（国家 → 省份） */
export const SUB_OF: Record<GalleryKind, Record<string, string>> = {
  portrait: { 国家: '省份' },
  costume: {}, pose: {}, expression: {},
}

/** 同义维度读取时归并（不迁移数据，展示/检索自动并一类）；要永久合并标签用 标签管理→整分类改名/删除 */
export const DIM_ALIAS: Record<string, string> = { 发型名称: '发型' }

/** 值→维度 反查表（出厂维度 ∪ 常见旧词） */
const VALUE2DIM: Record<GalleryKind, Map<string, string>> = (() => {
  const out = {} as Record<GalleryKind, Map<string, string>>
  for (const k of Object.keys(DIMS) as GalleryKind[]) {
    const m = new Map<string, string>()
    for (const { dim, values } of DIMS[k]) for (const v of values) if (!m.has(v)) m.set(v, dim)
    out[k] = m
  }
  return out
})()

export function normalizeTag(kind: GalleryKind, t: string): string {
  const s = (t || '').trim().replace(/：/g, ':')
  if (!s) return ''
  if (s.includes(':')) {
    const [d, ...rest] = s.split(':')
    const v = rest.join(':').trim()
    if (!v) return ''
    if (!/[\u4e00-\u9fa5]/.test(v) && /^[A-Za-z0-9\s·.\-_/]+$/.test(v)) return '' // 纯英文值（Japan/Female/AI…）不成标
    const d0 = DIM_ALIAS[d.trim()] || d.trim()
    return `${d0}:${v}`
  }
  const dim = VALUE2DIM[kind]?.get(s)
  if (dim) return `${dim}:${s}`
  // 仅中文短词兜底入 自定义；英文碎词/无中文/长描述句一律不成标（用户令：英文标签不显示）
  if (s.length <= 8 && /[\u4e00-\u9fa5]/.test(s) && /^[\u4e00-\u9fa5A-Za-z0-9·]+$/.test(s)) return `${CUSTOM_DIM}:${s}`
  return ''
}

/** 拆 `dim:val`；无分隔符的历史快照归 未分类 */
export function splitTag(t: string): { dim: string; val: string } {
  const i = t.indexOf(':')
  if (i <= 0) return { dim: RAW_DIM, val: t }
  return { dim: t.slice(0, i), val: t.slice(i + 1) }
}

export function groupByDim(tags: string[]): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const t of tags) {
    const { dim, val } = splitTag(t)
    if (!m.has(dim)) m.set(dim, [])
    m.get(dim)!.push(val)
  }
  return m
}

/** 该库全部已知维度（出厂 + 池 + 在用），用于下拉/胶囊列表 */
export function knownDims(kind: GalleryKind, extra: string[] = []): string[] {
  const s = new Set<string>(DIMS[kind].map((x) => x.dim))
  for (const e of extra) s.add(e)
  return [...s]
}
