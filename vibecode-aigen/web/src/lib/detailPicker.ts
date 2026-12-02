/// 合成设定板「细节格」的手动选取：每个细节由用户在一张图上框选一个矩形，
/// 存在本机（按角色 id 分桶），合成时直接按框裁切 —— 不再用固定的自动裁切比例。
export type DetailKey = 'eyes' | 'nose' | 'lips' | 'ear' | 'collar' | 'sleeve' | 'waist' | 'shoes'

export type DetailBox = { x: number; y: number; w: number; h: number }

export type DetailPick = { src: string; box: DetailBox }

export type SheetDetails = Partial<Record<DetailKey, DetailPick>>

export const DETAIL_LABEL: Record<DetailKey, string> = {
  eyes: '眼部', nose: '鼻部', lips: '唇部', ear: '侧耳',
  collar: '领口', sleeve: '袖口', waist: '腰身', shoes: '鞋履',
}

export const DETAIL_EN: Record<DetailKey, string> = {
  eyes: 'EYES', nose: 'NOSE', lips: 'LIPS', ear: 'EAR',
  collar: 'COLLAR', sleeve: 'CUFF', waist: 'WAIST', shoes: 'SHOES',
}

export const FACE_KEYS: DetailKey[] = ['eyes', 'nose', 'lips', 'ear']
export const OUTFIT_KEYS: DetailKey[] = ['collar', 'sleeve', 'waist', 'shoes']

const LS = 'aigen_sheet_details_v1'

function readAll(): Record<string, SheetDetails> {
  try {
    return JSON.parse(localStorage.getItem(LS) || '{}') as Record<string, SheetDetails>
  } catch {
    return {}
  }
}

export function loadDetails(charId: string): SheetDetails {
  return readAll()[charId] || {}
}

export function saveDetails(charId: string, details: SheetDetails): void {
  const all = readAll()
  all[charId] = details
  try {
    localStorage.setItem(LS, JSON.stringify(all))
  } catch {
    /* 存储满时静默降级 */
  }
}

export function countPicked(details: SheetDetails): number {
  return Object.keys(details).length
}