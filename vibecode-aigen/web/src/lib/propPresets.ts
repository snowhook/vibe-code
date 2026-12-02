/// 道具预置（人物资产台与场景台共用同一份云端数据）。
/// - `prop_presets`：扁平数组 [{name, detail}]，一个「道具」下挂多条「描述变体」；
/// - `prop_presets_hidden`：被用户删掉的内置种子条目 key 列表，避免下次加载时种子又冒出来。
import { restDocGet, restDocPut } from './aigenRest'
import { PROPS_PRESET_EXTRA, PROPS_PRESET_SEED } from './assetPrompts'

export type PropPreset = { name: string; detail: string }
export type PropPresetVers = { v: number; h: number }

/** 内置种子（28 个道具 × 6 条描述 + 额外条目） */
export const propSeed = (): PropPreset[] => [...PROPS_PRESET_SEED, ...PROPS_PRESET_EXTRA]

export const propKey = (p: PropPreset) => `${(p?.name || '').trim()}||${(p?.detail || '').trim()}`

/** 去重保序：同 key 保留最后一条；空名/空描述丢弃 */
export function dedupPresets(list: PropPreset[]): PropPreset[] {
  const map = new Map<string, PropPreset>()
  for (const p of list) {
    const name = (p?.name || '').trim()
    const detail = (p?.detail || '').trim()
    if (!name || !detail) continue
    map.set(`${name}||${detail}`, { name, detail })
  }
  return Array.from(map.values())
}

/** 云端预置 ∪ 内置种子 − 已删种子。返回两个 doc 的版本号供 CAS 保存。 */
export async function loadPropPresets(): Promise<{ items: PropPreset[]; vers: PropPresetVers }> {
  let stored: PropPreset[] = []
  let hidden: string[] = []
  let v = 0
  let h = 0
  try {
    const [r, hr] = await Promise.all([restDocGet('prop_presets'), restDocGet('prop_presets_hidden')])
    if (Array.isArray(r?.value)) stored = r!.value as PropPreset[]
    if (Array.isArray(hr?.value)) hidden = hr!.value as string[]
    v = r?.ver ?? 0
    h = hr?.ver ?? 0
  } catch { /* 离线：只用内置 */ }
  const hiddenSet = new Set(hidden)
  const items = dedupPresets([...stored, ...propSeed()]).filter((p) => !hiddenSet.has(propKey(p)))
  return { items, vers: { v, h } }
}

/** 保存；成功返回新版本号。删掉的内置种子记进 hidden，下次加载不会再出现。 */
export async function savePropPresets(next: PropPreset[], vers: PropPresetVers): Promise<PropPresetVers | null> {
  const clean = dedupPresets(next)
  if (!clean.length) return null
  const kept = new Set(clean.map(propKey))
  const hidden = propSeed().map(propKey).filter((k) => !kept.has(k))
  try {
    const r = await restDocPut('prop_presets', clean, vers.v)
    if (!r.ok) return null
    const hr = await restDocPut('prop_presets_hidden', hidden, vers.h)
    return { v: r.ver, h: hr.ok ? hr.ver : vers.h }
  } catch {
    return null
  }
}
