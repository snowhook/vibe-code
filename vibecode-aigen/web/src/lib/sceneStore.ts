/// 场景道具生成台的状态：模块级 store + localStorage。
/// 同批量台的理由——切菜单时组件卸载，但任务还在跑；状态放模块里，卸载后回调写入仍有效，
/// 回来能接着看结果。整页刷新后输入与已完成结果也还在，只有点「清空工作区」才清。
import { useSyncExternalStore } from 'react'
import type { ImageProviderId } from '@/types/gallery'
import { batchId, type BatchResult } from './batchPool'

const LS_KEY = 'aigen_scene_state_v1'

export type SceneSel = { pid: ImageProviderId; model: string }
export type SceneRound = 'draft' | 'refine'
export type SceneResult = BatchResult & {
  ts: number
  round: SceneRound
  /** 精修链：第几轮（草图为 1，每精修一次 +1） */
  level: number
  /** 精修的来源结果 id */
  parentId?: string
  /** 上画板的勾选 */
  picked?: boolean
  saved?: boolean
}

export type SceneSlice = {
  /** 名称：这组场景/道具叫什么（例：赛博街角·霓虹雨夜） */
  name: string
  /** 用于的项目名（例：星港系列 / 客户A 第二季） */
  project: string
  /** 对应人物资产台的项目 id（从项目库选时写入，用于下载目录绑定） */
  projectId: string
  /** 创建时间（毫秒，第一次进入本台时自动记录） */
  createdAt: number
  /** 素材参考图（可多张） */
  refs: string[]
  prompt: string
  selected: SceneSel[]
  size: string
  results: SceneResult[]
  /** 正在精修的目标结果 id */
  refineTarget: string | null
  refinePrompt: string
  refineRefs: string[]
  refineSel: SceneSel | null
  /** 画板 */
  boardCols: number
  boardTitle: string
  /** 从「场景道具库」挑进画板的图（独立于本次生成结果，清空工作区也不清） */
  boardExtra: BoardExtra[]
  /** 已合成的画板图（存 store，方便关掉弹窗后还能再打开；清空工作区也不清） */
  boardUrl: string | null
}

export type BoardExtra = {
  id: string
  image: string
  label: string
  model?: string
  provider?: string
  project?: string
  /** 来自哪：本轮生成结果 / 场景道具库 */
  src?: 'result' | 'lib'
  /** src=result 时对应的结果 id（移出画板要同步取消勾选） */
  resultId?: string
}

export type RunState = { running: boolean; progress: { done: number; total: number } | null; label: string }

const DEFAULT: SceneSlice = {
  name: '',
  project: '',
  projectId: '',
  createdAt: 0,
  refs: [],
  prompt: '',
  selected: [],
  size: '',
  results: [],
  refineTarget: null,
  refinePrompt: '',
  refineRefs: [],
  refineSel: null,
  boardCols: 3,
  boardTitle: '',
  boardExtra: [],
  boardUrl: null,
}

function readSlice(): SceneSlice {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return { ...DEFAULT }
    const obj = JSON.parse(raw) as Partial<SceneSlice>
    return { ...DEFAULT, ...(obj && typeof obj === 'object' ? obj : {}) }
  } catch {
    return { ...DEFAULT }
  }
}

/** 刷新后「生成中」的卡片已无对应任务，标成可重试的失败态，避免一直转圈。 */
function staleToError(results: SceneResult[]): SceneResult[] {
  return (results || []).map((r) =>
    r.status === 'running' || r.status === 'pending'
      ? { ...r, status: 'error' as const, error: '上次生成未完成（页面刷新中断），可重新生成' }
      : r,
  )
}

let state: SceneSlice = { ...readSlice(), results: staleToError(readSlice().results) }
let run: RunState = { running: false, progress: null, label: '' }
const listeners = new Set<() => void>()
const emit = () => { for (const l of Array.from(listeners)) l() }

function persist() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ ...state, boardUrl: null /* 合成图是 3–5MB dataURL，5MB localStorage 装不下：只留内存，刷新后重新合成 */ })) } catch { /* 存储满/禁用时退化为会话内存态 */ }
}

export const sceneStore = {
  get: () => state,
  set(patch: Partial<SceneSlice> | ((prev: SceneSlice) => SceneSlice)) {
    state = typeof patch === 'function' ? patch(state) : { ...state, ...patch }
    persist()
    emit()
  },
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
  },
  getRun: () => run,
  setRun(patch: Partial<RunState>) {
    run = { ...run, ...patch }
    emit()
  },
  reset() {
    state = { ...DEFAULT }
    run = { running: false, progress: null, label: '' }
    try { localStorage.removeItem(LS_KEY) } catch { /* ignore */ }
    emit()
  },
}

export function useScene(): SceneSlice {
  return useSyncExternalStore(sceneStore.subscribe, sceneStore.get, sceneStore.get)
}

export function useSceneRun(): RunState {
  return useSyncExternalStore(sceneStore.subscribe, sceneStore.getRun, sceneStore.getRun)
}

/** 追加一条结果（生成前占位）。 */
export function pushResult(r: Omit<SceneResult, 'id' | 'ts'> & { id?: string }): string {
  const id = r.id || batchId(r.round === 'refine' ? 'rf' : 'draft')
  sceneStore.set((prev) => ({ ...prev, results: [{ ...r, id, ts: Date.now() } as SceneResult, ...prev.results] }))
  return id
}

/** 就地更新一条结果。 */
export function patchResult(id: string, patch: Partial<SceneResult> | ((r: SceneResult) => SceneResult)) {
  sceneStore.set((prev) => ({
    ...prev,
    results: prev.results.map((r) => (r.id === id ? (typeof patch === 'function' ? patch(r) : { ...r, ...patch }) : r)),
  }))
}

export function togglePicked(id: string) {
  const hit = sceneStore.get().results.find((r) => r.id === id)
  if (!hit) return
  const next = !hit.picked
  patchResult(id, (r) => ({ ...r, picked: next }))
  if (next) {
    if (hit.imageUrl) addBoardExtra({ image: hit.imageUrl, label: `${hit.model} · 第${hit.level}轮`, model: hit.model, provider: String(hit.provider), src: 'result', resultId: id })
  } else {
    sceneStore.set((prev) => ({ ...prev, boardExtra: prev.boardExtra.filter((x) => x.resultId !== id) }))
  }
}

/** 清掉画板勾选。 */
export function clearPicked() {
  sceneStore.set((prev) => ({ ...prev, results: prev.results.map((r) => ({ ...r, picked: false })) }))
}
/** 从场景道具库加一张进画板（同一张不重复加）。 */
export function addBoardExtra(it: Omit<BoardExtra, 'id'> & { id?: string }) {
  sceneStore.set((prev) => {
    if (prev.boardExtra.some((x) => x.image === it.image)) return prev
    return { ...prev, boardExtra: [...prev.boardExtra, { ...it, id: it.id || batchId('lib') }] }
  })
}

export function removeBoardExtra(id: string) {
  sceneStore.set((prev) => ({ ...prev, boardExtra: prev.boardExtra.filter((x) => x.id !== id) }))
}

export function setBoardUrl(url: string | null) {
  sceneStore.set({ boardUrl: url })
}
