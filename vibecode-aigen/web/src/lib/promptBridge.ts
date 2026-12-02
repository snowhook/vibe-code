/// 提示词中转：结构化生成台「AI 出提示词」的结果存本地，其它页面的提示词输入框
/// 可一键「粘贴已生成提示词」，不必手动复制粘贴（同浏览器、跨标签与刷新都可用）。
const KEY = 'aigen_generated_prompt_v1'

export type GeneratedPrompt = { text: string; ts: number; model?: string }

export function saveGeneratedPrompt(text: string, model?: string): void {
  const t = text.trim()
  if (!t) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ text: t, ts: Date.now(), model } satisfies GeneratedPrompt))
  } catch {
    /* 空间满则忽略 */
  }
}

export function readGeneratedPrompt(): GeneratedPrompt | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<GeneratedPrompt>
    return typeof v?.text === 'string' && v.text.trim() ? { text: v.text, ts: Number(v.ts) || 0, model: v.model } : null
  } catch {
    return null
  }
}