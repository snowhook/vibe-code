/// 场景道具库（`scene_items` 表）：场景台里手动「存盘」的长期收藏。
/// 与「生成库」分工——生成库是自动日志（每次出图都记，删卡片不影响它，只有库里二次删除才真删）；
/// 场景道具库是用户认可的成品，按项目分组浏览、复用。
import { restTableDelete, restTableList, restTableUpsert } from './aigenRest'
import { persistToServer } from './genVault'

export type SceneItem = {
  id: string
  ts: number
  image: string
  thumb?: string
  prompt: string
  provider?: string
  model?: string
  /** 项目名（分组用） */
  project?: string
  /** 项目 id（下载直落项目目录用） */
  project_id?: string
  /** 道具/场景名（这组图叫什么） */
  prop?: string
  kind?: string
}

export async function loadSceneLibrary(): Promise<SceneItem[]> {
  const { items } = await restTableList('scene_items', 1000, 0)
  return (items as SceneItem[]).sort((a, b) => b.ts - a.ts)
}

/** 存盘：图先转存 /footprint-images（保留原图字节），再写一行 scene_items。失败返回 null，不抛。 */
export async function addSceneItem(p: {
  image: string
  prompt: string
  provider?: string
  model?: string
  project?: string
  projectId?: string
  prop?: string
}): Promise<SceneItem | null> {
  try {
    const { url, thumb } = await persistToServer(p.image)
    const item: SceneItem = {
      id: `scn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      image: url,
      ...(thumb ? { thumb } : {}),
      prompt: p.prompt,
      provider: p.provider,
      model: p.model,
      project: p.project || '',
      project_id: p.projectId || '',
      prop: p.prop || '',
      kind: 'scene',
    }
    const r = await restTableUpsert('scene_items', item)
    return r?.ok ? item : null
  } catch {
    return null
  }
}

export async function removeSceneItem(id: string): Promise<boolean> {
  try {
    return await restTableDelete('scene_items', id)
  } catch {
    return false
  }
}
