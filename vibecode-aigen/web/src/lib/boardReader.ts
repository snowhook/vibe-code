/**
 * 让多模态模型「读画板」：把参考板（多张素材 + 文字标注 + 箭头关系）读成一段真实场景的视频描述。
 *
 * 为什么需要它：视频模型的 image2video 只吃「一张照片」。把拼贴板直接当首帧，模型会把
 * 拼贴当成一张真实画面去重新想象 → 版式、人物、文字全乱。正确做法是把板当**参考**：
 * 先让能看多图的模型把板读成一句话场景描述，再拿这句描述 + 一张干净的首帧去生成。
 */
import { smartFetch } from '@/services/aiGenerator'
import type { ApiConfig } from '@/types/gallery'

const SYSTEM = `你是影视分镜与场景设计师。用户给你一张「参考板」截图，以及一份结构化清单（板上每块素材的位置与说明、素材之间的箭头关系、整体设定）。
请把这张参考板读成**一个真实拍摄场景的单镜头视频描述**。

硬规则：
1. 板上的文字、箭头、标注框、拼贴边界都是**注释**，不是画面内容；成片里不许出现箭头、边框、标注文字、分栏拼贴的感觉。
2. 把多块素材理解为同一场景里的不同元素或不同视角（例如正面/侧面/环境），把它们统一成一个连贯空间里的具体人物与景物。
3. 只输出一段中文描述（120–260 字），不分点、不解释、不加标题。
4. 描述里要包含：场景与时间/光线、主体（年龄气质、发型、服装材质与颜色）、动作与情绪、与前后的互动关系、镜头运动（推/拉/摇/跟随）、整体氛围。
5. 不要出现「素材1」「画板」「拼贴」「参考图」「如图」这类词，也不要提到这是图片。`

const VISION_MODELS: Record<string, string[]> = {
  qwen: ['qwen-vl-max-latest', 'qwen-vl-max', 'qwen-vl-plus'],
  openai: ['gpt-4o', 'gpt-4o-mini'],
  gemini: ['gemini-2.5-flash', 'gemini-2.0-flash'],
  deepseek: ['deepseek-vl2'],
}

const cleanKey = (s?: string) => (s || '').replace(/[\s"'`]/g, '').trim()

/** 读板：返回一段可直接交给视频模型的场景描述 */
export async function readBoardToPrompt(opts: {
  image: string
  brief: string
  config: ApiConfig
  signal?: AbortSignal
}): Promise<{ text: string; model: string }> {
  const { image, brief, config, signal } = opts
  const active = (config.textModel?.active || 'qwen') as string
  const entry = (config.textModel as unknown as Record<string, { baseUrl?: string; apiKey?: string; model?: string }> | undefined)?.[active]
  const metaBase =
    active === 'qwen'
      ? 'https://dashscope.aliyuncs.com/compatible-mode/v1'
      : active === 'gemini'
        ? 'https://generativelanguage.googleapis.com/v1beta/openai'
        : active === 'openai'
          ? 'https://api.openai.com/v1'
          : 'https://api.deepseek.com/v1'
  const baseUrl =
    (entry?.baseUrl || '').trim() ||
    (active === 'qwen' ? (config.providers?.qwen?.baseUrl || '').trim() : '') ||
    metaBase
  const apiKey =
    cleanKey(entry?.apiKey) ||
    (active === 'qwen' ? cleanKey(config.providers?.qwen?.apiKey) : '')
  if (!apiKey) {
    throw new Error(
      active === 'qwen'
        ? '读板要用多模态模型：先去「系统环境设置」填「阿里云百炼 Qwen」或「文本模型 → 千问」的 Key'
        : `读板要用多模态模型：先去「系统环境设置 → 文本模型 → ${active}」填 Key`,
    )
  }
  const base = baseUrl.replace(/\/+$/, '')
  const endpoint = /\/chat\/completions$/i.test(base)
    ? base
    : /\/(v1|openai)$/i.test(base)
      ? `${base}/chat/completions`
      : `${base}/v1/chat/completions`

  const models = Array.from(
    new Set([(entry?.model || '').trim(), ...(VISION_MODELS[active] || VISION_MODELS.qwen)].filter(Boolean)),
  )

  let lastErr = ''
  for (const model of models) {
    try {
      const res = await smartFetch(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: SYSTEM },
              {
                role: 'user',
                content: [
                  { type: 'text', text: `参考板清单：\n${brief}\n\n请按上面的规则，把它读成一个真实场景的单镜头描述。` },
                  { type: 'image_url', image_url: { url: image } },
                ],
              },
            ],
            temperature: 0.7,
            max_tokens: 900,
          }),
          signal,
        },
        config.useProxy,
      )
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`
        if (res.status === 401 || res.status === 403) throw new Error('读板鉴权失败：这个 Key 没有多模态（视觉）模型的权限')
        if (res.status === 400 || res.status === 404 || res.status === 429) continue
        continue
      }
      const json: any = await res.json().catch(() => null)
      const text = String(json?.choices?.[0]?.message?.content || '').replace(/\s*\n+\s*/g, ' ').trim()
      if (!text) {
        lastErr = '模型返回空内容'
        continue
      }
      return { text: text.replace(/^["“]|["”]$/g, ''), model }
    } catch (e) {
      const msg = String((e as Error)?.message || e)
      if (msg.includes('鉴权')) throw e
      lastErr = msg
      if (signal?.aborted) throw new Error('已取消')
    }
  }
  throw new Error(`读板失败：${lastErr || '模型都没有返回可用内容'}（可在「系统环境设置 → 文本模型」换一个支持图片的模型）`)
}
