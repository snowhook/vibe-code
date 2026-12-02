/// 每个项目可预置一个下载目录：挑一次，该项目的图「下载」直接写进这个文件夹；
/// 没预置就退回浏览器默认下载（普通 <a download>）。
///
/// 实现依赖 File System Access API（Chrome/Edge 桌面版支持，需 https 或 localhost）。
/// 目录句柄存 IndexedDB（localStorage 存不了句柄），文件夹名另存 localStorage 供界面显示。
/// 权限在每次写入前查询；失效时自动弹一次授权（调用来自点击，属用户手势，允许 requestPermission）。
import { downloadFileName } from './fileNaming'

const DB_NAME = 'aigen_project_folders'
const STORE = 'handles'
const NAME_LS = 'aigen_project_folder_names_v1'
/** 全局默认下载目录（没绑项目、或项目没配目录时用它） */
export const GLOBAL_KEY = '__global__'

type AnyDirHandle = {
  name: string
  kind: string
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
  getFileHandle: (name: string, o?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (d: Blob) => Promise<void>; close: () => Promise<void> }>
  }>
}

export function folderApiAvailable(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbPut(key: string, val: unknown): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(val, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb()
  const val = await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const r = tx.objectStore(STORE).get(key)
    r.onsuccess = () => resolve((r.result as T) ?? null)
    r.onerror = () => reject(r.error)
  })
  db.close()
  return val
}

async function idbDel(key: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

function readNames(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(NAME_LS) || '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** 该项目的下载目录名（未设置则空串）。 */
export function projectFolderName(projectId?: string): string {
  if (!projectId) return ''
  return readNames()[projectId] || ''
}

/** 全局默认下载目录名（未设置则空串）。 */
export function globalFolderName(): string {
  return readNames()[GLOBAL_KEY] || ''
}

/** 挑一个全局默认下载目录（所有页面、所有项目通用）。 */
export async function pickGlobalFolder(): Promise<string> {
  if (!folderApiAvailable()) throw new Error('当前浏览器不支持「指定下载目录」（需 Chrome / Edge 桌面版）')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handle = (await (window as any).showDirectoryPicker({ id: 'aigen-global', mode: 'readwrite' })) as AnyDirHandle
  await idbPut(GLOBAL_KEY, handle)
  const names = readNames()
  names[GLOBAL_KEY] = handle.name
  localStorage.setItem(NAME_LS, JSON.stringify(names))
  return handle.name
}

/** 解绑全局默认下载目录。 */
export async function clearGlobalFolder(): Promise<void> {
  try { await idbDel(GLOBAL_KEY) } catch { /* 忽略 */ }
  const names = readNames()
  delete names[GLOBAL_KEY]
  localStorage.setItem(NAME_LS, JSON.stringify(names))
}

/** 让用户挑一个目录并绑定到该项目。返回目录名，取消则返回空串。 */
export async function pickProjectFolder(projectId: string): Promise<string> {
  if (!projectId) throw new Error('先选一个项目')
  if (!folderApiAvailable()) throw new Error('当前浏览器不支持「指定下载目录」（需 Chrome / Edge 桌面版）')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handle = (await (window as any).showDirectoryPicker({ id: `aigen-${projectId}`, mode: 'readwrite' })) as AnyDirHandle
  await idbPut(projectId, handle)
  const names = readNames()
  names[projectId] = handle.name
  localStorage.setItem(NAME_LS, JSON.stringify(names))
  return handle.name
}

/** 解绑该项目的下载目录。 */
export async function clearProjectFolder(projectId: string): Promise<void> {
  if (!projectId) return
  try { await idbDel(projectId) } catch { /* 忽略 */ }
  const names = readNames()
  delete names[projectId]
  localStorage.setItem(NAME_LS, JSON.stringify(names))
}

async function ensurePermission(handle: AnyDirHandle): Promise<boolean> {
  if (!handle.queryPermission) return true // 老实现没有权限方法，直接试写
  const q = await handle.queryPermission({ mode: 'readwrite' })
  if (q === 'granted') return true
  if (!handle.requestPermission) return false
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
}

/** 同名文件已存在时自动加 -2 / -3 …（同一分钟连出多张图时名字会撞，不加后缀会被静默覆盖）。 */
async function freeName(handle: AnyDirHandle, filename: string): Promise<string> {
  const dot = filename.lastIndexOf('.')
  const base = dot > 0 ? filename.slice(0, dot) : filename
  const ext = dot > 0 ? filename.slice(dot) : ''
  for (let i = 1; i <= 60; i++) {
    // 第一轮用原名，之后 -2、-3 …
    const candidate = i === 1 ? filename : base + "-" + i + ext
    try {
      // create:false：存在就返回句柄，不存在会抛 NotFoundError
      await handle.getFileHandle(candidate, { create: false })
    } catch {
      return candidate
    }
  }
  return base + "-" + Date.now().toString(36) + ext
}

/** 「另存为」对话框用过的名字（本会话内避免同名建议） */
const pickerUsed = new Set<string>()

/** 返回写进目录时实际用的文件名，便于提示用户。 */
export async function reserveName(projectId: string, filename: string): Promise<string> {
  const handle = await idbGet<AnyDirHandle>(projectId)
  if (!handle) return filename
  return freeName(handle, filename)
}

/** 把一张图写进项目目录；返回是否成功写入（false = 没配目录 / 被拒 / 出错，调用方自行回退）。 */
export async function saveIntoProjectFolder(projectId: string, url: string, filename: string): Promise<string | null> {
  if (!projectId || !projectFolderName(projectId)) return null
  try {
    const handle = await idbGet<AnyDirHandle>(projectId)
    if (!handle) return null
    if (!(await ensurePermission(handle))) return null
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    const finalName = await freeName(handle, filename)
    const fh = await handle.getFileHandle(finalName, { create: true })
    const w = await fh.createWritable()
    await w.write(blob)
    await w.close()
    return finalName
  } catch {
    return null
  }
}

/** 按目录名反查项目 id（老条目只存了项目名时用）。 */
function idByName(name?: string): string {
  if (!name) return ''
  for (const [k, v] of Object.entries(readNames())) {
    if (k !== GLOBAL_KEY && v === name) return k
  }
  return ''
}

// ── 项目清单缓存 + 当前项目 ───────────────────────────────────────────────────
// 下载时如果调用方没带 projectId（生成库/合成台/大图预览这类），就用「当前项目」
// 兜底；项目名从这份缓存里取，用来生成文件名里的拼音缩写。
const META_LS = 'aigen_project_meta_v1'
const CUR_LS = 'aigen_current_project_v1'

/** 记住项目 id→名字（各页面加载项目列表后调用一次），供下载时取项目名。 */
export function downloadFolderStatus(): { supported: boolean; configured: boolean; name: string } {
  const pid = currentProjectId()
  const n = projectFolderName(pid) || globalFolderName()
  return { supported: folderApiAvailable(), configured: Boolean(n), name: n }
}

export function rememberProjects(list: { id: string; name: string }[]): void {
  try {
    const map: Record<string, string> = {}
    for (const p of list) if (p?.id) map[p.id] = p.name || ''
    localStorage.setItem(META_LS, JSON.stringify(map))
  } catch { /* 忽略 */ }
}

function projectNameOf(id?: string): string {
  if (!id) return ''
  try {
    const map = JSON.parse(localStorage.getItem(META_LS) || '{}') as Record<string, string>
    return map[id] || ''
  } catch {
    return ''
  }
}

/** 记录「当前项目」（切项目时调用），下载没带项目信息时用它兜底。 */
export function setCurrentProject(id?: string): void {
  try {
    if (id) localStorage.setItem(CUR_LS, id)
    else localStorage.removeItem(CUR_LS)
  } catch { /* 忽略 */ }
}

export function currentProjectId(): string {
  try { return localStorage.getItem(CUR_LS) || '' } catch { return '' }
}

/** 解析出这次下载该归到哪个项目（id 与名字都尽量给出来）。 */
function resolveProject(opts: { projectId?: string; project?: string }): { pid: string; name: string } {
  const pid = opts.projectId || idByName(opts.project) || currentProjectId()
  const name = opts.project || projectNameOf(pid) || (pid ? (readNames()[pid] || '') : '')
  return { pid, name }
}

function hasAnyFolder(pid: string): boolean {
  return Boolean((pid && projectFolderName(pid)) || globalFolderName())
}

let lastUnsetWarnAt = 0
/** 没绑定目录时的提示：说明为什么弹了「另存为」，以及怎么变成一键直落 */
function warnUnsetOnce(): void {
  const now = Date.now()
  if (now - lastUnsetWarnAt < 60000) return
  lastUnsetWarnAt = now
  void import('./notifications').then((m) => {
    m.toast.message('还没有绑定「下载目录」：这次用「另存为」对话框保存（起始位置=上次的文件夹）。想以后一键直落：设置 →「图片下载目录」绑定一次即可。', { duration: 9000 })
  }).catch(() => { /* 忽略 */ })
}
let lastWarnAt = 0
function warnFallbackOnce(): void {
  const now = Date.now()
  if (now - lastWarnAt < 30000) return
  lastWarnAt = now
  // 动态 import 避免 lib 层强依赖 UI
  void import('./notifications').then((m) => {
    m.toast.error('没能直接写进项目目录（多半是授权过期或被浏览器拦下）。已改为弹出「保存」对话框并定位到该项目文件夹，按回车即可；或在「下载目录」里重新点一次授权。', { duration: 8000 })
  }).catch(() => { /* 忽略 */ })
}

/**
 * 兜底方案二：弹「保存」对话框，默认文件名与起始目录都预置好，
 * 用户按回车就落在项目文件夹里（不再堆进系统「下载」目录）。
 * 返回 'ok' 写入成功 / 'cancel' 用户取消 / 'fail' 不支持或失败
 */
async function saveViaPicker(url: string, filename: string, pid: string): Promise<'ok' | 'cancel' | 'fail'> {
  const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> }
  if (!w.showSaveFilePicker) return 'fail'
  let fh: FileSystemFileHandle
  try {
    let startIn: AnyDirHandle | undefined
    try {
      startIn = (pid && (await idbGet<AnyDirHandle>(pid))) || (await idbGet<AnyDirHandle>(GLOBAL_KEY)) || undefined
    } catch { startIn = undefined }
    const ext = (filename.match(/\.(png|jpe?g|webp|avif|gif)$/i)?.[1] || 'png').toLowerCase()
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
    // 同一分钟连出多张图，建议名会撞；这里在本次会话内再兜一层（对话框里也还会提示是否覆盖）
    let suggested = filename
    if (pickerUsed.has(suggested)) {
      const dot = suggested.lastIndexOf('.')
      const b = dot > 0 ? suggested.slice(0, dot) : suggested
      const x = dot > 0 ? suggested.slice(dot) : ''
      let i = 2
      while (pickerUsed.has(b + "-" + i + x)) i++
      suggested = b + "-" + i + x
    }
    pickerUsed.add(suggested)
    fh = await w.showSaveFilePicker({ suggestedName: suggested, startIn, types: [{ description: '图片', accept: { [mime]: [`.${ext}`] } }] })
  } catch (e) {
    const name = String((e as Error)?.name || '')
    if (/abort/i.test(name)) return 'cancel'
    console.warn('[download] save picker failed', e)
    return 'fail'
  }
  try {
    const res = await fetch(url)
    if (!res.ok) return 'fail'
    const blob = await res.blob()
    const wr = await fh.createWritable()
    await wr.write(blob)
    await wr.close()
    return 'ok'
  } catch (e) {
    console.warn('[download] write failed', e)
    return 'fail'
  }
}

/** 下载一张图：项目目录 → 全局目录 → 「另存为」对话框 → 浏览器默认下载，逐级回退；全程有提示。 */
export async function downloadImage(opts: {
  url: string
  /** 直接指定文件名（调用方已算好，如设定板 character-sheet） */
  name?: string
  projectId?: string
  /** 项目名（写进文件名做拼音缩写，例：星港系列 -> XG） */
  project?: string
  model?: string
  provider?: string
  ts?: number
}): Promise<'folder' | 'browser'> {
  // 没显式给项目时，用「当前项目」兜底：这样生成库/合成台这类页面也能落进项目目录、文件名也能带缩写
  const { pid, name: pname } = resolveProject(opts)
  const name = opts.name || downloadFileName({ src: opts.url, model: opts.model, provider: opts.provider, ts: opts.ts, project: pname })

  // 进度提示：下载中 → 完成/取消/失败（同一条 toast 原地更新，不堆叠）
  let ui: typeof import('./notifications') | null = null
  try { ui = await import('./notifications') } catch { /* 通知不可用不影响下载 */ }
  const tid = ui?.toast.loading(`正在下载：${name}`, { duration: 120000 })

  const done = (kind: 'folder' | 'browser', used?: string) => {
    const shown = used || name
    if (kind === 'folder') ui?.toast.success(`已保存：${shown}`, { id: tid, duration: 4000 })
    else ui?.toast.success(`已交给浏览器下载：${shown}`, { id: tid, duration: 4000 })
    return kind
  }

  const configured = hasAnyFolder(pid)
  const intoPid = await saveIntoProjectFolder(pid, opts.url, name)
  if (intoPid) return done('folder', intoPid)
  const intoGlobal = await saveIntoProjectFolder(GLOBAL_KEY, opts.url, name)
  if (intoGlobal) return done('folder', intoGlobal)

  // 目录写不进去（授权过期/被拦）或压根没配目录 → 弹「保存」对话框并定位到上次的文件夹
  const picked = await saveViaPicker(opts.url, name, pid)
  if (picked === 'ok') return done('folder')
  if (picked === 'cancel') {
    ui?.toast.message('已取消下载', { id: tid, duration: 3000 })
    return 'folder'
  }
  if (configured) warnFallbackOnce()
  else warnUnsetOnce()

  // 最后兜底：浏览器原生下载（浏览器自己管进度，这里只能提示"已发起"）
  const a = document.createElement('a')
  a.href = opts.url
  a.download = name
  a.rel = 'noopener'
  a.dataset.dlFallback = '1'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return done('browser')
}

/**
 * 全站下载统一走「下载目录」：拦下所有 <a download> 的图片下载，
 * 改了 directoryHandle 就写进目录，没配目录则原样交给浏览器。
 * 这样各页面（生成库/合成台/批量台/大图预览…）不用各自改按钮。
 */
export function installDownloadInterceptor(): void {
  if (typeof document === 'undefined' || (window as unknown as { __dlIntercept?: boolean }).__dlIntercept) return
  ;(window as unknown as { __dlIntercept?: boolean }).__dlIntercept = true
  document.addEventListener('click', (ev) => {
    const a = (ev.target as HTMLElement | null)?.closest?.('a[download]') as HTMLAnchorElement | null
    if (!a || a.dataset.dlFallback === '1') return
    const href = a.getAttribute('href') || ''
    // 只接管图片（图片本体、data:image、站内图床）
    if (!/^data:image\//i.test(href) && !/\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(href)) return
    const projectId = a.dataset.dlProjectId || ''
    const project = a.dataset.dlProject || ''
    const resolved = resolveProject({ projectId, project })
    if (!hasAnyFolder(resolved.pid)) return // 一个目录都没配 → 纯原生下载，别插手
    ev.preventDefault()
    void downloadImage({ url: href, name: a.download || undefined, projectId: resolved.pid, project: resolved.name })
  }, true)
}