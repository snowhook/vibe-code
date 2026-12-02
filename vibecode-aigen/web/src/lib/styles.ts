// 画风预设：12 个内置（aiGenerator.STYLE_PRESETS）+ 用户自定义（localStorage，可增删改）
// 注意：本文件不 import aiGenerator（避免循环依赖）；内置表由 UI 直接从 aiGenerator 取

export interface CustomStyle {
  id: string
  label: string
  prompt: string
  /** 按摄影风格处理（写实指代逻辑，同 写实/杂志/胶片 三件套） */
  photo?: boolean
}

const LS_KEY = 'aigen_styles_custom_v1'

export function loadCustomStyles(): CustomStyle[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr) ? (arr as CustomStyle[]).filter((s) => s && s.id && s.label) : []
  } catch {
    return []
  }
}

export function saveCustomStyles(list: CustomStyle[]): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list))
  } catch {
    /* 存满忽略 */
  }
}

export function upsertCustomStyle(s: CustomStyle): CustomStyle[] {
  const list = loadCustomStyles()
  const i = list.findIndex((x) => x.id === s.id)
  if (i >= 0) list[i] = s
  else list.push(s)
  saveCustomStyles(list)
  return list
}

export function removeCustomStyle(id: string): CustomStyle[] {
  const list = loadCustomStyles().filter((x) => x.id !== id)
  saveCustomStyles(list)
  return list
}

export function newStyleId(): string {
  return `sty-${Date.now().toString(36)}`
}

/** 生成/展示时解析自定义画风（内置 key 由 aiGenerator 自己处理） */
export function resolveCustom(key: string): CustomStyle | null {
  return loadCustomStyles().find((x) => x.id === key) ?? null
}
