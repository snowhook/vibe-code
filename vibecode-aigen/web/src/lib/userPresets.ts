/// 用户自定义预设（姿势 / 服装）：存云端 doc（与设备无关），可命名、可删。
import { restDocGet, restDocPut } from '@/lib/aigenRest'

export type NamedPreset = { label: string; text: string }
export type UserPresets = { pose: NamedPreset[]; outfit: NamedPreset[] }
export type PresetKind = keyof UserPresets

const DOC = 'user_presets'
const EMPTY: UserPresets = { pose: [], outfit: [] }

export async function loadUserPresets(): Promise<{ data: UserPresets; ver: number }> {
  try {
    const r = await restDocGet(DOC)
    const v = (r?.value || {}) as Partial<UserPresets>
    return {
      data: {
        pose: Array.isArray(v.pose) ? v.pose : [],
        outfit: Array.isArray(v.outfit) ? v.outfit : [],
      },
      ver: r?.ver || 0,
    }
  } catch {
    return { data: { ...EMPTY }, ver: 0 }
  }
}

export async function saveUserPresets(data: UserPresets, ver: number): Promise<number> {
  let r = await restDocPut(DOC, data, ver)
  if (r.conflict) r = await restDocPut(DOC, data)
  return r.ver || ver + 1
}
