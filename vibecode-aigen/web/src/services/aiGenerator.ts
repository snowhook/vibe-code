import type { ApiConfig, ExtraReferenceImage, ImageProviderId, RecipeState, TextModelProviderId } from '@/types/gallery'
import { applyWorkflowOverrides, getWorkflowImages, validateReferenceCombinations, workflowIdentity, type ComfyObjectInfo } from '@/lib/comfyWorkflowParameters'
import { poseImagePath, referenceImageUrl } from '@/lib/recipeImages'
import { klingAuthHeader } from '@/lib/klingAuth'
import { resolveCustom } from '@/lib/styles'
import qwen2509ThreeImageWorkflow from '@/workflows/qwen_image_edit_2509_3img.api.json'

export interface ProviderModelOption {
  value: string
  label: string
}

export interface PreparedComfyGeneration {
  workflow: Record<string, unknown>
}

export const PROVIDER_META: Record<
  ImageProviderId,
  {
    id: ImageProviderId
    name: string
    shortName: string
    defaultBaseUrl: string
    docUrl: string
    models: ProviderModelOption[]
  }
> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    docUrl: 'https://ai.google.dev/gemini-api/docs/image-generation',
    models: [
      { value: 'gemini-3.1-flash-image-preview', label: 'gemini-3.1-flash-image-preview' },
      { value: 'gemini-3-pro-image-preview', label: 'gemini-3-pro-image-preview' },
      { value: 'gemini-2.5-flash-image', label: 'gemini-2.5-flash-image' },
      { value: 'gemini-2.5-flash-image-preview', label: 'gemini-2.5-flash-image-preview' },
      { value: 'custom', label: '自定义模型 ID' },
    ],
  },
  gpt: {
    id: 'gpt',
    name: 'OpenAI GPT Image',
    shortName: 'GPT',
    defaultBaseUrl: 'https://api.openai.com/v1',
    docUrl: 'https://platform.openai.com/docs/guides/image-generation',
    models: [
      { value: 'gpt-image-2.5', label: 'gpt-image-2.5' },
      { value: 'gpt-image-2.5-sunburst', label: 'gpt-image-2.5-sunburst' },
      { value: 'gpt-image-2.5-flare', label: 'gpt-image-2.5-flare' },
      { value: 'gpt-image-2', label: 'gpt-image-2' },
      { value: 'gpt-image-1.5', label: 'gpt-image-1.5' },
      { value: 'gpt-image-1', label: 'gpt-image-1' },
      { value: 'custom', label: '自定义模型 ID' },
    ],
  },
  qwen: {
    id: 'qwen',
    name: '阿里云百炼 Qwen',
    shortName: 'Qwen',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com',
    docUrl: 'https://help.aliyun.com/zh/model-studio/qwen-image-edit-api',
    models: [
      { value: 'qwen-image-3.0-pro', label: 'qwen-image-3.0-pro' },
      { value: 'qwen-image-2.1-pro', label: 'qwen-image-2.1-pro' },
      { value: 'qwen-image-2.1-turbo', label: 'qwen-image-2.1-turbo' },
      { value: 'qwen-image-2.0-pro', label: 'qwen-image-2.0-pro' },
      { value: 'qwen-image-edit-plus', label: 'qwen-image-edit-plus' },
      { value: 'custom', label: '自定义模型 ID' },
    ],
  },
  doubao: {
    id: 'doubao',
    name: '字节火山方舟 Doubao',
    shortName: 'Doubao',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com',
    docUrl: 'https://www.volcengine.com/docs/82379/1541523',
    models: [
      { value: 'doubao-seedream-5-5', label: 'doubao-seedream-5-5（最新）' },
      { value: 'doubao-seedream-5-5-261028', label: 'doubao-seedream-5-5-261028' },
      { value: 'doubao-seedream-5-0', label: 'doubao-seedream-5-0' },
      { value: 'doubao-seedream-5-0-lite', label: 'doubao-seedream-5-0-lite' },
      { value: 'doubao-seedream-4-5-251128', label: 'doubao-seedream-4-5-251128' },
      { value: 'doubao-seedream-4-0-250828', label: 'doubao-seedream-4-0-250828' },
      { value: 'doubao-seededit-3-0-i2i-250628', label: 'doubao-seededit-3-0-i2i-250628' },
      { value: 'custom', label: '自定义模型 ID / Endpoint' },
    ],
  },
  kling: {
    id: 'kling',
    name: '可灵 Kling',
    shortName: 'Kling',
    defaultBaseUrl: 'https://api-beijing.klingai.com',
    docUrl: 'https://app.klingai.com/cn/dev/document-api/apiReference/imageGeneration',
    models: [
      { value: 'kling-4.0', label: 'kling-4.0（图片 4.0，推荐，2K/4K/8K）' },
      { value: 'kling-v2-1', label: 'kling-v2-1（支持相似度参数）' },
      { value: 'kling-v3', label: 'kling-v3（图片 3.0，2K）' },
      { value: 'kling-image-o1', label: 'kling-image-o1（3.0 Omni，默认）' },
      { value: 'kling-v3-omni', label: 'kling-v3-omni（3.0 Omni，可 4K）' },
      { value: 'kling-v2', label: 'kling-v2' },
      { value: 'kling-v1-5', label: 'kling-v1-5（支持人脸参考）' },
      { value: 'kling-v1', label: 'kling-v1' },
      { value: 'custom', label: '自定义模型 ID' },
    ],
  },
  comfyui: {
    id: 'comfyui',
    name: '本地 ComfyUI',
    shortName: 'ComfyUI',
    // 本地开发时走 /comfy 同源代理；线上站点直连 ComfyUI Desktop 默认端口 8000
    defaultBaseUrl: defaultComfyBaseUrl(),
    docUrl: 'https://docs.comfy.org/essentials/comfyui_server',
    models: [
      { value: 'qwen_image_edit_2509', label: 'qwen_image_edit_2509（由工作流决定）' },
      { value: 'custom', label: '自定义名称（仅用于记录显示）' },
    ],
  },
  minimax: {
    id: 'minimax',
    name: 'MiniMax 海螺',
    shortName: 'MiniMax',
    defaultBaseUrl: 'https://api.minimaxi.com/v1',
    docUrl: 'https://platform.minimaxi.com/document/image_generation',
    models: [
      { value: 'MiniMax-H3-Image', label: 'MiniMax-H3-Image（新，支持参考图编辑）' },
      { value: 'MiniMax-H3-Image-Highspeed', label: 'H3-Image-Highspeed（快速版）' },
      { value: 'image-01', label: 'image-01（旧版）' },
      { value: 'custom', label: '自定义模型 ID' },
    ],
  },
  custom: {
    id: 'custom',
    name: '自定义模型',
    shortName: '自定义',
    defaultBaseUrl: '',
    docUrl: '',
    models: [{ value: 'custom', label: '由下方已添加模型决定' }],
  },
}

export const STYLE_PRESETS: Record<string, { label: string; prompt: string }> = {
  none: {
    label: '无预设（跟随参考图）',
    prompt: '',
  },
  realistic: {
    label: '写实人像写真',
    prompt: '写实商业摄影级质感，85mm 人像镜头，自然柔和光影，真实肌肤纹理与织物细节，8k 高清画质。',
  },
  fashion: {
    label: '日韩杂志画报',
    prompt: '日韩时尚穿搭杂志画报风格，干净极简摄影棚背景，高级色调，突出人物颜值与服装剪裁。',
  },
  film: {
    label: '复古胶片写真',
    prompt: '35mm 富士胶片摄影质感，轻微胶片颗粒，柔和复古暖调，自然街拍光影与电影呼吸感。',
  },
  semi_real: {
    label: '2.5D 游戏原画立绘',
    prompt: '2.5D 半写实高精度游戏角色原画，唯美厚涂光影，精致五官与华丽布料金属质感。',
  },
  anime: {
    label: '日系二次元插画',
    prompt: '日系精致二次元插画风格，细腻赛璐璐与厚涂光影过渡，动漫角色立绘质感，色彩通透干净。',
  },
  cel_anime: {
    label: '新海诚感动画电影',
    prompt: '动画电影级画面质感，清澈高饱和光影，细腻体积光与发丝高光，干净唯美的动漫色彩。',
  },
  manga: {
    label: '日式黑白漫画网点',
    prompt: '日本黑白漫画原稿风格，利落精准的G笔线稿，细腻漫画网点纸阴影与层次对比。',
  },
  render3d: {
    label: '3D 次世代角色渲染',
    prompt: 'Unreal Engine 5 / Octane Render 次世代 3D 角色渲染，细腻次表面散射肌肤材质，电影级布光。',
  },
  chibi_box: {
    label: '3D 潮玩手办质感',
    prompt: '高品质 PVC 涂装完成品手办质感，柔和摄影棚柔光箱布光，精致材质高光与微距景深。',
  },
  cyberpunk: {
    label: '赛博朋克霓虹',
    prompt: '赛博朋克科幻视觉风格，雨夜霓虹冷暖双色轮廓光，未来感材质反光与电影级氛围。',
  },
  concept_sheet: {
    label: '角色设定集立绘（纯白底）',
    prompt: '标准角色设定集全身立绘，纯白干净无杂物背景，均匀漫反射布光，清晰展示全身服装结构与配饰细节。',
  },
}

// 按实际传入模型的图片顺序动态生成「图1 / 图2 / 图3...」明确指代，支持附加上传图片
// 用自然语言逐项描述（人物 / 服装 / 姿势），实测比堆砌要点更能让多图编辑模型还原服装、避免照搬人体模型线条
const PHOTO_STYLES = new Set(['realistic', 'fashion', 'film'])

export function buildRecipePrompt(recipe: RecipeState, stylePreset = 'realistic', workflowImages: ExtraReferenceImage[] = []): string {
  const custom = resolveCustom(stylePreset)
  const built = STYLE_PRESETS[stylePreset]
  const styleInfo = custom ? { prompt: custom.prompt } : (built ?? STYLE_PRESETS.realistic)
  const isPhoto = PHOTO_STYLES.has(stylePreset) || Boolean(custom?.photo)
  const faceless = !recipe.portrait && !workflowImages.some((image) => image.role === 'character_sheet') && Boolean(recipe.costume && recipe.pose)
  const clauses: string[] = []
  let idx = 1
  let costumeIdx = 0

  workflowImages.filter((image) => image.role === 'character_sheet').forEach(() => {
    clauses.push('• 角色设定参考：提供的设定集展示同一角色的多个视角与细节，不是多个不同人物。保持角色的脸型、五官、发型、发色、肤色及服装配饰一致；只把它作为角色参考，成品布局遵循当前工作流的输出设置。')
    idx++
  })

  if (recipe.portrait) {
    const hairDesc =
      recipe.portrait.发型名称 && recipe.portrait.发型名称 !== '标准基础款'
        ? recipe.portrait.标题
        : recipe.portrait.发长
    const skin = '人物的肤色必须与图一人物一致，所有裸露皮肤（包括服装镂空处露出的皮肤）必须与脸部肤色统一，统一后的肤色与质感按风格要求呈现。'
    const outfit = recipe.costume ? '' : '保留图1人物原有可见服装与配饰，不复制姿势参考图的服装或白模外观。'
    clauses.push(
      recipe.portrait.source === 'upload'
        ? `• 人物：图${idx}中的人物，保持其脸型、五官、发型和发色一致。${skin}${outfit}`
        : `• 人物：图${idx}中的人物，保持其脸型、五官、发型（${hairDesc}）和发色一致。${skin}${outfit}`
    )
    idx++
  }
  if (recipe.costume) {
    costumeIdx = idx
    clauses.push(
      recipe.costume.source === 'upload'
        ? `• 服装：让人物穿上图${idx}中展示的整套服装和配饰，每件单品的颜色、款式、面料与配饰都以图${idx}为准。`
        : `• 服装：让人物穿上图${idx}中展示的整套服装和配饰（参考名称：${recipe.costume.服装名称}），每件单品的颜色、款式、面料与配饰都以图${idx}为准，名称仅作辅助说明。`
    )
    idx++
  }
  if (recipe.pose) {
    const wear = costumeIdx ? `，穿着图${costumeIdx}的服装` : ''
    const body = isPhoto
      ? `最终画面中的人物是真人，皮肤真实自然${wear}`
      : `人物的肤色与质感按风格要求呈现${wear}`
    clauses.push(
      recipe.pose.source === 'upload'
        ? `• 姿势：按照图${idx}中的人物动作和镜头角度摆姿势；仅参考姿势与构图，不复制图${idx}人物的外观与服装，${body}。`
        : `• 姿势：按照图${idx}中人体模型的动作和镜头角度摆姿势（${recipe.pose.姿势名称}，${recipe.pose.角度}）；图${idx}只是动作示意，${body}。`
    )
    idx++
  }
  if (faceless) {
    clauses.push('• 无脸展示：生成一位穿着参考服装的成年展示人物，脸部保持无五官的自然肤色表面，不添加眼睛、鼻子、嘴巴或具体人物身份；全身裸露皮肤的颜色统一，不照搬服装图或姿势图的灰白人台材质。')
  }
  if (recipe.expression?.promptZh) {
    const label = recipe.expression.name ? `（${recipe.expression.name}）` : ''
    clauses.push(`• 表情${label}：${recipe.expression.promptZh}`)
  }
  for (const reference of workflowImages.filter((image) => image.role !== 'character_sheet')) {
    clauses.push(`• 工作流参考：参考图${idx}（${reference.name || '补充参考'}）中的相关元素，具体用途以工作流要求为准。`)
    idx++
  }
  for (const extra of recipe.extraImages || []) {
    clauses.push(
      `• 附加参考：融合图${idx}（${extra.name || '补充元素'}）中的元素、配饰、背景或光影细节。`
    )
    idx++
  }

  if (clauses.length === 0) {
    return '请先选择人像/服装/姿势或上传附加参考图。'
  }

  const lines = [
    `请根据${workflowImages.some((image) => image.role === 'character_sheet') ? '提供的角色设定参考' : `提供的 ${idx - 1} 张参考图`}，生成一张完整的${faceless ? '人物穿搭展示图' : isPhoto ? '真实人物照片' : '人物图像'}：`,
    ...clauses,
  ]
  if (styleInfo.prompt) {
    lines.push(`• 风格：${styleInfo.prompt} ${faceless ? '人物比例协调，手部自然，脸部无五官，光影统一。' : '人物比例协调，手部与五官自然，光影统一。'}`)
  }
  lines.push('画面中没有任何文字、标志或水印。')
  return lines.join('\n')
}

const PROMPT_WRITER_SYSTEM = [
  '你是资深人像摄影指导兼 AI 绘图提示词作者。',
  '用户会给你已经选定的拍摄要素（镜头、人物、造型、光线、场景等）。',
  '你的任务是据此写出一段可以直接投喂图像模型的中文提示词。',
  '要求：',
  '1. 写成一个连贯的自然段落，不要分点、不要小标题、不要解释你在做什么；',
  '2. 把要素展开成具体可见的细节：景别与机位、人物姿态与视线、服装材质与褶皱、光线方向与色温、环境里能看见的具体物件；',
  '3. 允许补一个合理的故事性场景（人物在做什么、刚发生了什么、和谁在一起），但不得改动用户已定的要素，也不得新增与要素冲突的职业、年龄或风格；',
  '4. 结尾固定一句“画面中没有任何文字、标志或水印”；',
  '5. 全长控制在 220–360 个汉字，只输出这段提示词本身。',
].join('\n')

/** 「AI 出提示词」可选的文本模型厂商：地址与默认模型（界面用它填占位/建议）。都走 OpenAI 兼容 /chat/completions。 */
export const TEXT_MODEL_META: Record<TextModelProviderId, { name: string; baseUrl: string; models: string[] }> = {
  qwen: {
    name: '千问 Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen3.7-plus', 'qwen3.8-max', 'qwen3.8-flash', 'qwen-plus', 'qwen-max'],
  },
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  google: {
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    // 2026-11: 2.5-flash / 2.5-pro / 2.0-flash 已对新增用户下线，官方提示改用 3.8-flash / 3.1-pro-preview
    models: ['gemini-3.8-flash', 'gemini-3.1-pro-preview', 'gemini-4-neon'],
  },
  minimax: {
    name: 'MiniMax 海螺',
    baseUrl: 'https://api.minimaxi.com/v1',
    // OpenAI 兼容 /chat/completions；M2.7 及更早已下线（404 model no longer available）
    models: ['MiniMax-M4', 'MiniMax-M3.1-Flash', 'MiniMax-M3'],
  },
}

/**
 * 用文本模型把结构化要素扩写成一段带场景的详细生图提示词。
 * 走设置页「文本模型」里选中的厂商（千问 / DeepSeek / Google），三家都是 OpenAI 兼容的 /chat/completions。
 */
/**
 * API Key 里混进换行 / 空格 / 零宽字符，是最常见的「Key 明明是对的却报无效」。
 * 统一去掉所有空白与 BOM/零宽字符后再用（对任何厂商的 Key 都安全）。
 */
export function sanitizeApiKey(raw: string | null | undefined): string {
  return (raw || '').replace(/[\s\u200b\u200c\u200d\ufeff]+/g, '')
}

/** 文本模型通用调用：按配置里的「文本模型」厂商走 OpenAI 兼容 /chat/completions，失败自动换模型/加额度。 */
async function callTextModel(system: string, user: string, config: ApiConfig, signal?: AbortSignal): Promise<string> {
  const active: TextModelProviderId = config.textModel?.active || 'qwen'
  const meta = TEXT_MODEL_META[active]
  const entry = config.textModel?.[active] || { baseUrl: '', apiKey: '', model: '' }
  // 千问 / MiniMax 留空时沿用生图通道的地址与 Key，避免两处重复填
  const baseUrl =
    (entry.baseUrl || '').trim() ||
    (active === 'qwen' || active === 'minimax' ? (config.providers[active]?.baseUrl || '').trim() : '') ||
    meta.baseUrl
  const apiKey =
    sanitizeApiKey(entry.apiKey) ||
    (active === 'qwen' || active === 'minimax' ? sanitizeApiKey(config.providers[active]?.apiKey) : '')
  if (!apiKey) {
    throw new Error(
      active === 'qwen' || active === 'minimax'
        ? `请先在设置页填写「${meta.name}」生图通道或「文本模型 → ${meta.name}」的 API Key`
        : `请先在设置页「文本模型 → ${meta.name}」里填写 API Key`
    )
  }
  const base = baseUrl.replace(/\/+$/, '')
  // 三种常见写法都兼容：…/v1、…/openai、…/compatible-mode/v1，也允许直接填完整的 …/chat/completions
  const endpoint = /\/chat\/completions$/i.test(base)
    ? base
    : /\/(v1|openai)$/i.test(base)
      ? `${base}/chat/completions`
      : `${base}/v1/chat/completions`
  const models = Array.from(new Set([(entry.model || '').trim(), ...meta.models].filter(Boolean)))
  const callOnce = async (model: string, maxTokens: number) => {
    const res = await smartFetch(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature: 0.85,
          max_tokens: maxTokens,
        }),
        signal,
      },
      config.useProxy
    )
    return { res, text: await res.text() }
  }
  let lastError = ''
  for (const model of models) {
    for (const maxTokens of [2400, 8000]) {
      let res: Response
      let text: string
      try {
        ;({ res, text } = await callOnce(model, maxTokens))
      } catch (error) {
        if (signal?.aborted) throw error
        lastError = `请求失败：${(error as Error).message}`
        break
      }
      if (!res.ok) {
        let detail = text.slice(0, 300)
        try {
          const j = JSON.parse(text)
          detail = j?.error?.message || j?.message || detail
        } catch { /* 非 JSON 就用原文 */ }
        if (res.status === 401 || res.status === 403) {
          if (/quota|insufficient|余额|额度/i.test(text)) {
            throw new Error(
              `${meta.name} 额度不足（HTTP ${res.status}）：${detail}。请检查该平台账户的余额/额度（或「仅用免费额度」开关）后重试。`
            )
          }
          throw new Error(`${meta.name} 鉴权失败（HTTP ${res.status}）：${detail}。请检查设置页「文本模型」里填的 API Key 是否正确。`)
        }
        lastError = `${model} HTTP ${res.status}：${detail}`
        // 400/404 端点或模型不对、429 限流：换下一个模型再试；其它错误直接抛
        if (res.status === 400 || res.status === 404 || res.status === 429) break
        throw new Error(lastError)
      }
      let json: any
      try { json = JSON.parse(text) } catch { lastError = '返回不是 JSON'; break }
      const content = json?.choices?.[0]?.message?.content
      const out = typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((part: any) => (typeof part === 'string' ? part : part?.text || '')).join('')
          : ''
      if (out.trim()) return out.trim()
      const finish = json?.choices?.[0]?.finish_reason
      // 思考型模型会把 max_tokens 全用在 reasoning 上：加大额度再试一次同一模型
      if (finish === 'length' && maxTokens < 8000) {
        lastError = `${model} 思考占满了 ${maxTokens} tokens，已加大到 8000 重试`
        continue
      }
      lastError = `${model} 返回空正文（finish_reason=${finish || '未知'}）`
      break
    }
  }
  throw new Error(lastError || '文本模型没有返回内容')
}

/** 人物/结构化要素 → 一段可直接投喂图像模型的中文提示词（合成台的「AI 出提示词」）。 */
export async function generateTextPrompt(
  brief: string,
  config: ApiConfig,
  signal?: AbortSignal
): Promise<string> {
  return callTextModel(PROMPT_WRITER_SYSTEM, brief, config, signal)
}

/** 扩写场景：不同输入框（人物描述 / 场景道具 / 通用提示词）用不同的写作口径。 */
export type PromptExpandKind = 'portrait' | 'scene' | 'general'

const EXPAND_SYSTEMS: Record<PromptExpandKind, string> = {
  portrait: [
    '你是资深人像摄影指导兼 AI 绘图提示词作者。',
    '用户会给你一段自己写的人物描述草稿，你的任务是在不改动其意图的前提下把它扩写成一段可直接投喂图像模型的中文提示词。',
    '要求：',
    '1. 原文里已经写明的要素必须原样保留：服装的颜色/材质/款式、发型发色、年龄、职业、体型、气质，一个字都不许改；',
    '2. 只做具体化与补全：把含糊的词换成可见的细节（面料纹理、剪裁、褶皱、妆面、光线方向、镜头焦段、姿态与视线）；',
    '3. 原文没提到的部分可以合理补足，但不得与原文冲突，也不要堆砌形容词；',
    '4. 写成一个连贯自然段，不要分点、不要小标题、不要解释；',
    '5. 全长 160–300 个汉字，只输出这段提示词本身。',
  ].join('\n'),
  scene: [
    '你是影视美术指导兼 AI 绘图提示词作者。',
    '用户会给你一段场景/道具的描述草稿，请扩写成一段可直接投喂图像模型的中文提示词。',
    '要求：',
    '1. 保留原文所有明确要求（颜色、材质、时代、风格、天气），不得替换；',
    '2. 补全空间结构、尺度关系、材质细节、光源位置与色温、前景/中景/背景层次、可见的道具与痕迹（磨损、水渍、灰尘）；',
    '3. 如原文提到人物，只描述其与场景的关系，不要改写人物外貌设定；',
    '4. 连贯自然段，不分点、不解释；',
    '5. 全长 140–260 个汉字，只输出提示词本身。',
  ].join('\n'),
  general: [
    '你是 AI 绘图提示词作者。',
    '用户会给你一段提示词草稿，请在不改变原意的前提下扩写得更具体、更可视化、更可执行。',
    '要求：',
    '1. 原文的所有明确要求（主体、动作、颜色、材质、风格、构图、画幅）必须保留，不得替换或删减；',
    '2. 补全可视觉化的细节：主体特征、动作与视线、环境与背景、光线方向与色温、镜头与景别、材质与质感；',
    '3. 不要加入原文没有的主体或风格，不要写"高质量""杰作"这类空词；',
    '4. 连贯自然段，不分点、不解释；',
    '5. 全长 120–240 个汉字，只输出提示词本身。',
  ].join('\n'),
}

/** 把输入框里的草稿交给文本模型扩写（走设置页「文本模型」的厂商与 Key）。 */
export async function expandPromptText(
  text: string,
  config: ApiConfig,
  kind: PromptExpandKind = 'general',
  signal?: AbortSignal
): Promise<string> {
  const input = (text || '').trim()
  if (!input) throw new Error('先写一点内容，再让 AI 扩写')
  return callTextModel(EXPAND_SYSTEMS[kind], input, config, signal)
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const maxSide = 1024
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.round(img.width * scale)
        c.height = Math.round(img.height * scale)
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
        resolve(c.toDataURL('image/png'))
      }
      img.onerror = () => reject(new Error('解析图片失败'))
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`加载图片失败: ${src}`))
    img.src = referenceImageUrl(src)
  })
}

export async function stitchRecipeCanvas(recipe: RecipeState): Promise<string> {
  const list: Array<{ tag: string; sub: string; src: string }> = []
  let idx = 1

  if (recipe.portrait) {
    list.push({
      tag: `图${idx++} · 人像`,
      sub: recipe.portrait.标题,
      src: recipe.portrait.原图 || recipe.portrait.缩略图,
    })
  }
  if (recipe.costume) {
    list.push({
      tag: `图${idx++} · 服装`,
      sub: `${recipe.costume.分类} · ${recipe.costume.服装名称}`,
      src: recipe.costume.预览图 || recipe.costume.原图 || recipe.costume.缩略图,
    })
  }
  if (recipe.pose) {
    list.push({
      tag: `图${idx++} · 姿势`,
      sub: `${recipe.pose.姿势名称}（${recipe.pose.角度}${recipe.pose.useDepth ? ' · 深度图' : ''}）`,
      src: poseImagePath(recipe.pose),
    })
  }
  for (const extra of recipe.extraImages || []) {
    list.push({
      tag: `图${idx++} · 附加`,
      sub: extra.name || '自定义参考图',
      src: extra.url,
    })
  }

  if (!list.length) {
    throw new Error('请至少选择或上传 1 张参考图')
  }

  const imgs = await Promise.all(list.map((x) => loadImage(x.src)))
  const cardW = 480
  const cardH = 640
  const pad = 20
  const headH = 62
  const canvas = document.createElement('canvas')
  canvas.width = list.length * cardW + (list.length + 1) * pad
  canvas.height = cardH + headH + pad * 2
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#111318'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  imgs.forEach((img, i) => {
    const x = pad + i * (cardW + pad)
    const y = pad
    ctx.fillStyle = '#1e222b'
    ctx.fillRect(x, y, cardW, cardH + headH)
    ctx.fillStyle = '#f4f5f7'
    ctx.fillRect(x, y + headH, cardW, cardH)

    const scale = Math.min(cardW / img.width, cardH / img.height)
    const dw = img.width * scale
    const dh = img.height * scale
    ctx.drawImage(img, x + (cardW - dw) / 2, y + headH + (cardH - dh) / 2, dw, dh)

    ctx.fillStyle = '#a1a1aa'
    ctx.font = '600 12px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(list[i].tag, x + 14, y + 23)

    ctx.fillStyle = '#ffffff'
    ctx.font = '700 15px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(list[i].sub.slice(0, 26), x + 14, y + 46)
  })

  return canvas.toDataURL('image/jpeg', 0.92)
}

// 将本地相对路径自动解析为公网可访问的 HTTPS URL
// - 若当前站点已部署在公网 HTTPS 域名，优先使用当前站点 URL
// - 若在 localhost 本地开发，自动映射为三大图库对应的 Cloudflare Pages 公网源站 CDN URL
export function toPublicHttpsUrl(src: string): string {
  if (/^https?:\/\//i.test(src) || src.startsWith('data:')) return src
  const clean = src.replace(/^\/+/, '')

  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  ) {
    // /aigen/ 子目录部署：原生 img|thumbs|data 在模块目录内（软链），om-library 等在站点根
    const sub = /^(img|thumbs|data)\//.test(clean)
      ? (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
      : ''
    return `${window.location.origin}${sub}/${clean}`
  }

  // 本地开发态自动映射为源站 Cloudflare Pages 公网 HTTPS 地址，方便云端生图接口直接拉取
  if (clean.startsWith('img/portrait/')) {
    const filename = clean.slice('img/portrait/'.length).replace(/\.webp$/i, '.png')
    return `https://ai-portrait-gallery.pages.dev/img/${filename}`
  }
  if (clean.startsWith('thumbs/portrait/')) {
    return `https://ai-portrait-gallery.pages.dev/thumbs/${clean.slice('thumbs/portrait/'.length)}`
  }
  if (clean.startsWith('img/costume/') || clean.startsWith('thumbs/costume/')) {
    return `https://ai-costume-gallery.pages.dev/${clean}`
  }
  if (clean.startsWith('img/depth/')) {
    const filename = clean.slice('img/depth/'.length).replace(/\.webp$/i, '.png')
    return `https://ai-pose-depth-gallery.pages.dev/img/${filename}`
  }
  if (clean.startsWith('thumbs/depth/')) {
    const filename = clean.slice('thumbs/depth/'.length).replace(/\.webp$/i, '.jpg')
    return `https://ai-pose-depth-gallery.pages.dev/thumbs/${filename}`
  }
  return `https://ai-pose-gallery.pages.dev/${clean}`
}

async function srcToPngDataUrl(src: string): Promise<string> {
  if (src.startsWith('data:image/')) return src
  const img = await loadImage(src)
  const maxSide = 1024
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * scale)
  c.height = Math.round(img.height * scale)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',')
  const mime = head.match(/:(.*?);/)?.[1] || 'image/png'
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

export async function smartFetch(
  targetUrl: string,
  init: RequestInit,
  useProxy: boolean
): Promise<Response> {
  // 2026-11-17: 境内 AI 网关（token-plan 千问/ark 豆包/minimax 国内站）无浏览器 CORS：
  //   直连=预检 401/403 → Failed to fetch。这些主机无视全局开关，强制走同源代理。
  const FORCED_PROXY = /(token-plan\.|dashscope\.aliyuncs\.com|maas\.aliyuncs\.com|qianwenaiapi\.com|api\.deepseek\.com|volces\.com|minimaxi\.com|klingai\.com)/
  let forceProxy = false
  try { forceProxy = FORCED_PROXY.test(new URL(targetUrl).hostname + new URL(targetUrl).pathname) } catch { /* 非法 URL 交给上层报错 */ }
  if (!useProxy && !forceProxy) {
    return fetch(targetUrl, init)
  }
  const headers = new Headers(init.headers)
  headers.set('x-target-url', targetUrl)
  const bodyChars = typeof init.body === 'string' ? init.body.length : 0
  try {
    return await fetch('/api/proxy', {
      method: init.method || 'POST',
      headers,
      body: init.body,
    })
  } catch (e) {
    // 浏览器对「请求没走完就断连」只抛 TypeError: Failed to fetch，信息量为零；
    // 这里换成能指导用户排查的说明（参考图过多/过大最常见）。
    if ((e as any)?.name === 'AbortError') throw e
    const mb = bodyChars > 1_000_000 ? `（本次请求体约 ${(bodyChars / 1048576).toFixed(1)}MB）` : ''
    throw new Error(
      `网络连接中断${mb}：浏览器没能和服务器完成这次通信，常见原因是参考图太多/太大或网络抖动。` +
        `请减少参考图数量（或等几秒）后重试；如果反复出现，说明当前网络到服务器的链路不稳，可稍后再试。`
    )
  }
}

function extractUniversalImage(json: any): string | null {
  // 1. OpenAI / Doubao / MiniMax-H3 standard: data[] 首个成功项 b64_json / url / image（H3 部分失败项只含 error，跳过）
  if (Array.isArray(json?.data)) {
    for (const d of json.data) {
      if (!d || d.error) continue
      if (d.b64_json) return `data:image/png;base64,${d.b64_json}`
      if (d.url) return d.url
      if (d.image) return `data:image/png;base64,${d.image}` // image-01 旧版 base64 字段
    }
  }

  // 2. OpenAI Responses API output[].result
  if (Array.isArray(json?.output)) {
    for (const item of json.output) {
      if (item?.type === 'image_generation_call' && item?.result) {
        return `data:image/png;base64,${item.result}`
      }
    }
  }

  // 3. Alibaba DashScope Qwen-Image: output.choices[0].message.content[].image or output.results[0].url
  const dashContent = json?.output?.choices?.[0]?.message?.content
  if (Array.isArray(dashContent)) {
    for (const part of dashContent) {
      if (part?.image) return part.image
    }
  }
  if (json?.output?.results?.[0]?.url) return json.output.results[0].url

  // 4. Google Gemini generateContent: candidates[0].content.parts[].inlineData
  const parts = json?.candidates?.[0]?.content?.parts || []
  for (const p of parts) {
    if (p.inlineData?.data) return `data:${p.inlineData.mimeType || 'image/png'};base64,${p.inlineData.data}`
    if (p.inline_data?.data) return `data:${p.inline_data.mime_type || 'image/png'};base64,${p.inline_data.data}`
  }

  // 4.5 MiniMax: data.image_urls[0] / data.b64_image
  if (json?.data?.image_urls?.[0]) return json.data.image_urls[0]
  if (json?.data?.b64_image) return `data:image/png;base64,${json.data.b64_image}`

  // 5. OpenAI Chat Completions multimodal / markdown image
  const msg = json?.choices?.[0]?.message
  if (Array.isArray(msg?.images) && msg.images[0]?.image_url?.url) return msg.images[0].image_url.url
  if (Array.isArray(msg?.content)) {
    for (const part of msg.content) {
      if (part.type === 'image_url' && part.image_url?.url) return part.image_url.url
      if (part.inlineData?.data) return `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`
    }
  }
  const text = typeof msg?.content === 'string' ? msg.content : ''
  const mdMatch = text.match(/!\[.*?\]\((data:image\/[^)]+|https?:\/\/[^\s)]+)\)/)
  if (mdMatch) return mdMatch[1]
  const urlMatch = text.match(/(https?:\/\/[^\s"'<>]+\.(?:png|jpg|jpeg|webp)[^\s"'<>]*)/i)
  if (urlMatch) return urlMatch[1]

  return null
}

// ============================================================================
// 本地 ComfyUI API 工作流模板与节点解析工具
// ============================================================================

type ComfyNode = { class_type: string; inputs: Record<string, any>; _meta?: { title?: string; studio?: { imageRole?: string } } }
type ComfyWorkflow = Record<string, ComfyNode>

export type ComfyPresetId = 'qwen2509_3img' | 'qwen2509_2img' | 'qwen21_3img' | 'qwen21_2img'

export interface ComfyNodeMappings {
  promptNodeId: string
  portraitNodeId: string
  costumeNodeId: string
  poseNodeId: string
  stitchedNodeId: string
}

/** 本地开发 / 本地预览时使用的同源代理前缀（见 vite.config.ts），可绕开 ComfyUI 的 CORS 白名单限制 */
export const COMFY_DEV_PROXY = '/comfy'

export function isLocalDevHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  )
}

/** ComfyUI Desktop 默认端口 8000；便携版 / 源码版默认 8188 */
// 注意：PROVIDER_META 在模块初始化时就会调用本函数，这里不能引用后面定义的 const
export function defaultComfyBaseUrl(): string {
  return isLocalDevHost() ? '/comfy' : 'http://127.0.0.1:8000'
}

export function comfyCandidateUrls(current = ''): string[] {
  const list = [
    current.trim(),
    isLocalDevHost() ? defaultComfyBaseUrl() : '',
    'http://127.0.0.1:8000',
    'http://127.0.0.1:8188',
  ]
    .map((x) => x.replace(/\/+$/, ''))
    .filter(Boolean)
  return Array.from(new Set(list))
}

function cloneWorkflow<T>(wf: T): T {
  return JSON.parse(JSON.stringify(wf))
}

// 双图版：图1 = 人物（含服装），图2 = 姿势（姿势图只送入视觉语言编码器，不作为像素参考）
function buildQwen2509TwoImage(): ComfyWorkflow {
  const wf = cloneWorkflow(qwen2509ThreeImageWorkflow) as ComfyWorkflow
  for (const id of ['2', '22', '23', '25', '27']) delete wf[id]
  wf['1']._meta = { title: '图1：人物/服装参考 (Person)' }
  wf['3']._meta = { title: '图2：姿势参考 (Pose)' }
  for (const id of ['12', '13']) {
    wf[id].inputs.image2 = ['3', 0]
    delete wf[id].inputs.image3
  }
  wf['14'].inputs.positive = ['24', 0]
  wf['14'].inputs.negative = ['26', 0]
  return wf
}

// 旧版 Qwen-Image 2.1 预设（需要另行安装 2.1 模型；默认已改用本机可用的 Edit 2509）
function buildQwen21Workflow(threeImages: boolean): ComfyWorkflow {
  const wf: ComfyWorkflow = {
    '1': {
      inputs: { image: 'portrait_ref.png' },
      class_type: 'LoadImage',
      _meta: { title: threeImages ? '图1：人像参考 (Portrait)' : '图2：人物/服装参考图 (Person)' },
    },
    '4': {
      inputs: { unet_name: 'image2image/qwen_image_2.1_bf16.safetensors', weight_dtype: 'default' },
      class_type: 'UNETLoader',
      _meta: { title: '加载 Qwen Image 2.1 基础模型' },
    },
    '5': {
      inputs: {
        model: ['4', 0],
        lora_name: 'qwen2.1/动作编辑VNCCS_QI2_PoseStudioV2_3294845.safetensors',
        strength_model: 1.0,
      },
      class_type: 'LoraLoaderModelOnly',
      _meta: { title: '加载姿态编辑 LoRA 适配器 (Qwen 2.1 专用)' },
    },
    '6': {
      inputs: { device: 'auto', dtype: 'default', model: ['5', 0] },
      class_type: 'QwenImage21Cache',
      _meta: { title: 'Qwen Image 2.1 条件缓存' },
    },
    '7': {
      inputs: { clip_name: 'text_encoders/qwen3vl_8b_bf16.safetensors', type: 'qwen_image', device: 'default' },
      class_type: 'CLIPLoader',
      _meta: { title: '加载 Qwen3-VL 8B 编码器' },
    },
    '8': {
      inputs: { vae_name: 'vae/qwen_image_2.1_vae_bf16.safetensors' },
      class_type: 'VAELoader',
      _meta: { title: '加载 Qwen Image 2.1 VAE' },
    },
    '9': {
      inputs: {
        prompt: '',
        negative_prompt: '',
        resolution: 1024,
        clip: ['7', 0],
        vae: ['8', 0],
      },
      class_type: 'TextEncodeQwenImage21',
      _meta: { title: '正向提示词与多图编码 (Qwen 2.1)' },
    },
    '10': {
      inputs: {
        seed: 20261031,
        steps: 25,
        cfg: 1.0,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1.0,
        model: ['6', 0],
        positive: ['9', 0],
        negative: ['9', 1],
        latent_image: ['9', 2],
      },
      class_type: 'KSampler',
      _meta: { title: 'KSampler 采样器' },
    },
    '11': {
      inputs: { samples: ['10', 0], vae: ['8', 0] },
      class_type: 'VAEDecode',
      _meta: { title: 'VAE 解码' },
    },
    '12': {
      inputs: { filename_prefix: 'pose_studio/result', images: ['11', 0] },
      class_type: 'SaveImage',
      _meta: { title: '保存生成结果' },
    },
  }
  if (threeImages) {
    wf['2'] = { inputs: { image: 'costume_ref.png' }, class_type: 'LoadImage', _meta: { title: '图2：服装参考 (Costume)' } }
    wf['3'] = { inputs: { image: 'pose_ref.png' }, class_type: 'LoadImage', _meta: { title: '图3：姿势参考 (Pose)' } }
    Object.assign(wf['9'].inputs, { 'images.image_1': ['1', 0], 'images.image_2': ['2', 0], 'images.image_3': ['3', 0] })
  } else {
    wf['2'] = { inputs: { image: 'pose_reference.png' }, class_type: 'LoadImage', _meta: { title: '图1：姿势参考图 (Pose)' } }
    Object.assign(wf['9'].inputs, { 'images.image_1': ['2', 0], 'images.image_2': ['1', 0] })
  }
  return wf
}

export const DEFAULT_COMFY_PRESET: ComfyPresetId = 'qwen2509_3img'

export const COMFYUI_WORKFLOW_TEMPLATES: Record<
  ComfyPresetId,
  { label: string; workflow: ComfyWorkflow; defaults: ComfyNodeMappings }
> = {
  qwen2509_3img: {
    label: 'Qwen Image Edit 2509 三图合成（人像+服装+姿势）· 推荐',
    workflow: qwen2509ThreeImageWorkflow as ComfyWorkflow,
    defaults: { promptNodeId: '12', portraitNodeId: '1', costumeNodeId: '2', poseNodeId: '3', stitchedNodeId: 'none' },
  },
  qwen2509_2img: {
    label: 'Qwen Image Edit 2509 双图姿态迁移（人物+姿势）',
    workflow: buildQwen2509TwoImage(),
    defaults: { promptNodeId: '12', portraitNodeId: '1', costumeNodeId: 'none', poseNodeId: '3', stitchedNodeId: 'none' },
  },
  qwen21_3img: {
    label: 'Qwen-Image 2.1 三图合成（需另装 2.1 模型）',
    workflow: buildQwen21Workflow(true),
    defaults: { promptNodeId: '9', portraitNodeId: '1', costumeNodeId: '2', poseNodeId: '3', stitchedNodeId: 'none' },
  },
  qwen21_2img: {
    label: 'Qwen-Image 2.1 双图姿态迁移（需另装 2.1 模型）',
    workflow: buildQwen21Workflow(false),
    defaults: { promptNodeId: '9', portraitNodeId: '1', costumeNodeId: 'none', poseNodeId: '2', stitchedNodeId: 'none' },
  },
}

export interface ComfyParsedNodes {
  valid: boolean
  isUiFormat: boolean
  error?: string
  imageNodes: Array<{ id: string; title: string; classType: string; currentImage: string; emptyValue?: string; role?: 'character_sheet' }>
  promptNodes: Array<{ id: string; title: string; classType: string; field: string }>
}

export function parseComfyWorkflowNodes(workflowJson: string): ComfyParsedNodes {
  if (!workflowJson.trim()) {
    return { valid: false, isUiFormat: false, error: '工作流 JSON 为空', imageNodes: [], promptNodes: [] }
  }
  try {
    const parsed = JSON.parse(workflowJson)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, isUiFormat: false, error: '无效的 JSON 对象', imageNodes: [], promptNodes: [] }
    }
    if (Array.isArray(parsed.nodes) && Array.isArray(parsed.links)) {
      return {
        valid: false,
        isUiFormat: true,
        error: '检测到普通画布格式 JSON，请在 ComfyUI 中使用「工作流 → 导出 (API)」得到 API 格式 JSON',
        imageNodes: [],
        promptNodes: [],
      }
    }

    const imageNodes: ComfyParsedNodes['imageNodes'] = []
    const promptNodes: ComfyParsedNodes['promptNodes'] = []

    for (const [id, node] of Object.entries<any>(parsed)) {
      if (!node || typeof node !== 'object' || !node.class_type) continue
      const classType = String(node.class_type)
      const title = String(node._meta?.title || classType)
      const inputs = node.inputs || {}

      if (classType === 'LoadImage' || typeof inputs.image === 'string') {
        imageNodes.push({ id, title, classType, currentImage: String(inputs.image || ''), ...(classType === 'LoadImageGoohai' ? { emptyValue: '无' } : {}), ...(node._meta?.studio?.imageRole === 'character_sheet' ? { role: 'character_sheet' as const } : {}) })
      }

      for (const field of ['prompt', 'text', 'string', 'positive']) {
        if (Array.isArray(node._meta?.studio?.hiddenInputs) && node._meta.studio.hiddenInputs.includes(field)) continue
        if (typeof inputs[field] === 'string') {
          promptNodes.push({ id, title, classType, field })
          break
        }
      }
    }

    if (imageNodes.length === 0 && promptNodes.length === 0) {
      return { valid: false, isUiFormat: false, error: '未在 JSON 中找到任何 ComfyUI 节点', imageNodes, promptNodes }
    }
    return { valid: true, isUiFormat: false, imageNodes, promptNodes }
  } catch (err: any) {
    return {
      valid: false,
      isUiFormat: false,
      error: `JSON 解析失败: ${err?.message || '语法错误'}`,
      imageNodes: [],
      promptNodes: [],
    }
  }
}

export function autoDetectComfyMappings(workflowJson: string): ComfyNodeMappings {
  const parsed = parseComfyWorkflowNodes(workflowJson)
  let promptNodeId = 'none'
  let portraitNodeId = 'none'
  let costumeNodeId = 'none'
  let poseNodeId = 'none'
  let stitchedNodeId = 'none'

  const posPrompt =
    parsed.promptNodes.find((n) => !/negative|反向|负面/i.test(n.title)) || parsed.promptNodes[0]
  if (posPrompt) promptNodeId = posPrompt.id

  const usedIds = new Set<string>()
  const slotImages = parsed.imageNodes.filter((node) => node.role !== 'character_sheet')
  for (const n of slotImages) {
    if (/人像|脸|人物|portrait|face|person/i.test(n.title) && portraitNodeId === 'none') {
      portraitNodeId = n.id
      usedIds.add(n.id)
    } else if (/服装|衣|穿搭|costume|cloth|outfit/i.test(n.title) && costumeNodeId === 'none') {
      costumeNodeId = n.id
      usedIds.add(n.id)
    } else if (/姿势|动作|骨架|pose/i.test(n.title) && poseNodeId === 'none') {
      poseNodeId = n.id
      usedIds.add(n.id)
    } else if (/拼图|合成|stitch/i.test(n.title) && stitchedNodeId === 'none') {
      stitchedNodeId = n.id
      usedIds.add(n.id)
    }
  }

  const remaining = slotImages.filter((n) => !usedIds.has(n.id))
  if (portraitNodeId === 'none' && remaining[0]) portraitNodeId = remaining.shift()!.id
  if (costumeNodeId === 'none' && remaining[0]) costumeNodeId = remaining.shift()!.id
  if (poseNodeId === 'none' && remaining[0]) poseNodeId = remaining.shift()!.id

  return { promptNodeId, portraitNodeId, costumeNodeId, poseNodeId, stitchedNodeId }
}

// ---------------------------------------------------------------------------
// 网络请求与中文错误
// ---------------------------------------------------------------------------

export function normalizeComfyBase(baseUrl: string): string {
  return (baseUrl.trim() || defaultComfyBaseUrl()).replace(/\/+$/, '')
}

function describeComfyNetworkError(baseUrl: string, timedOut: boolean): string {
  if (timedOut) {
    return `[ComfyUI] 请求 ${baseUrl} 超时：ComfyUI 可能正忙或无响应，请查看 ComfyUI 终端日志。`
  }
  if (baseUrl.startsWith('/')) {
    return `[ComfyUI] 本地代理 ${baseUrl} 无法连通 ComfyUI：请确认 ComfyUI 已启动，且端口与启动网页时的 COMFYUI_URL 一致（默认 http://127.0.0.1:8000）。`
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const reasons = [
    `① ComfyUI 未启动，或地址/端口不对（Desktop 版默认 8000，便携版默认 8188）`,
    `② 跨域 (CORS) 被拦截：ComfyUI 启动参数需包含 --enable-cors-header "${origin}"（该参数只能填一个来源）`,
  ]
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    reasons.push('③ 浏览器「本地网络访问」权限被拒绝：请点击地址栏左侧图标允许访问本地设备')
    if (/^http:/i.test(baseUrl) && !/\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(baseUrl)) {
      reasons.push('④ HTTPS 页面不能访问局域网 HTTP 地址（混合内容限制），请改用 127.0.0.1 或本地运行本站')
    }
  }
  return `[ComfyUI] 无法连接 ${baseUrl}。可能原因：\n${reasons.join('\n')}`
}

export async function comfyFetch(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
  apiKey = '',
  timeoutMs = 30000
): Promise<Response> {
  const headers = new Headers(init.headers)
  if (apiKey.trim()) headers.set('Authorization', `Bearer ${apiKey.trim()}`)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    const signal = init.signal ? AbortSignal.any([ctrl.signal, init.signal]) : ctrl.signal
    res = await fetch(`${baseUrl}${path}`, { ...init, headers, signal })
  } catch (e: any) {
    throw new Error(describeComfyNetworkError(baseUrl, e?.name === 'AbortError'))
  } finally {
    clearTimeout(timer)
  }
  // 开发代理连不上后端时会返回非 JSON 的 5xx
  if (
    baseUrl.startsWith('/') &&
    res.status >= 500 &&
    !(res.headers.get('content-type') || '').includes('json')
  ) {
    throw new Error(describeComfyNetworkError(baseUrl, false))
  }
  return res
}

async function readJsonSafe(res: Response): Promise<any> {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { _raw: text.slice(0, 300) }
  }
}

export async function testComfyConnection(baseUrl: string, apiKey = ''): Promise<string> {
  const cleanUrl = normalizeComfyBase(baseUrl)
  const res = await comfyFetch(cleanUrl, '/system_stats', {}, apiKey, 8000)
  if (res.status === 401 || res.status === 403) {
    throw new Error(`[ComfyUI] ${cleanUrl} 拒绝访问 (HTTP ${res.status})，请检查 API Key / 鉴权设置`)
  }
  if (!res.ok) throw new Error(`[ComfyUI] ${cleanUrl}/system_stats 返回 HTTP ${res.status}，该地址可能不是 ComfyUI`)
  const data = await readJsonSafe(res)
  if (!data?.system) throw new Error(`[ComfyUI] ${cleanUrl} 的响应不是 ComfyUI 格式，请检查地址`)
  const ver = data.system.comfyui_version || '未知版本'
  const dev = data.devices?.[0]
  const gpu = dev?.name ? String(dev.name).replace(/^cuda:\d+\s*/, '').replace(/\s*:\s*\w+$/, '') : '本地设备'
  const vram = dev?.vram_total ? ` · 显存 ${(dev.vram_total / 1024 ** 3).toFixed(1)} GB` : ''
  return `ComfyUI ${ver} · ${gpu}${vram}`
}

/** 依次尝试候选地址，返回第一个可用的 ComfyUI 地址 */
export async function detectComfyUi(
  current = '',
  apiKey = ''
): Promise<{ baseUrl: string; info: string } | null> {
  for (const url of comfyCandidateUrls(current)) {
    try {
      const info = await testComfyConnection(url, apiKey)
      return { baseUrl: url, info }
    } catch {
      /* try next */
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// 工作流与本机模型/节点匹配检测（基于 /object_info）
// ---------------------------------------------------------------------------

export interface ComfyCheckResult {
  ok: boolean
  errors: string[]
  warnings: string[]
  fixes: string[]
  /** 自动修正模型路径后的工作流 JSON（无修正时为 undefined） */
  fixedJson?: string
}

function comboOptions(spec: any): string[] | null {
  if (!Array.isArray(spec)) return null
  if (Array.isArray(spec[0])) return spec[0].map(String)
  if (spec[0] === 'COMBO' && Array.isArray(spec[1]?.options)) return spec[1].options.map(String)
  return null
}

const baseName = (s: string) => s.split(/[\\/]/).pop()!.toLowerCase()

export async function fetchComfyObjectInfo(baseUrl: string, apiKey: string, workflowJson: string): Promise<ComfyObjectInfo> {
  const parsed = parseComfyWorkflowNodes(workflowJson)
  if (!parsed.valid) throw new Error(parsed.error || '工作流 JSON 无效')
  const workflow: ComfyWorkflow = JSON.parse(workflowJson)
  const base = normalizeComfyBase(baseUrl)
  const classes = Array.from(new Set(Object.values(workflow).map((node) => node.class_type).filter(Boolean)))
  const entries = await Promise.all(classes.map(async (cls) => {
    const res = await comfyFetch(base, `/object_info/${encodeURIComponent(cls)}`, {}, apiKey, 15000)
    if (!res.ok) throw new Error(`[ComfyUI] 无法读取节点「${cls}」的定义（HTTP ${res.status}），请检查连接地址、访问令牌和网关接口权限。`)
    const json = await readJsonSafe(res)
    return [cls, json?.[cls]] as const
  }))
  return Object.fromEntries(entries.filter(([, definition]) => definition))
}

export async function checkComfyWorkflow(
  baseUrl: string,
  apiKey: string,
  workflowJson: string,
  mappedImageNodeIds: string[] = [],
  objectInfo?: ComfyObjectInfo
): Promise<ComfyCheckResult> {
  const parsedInfo = parseComfyWorkflowNodes(workflowJson)
  if (!parsedInfo.valid) {
    return { ok: false, errors: [parsedInfo.error || '工作流 JSON 无效'], warnings: [], fixes: [] }
  }
  const wf: ComfyWorkflow = JSON.parse(workflowJson)
  const info = objectInfo ?? await fetchComfyObjectInfo(baseUrl, apiKey, workflowJson)

  const errors: string[] = []
  const warnings: string[] = []
  const fixes: string[] = []
  const mapped = new Set(mappedImageNodeIds.filter((x) => x && x !== 'none'))
  const imageLoaders = new Set(getWorkflowImages(workflowJson, [], info).map((node) => node.nodeId))

  for (const [id, node] of Object.entries(wf)) {
    if (!node?.class_type) continue
    const title = node._meta?.title || node.class_type
    const def = info[node.class_type]
    if (!def) {
      errors.push(
        `缺少节点「${node.class_type}」（节点 ${id}：${title}）。请在 ComfyUI Manager 安装对应的自定义节点，或升级 ComfyUI。`
      )
      continue
    }
    const required = def.input?.required || {}
    const optional = def.input?.optional || {}
    const inputs = node.inputs || {}

    for (const [name, spec] of Object.entries<any>(required)) {
      // V3 自动扩展组使用 images.image_1 等扁平输入，组名本身不参与执行。
      if (spec?.[0] === 'COMFY_AUTOGROW_V3') {
        const template = spec[1]?.template
        if (template?.input?.required) {
          for (let i = 0; i < (template.min ?? 0); i++) {
            const child = template.names?.[i] ?? `${template.prefix}${i}`
            if (!(`${name}.${child}` in inputs)) {
              errors.push(`节点 ${id}「${title}」缺少必填输入 ${name}.${child}`)
            }
          }
        }
        continue
      }
      if (!(name in inputs)) errors.push(`节点 ${id}「${title}」缺少必填输入 ${name}`)
    }

    for (const [name, value] of Object.entries(inputs)) {
      if (Array.isArray(value)) continue // 节点连线
      const spec = required[name] ?? optional[name]
      const options = comboOptions(spec)
      if (!options || typeof value !== 'string') continue
      if (name === 'image' && mapped.has(id) && imageLoaders.has(id)) continue
      if (node.class_type === 'LoadImage' && name === 'image') {
        if (!mapped.has(id) && !options.includes(value)) {
          warnings.push(`节点 ${id}「${title}」引用的图片 ${value} 不在 ComfyUI input 目录中，且未映射到人像/服装/姿势槽位`)
        }
        continue
      }
      if (options.includes(value)) continue
      const sameFile = options.find((o) => baseName(o) === baseName(value))
      if (sameFile) {
        inputs[name] = sameFile
        fixes.push(`节点 ${id}「${title}」${name}：${value} → ${sameFile}（自动修正路径）`)
        continue
      }
      const sample = options.slice(0, 12).join('、')
      errors.push(
        `节点 ${id}「${title}」的 ${name} = ${value} 在本机不存在（通常是模型文件未安装或路径不同）。本机可选：${sample || '（空）'}${options.length > 12 ? ' …' : ''}`
      )
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    fixes,
    fixedJson: fixes.length ? JSON.stringify(wf, null, 2) : undefined,
  }
}

function translateNodeError(er: any): string {
  const detail = er?.details ? `（${er.details}）` : ''
  switch (er?.type) {
    case 'value_not_in_list':
      return `${er.extra_info?.input_name ?? '输入'} 的值不在本机可选列表中${detail}——通常是模型文件不存在或路径不同`
    case 'required_input_missing':
      return `缺少必填输入 ${er.extra_info?.input_name ?? ''}`
    case 'invalid_input_type':
    case 'return_type_mismatch':
      return `节点连线类型不匹配${detail}`
    case 'value_bigger_than_max':
    case 'value_smaller_than_min':
      return `参数超出范围${detail}`
    case 'image_not_found':
    case 'custom_validation_failed':
      return `${er.message || '校验失败'}${detail}`
    default:
      return `${er?.message || '校验失败'}${detail}`
  }
}

function formatComfyPromptError(json: any, wf: ComfyWorkflow, status: number): string {
  const parts: string[] = []
  const e = json?.error
  if (e) {
    if (e.type === 'missing_node_type' || /does not exist|not found/i.test(String(e.message))) {
      parts.push(`缺少节点类型：${e.details || e.message}。请在 ComfyUI Manager 安装缺失的自定义节点或升级 ComfyUI`)
    } else if (e.type === 'prompt_no_outputs') {
      parts.push('工作流没有输出节点（SaveImage / PreviewImage）')
    } else if (e.type !== 'prompt_outputs_failed_validation') {
      parts.push(`${e.message || e.type}${e.details ? `：${e.details}` : ''}`)
    }
  }
  for (const [id, ne] of Object.entries<any>(json?.node_errors || {})) {
    const title = wf[id]?._meta?.title || ne?.class_type || id
    for (const er of ne?.errors || []) {
      parts.push(`节点 ${id}「${title}」：${translateNodeError(er)}`)
    }
  }
  if (!parts.length) parts.push(json?._raw || `HTTP ${status}`)
  return `[ComfyUI] 提交工作流失败：\n${parts.join('\n')}`
}

function formatExecutionError(messages: any[], wf: ComfyWorkflow): { text: string; oom: boolean } {
  const errMsg = (messages || []).find((m) => m?.[0] === 'execution_error')?.[1]
  if (errMsg) {
    const title = wf[errMsg.node_id]?._meta?.title || errMsg.node_type || errMsg.node_id
    const raw = `${errMsg.exception_type || ''} ${errMsg.exception_message || ''}`
    if (/out of memory|OutOfMemory|CUDA error: out of memory|allocat/i.test(raw)) {
      return {
        oom: true,
        text:
          `[ComfyUI] 显存不足（节点 ${errMsg.node_id}「${title}」）。已请求 ComfyUI 释放显存。\n` +
          '建议：关闭其他占用显卡的程序；在工作流中把「按姿势图比例确定输出尺寸」节点的 megapixels 从 1.0 调低到 0.6；然后重试。',
      }
    }
    return {
      oom: false,
      text: `[ComfyUI] 执行出错（节点 ${errMsg.node_id}「${title}」）：${String(errMsg.exception_message || raw).trim().slice(0, 400)}`,
    }
  }
  if ((messages || []).some((m) => m?.[0] === 'execution_interrupted')) {
    return { oom: false, text: '[ComfyUI] 任务已被中断（可能在 ComfyUI 界面中点击了取消）' }
  }
  return { oom: false, text: `[ComfyUI] 工作流执行出错：${JSON.stringify(messages || '').slice(0, 300)}` }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取生成结果失败'))
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(blob)
  })
}

async function uploadImageToComfy(
  baseUrl: string,
  src: string,
  filenamePrefix: string,
  apiKey: string
): Promise<string> {
  let dataUrl: string
  try {
    dataUrl = await srcToPngDataUrl(src)
  } catch {
    throw new Error(`读取参考图失败：${src.slice(0, 80)}`)
  }
  const form = new FormData()
  form.append('image', dataUrlToBlob(dataUrl), `${filenamePrefix}_${Date.now()}.png`)
  form.append('subfolder', 'pose_studio')
  form.append('overwrite', 'true')

  const res = await comfyFetch(baseUrl, '/upload/image', { method: 'POST', body: form }, apiKey, 60000)
  if (!res.ok) {
    throw new Error(`[ComfyUI] 上传参考图失败 (HTTP ${res.status})：${(await res.text()).slice(0, 200)}`)
  }
  const json = await res.json()
  return json.subfolder ? `${json.subfolder}/${json.name}` : json.name
}

export interface ComfyTaskHandle {
  promptId: string
  clientId: string
  baseUrl: string
  submittedAt: number
}

export class ComfyTaskError extends Error {
  readonly task: ComfyTaskHandle
  readonly reason: 'auth' | 'failed' | 'timeout' | 'tracking' | 'storage'
  constructor(message: string, task: ComfyTaskHandle, reason: ComfyTaskError['reason'] = 'tracking') {
    super(message)
    this.task = task
    this.reason = reason
    this.name = 'ComfyTaskError'
  }
}

export class ComfySubmissionRejectedError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ComfySubmissionRejectedError'
    this.status = status
  }
}

export class ComfySubmissionUnknownError extends Error {
  constructor() {
    super('[ComfyUI] 提交结果未知：服务端可能已接受任务，请先检查队列与历史记录，勿直接重复提交。')
    this.name = 'ComfySubmissionUnknownError'
  }
}

export interface GenerationProgress {
  stage: 'check' | 'upload' | 'queue' | 'running' | 'download'
  message: string
  /** 当前节点 0-100，并非整个工作流百分比。 */
  percent?: number
  connection?: 'connecting' | 'connected' | 'reconnecting' | 'degraded'
}

type GenerationResult = { imageUrl: string; modelUsed: string; providerUsed: ImageProviderId }

function checkTrackingSignal(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('已停止跟踪，后台任务继续执行', 'AbortError')
}

interface ComfySocketSession {
  connection: NonNullable<GenerationProgress['connection']>
  onMessage: (msg: any) => void
  onConnection: (state: NonNullable<GenerationProgress['connection']>) => void
  close: () => void
}

function openComfySocket(
  task: Pick<ComfyTaskHandle, 'baseUrl' | 'clientId'>, apiKey: string,
): ComfySocketSession {
  let socket: WebSocket | undefined
  let stopped = false
  let failures = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let handshakeTimer: ReturnType<typeof setTimeout> | undefined
  const session: ComfySocketSession = {
    connection: 'connecting', onMessage: () => {}, onConnection: () => {},
    close: () => { stopped = true; clearTimeout(reconnectTimer); disconnect() },
  }
  const connection = (state: ComfySocketSession['connection']) => {
    session.connection = state
    session.onConnection(state)
  }
  const disconnect = () => {
    clearTimeout(handshakeTimer)
    if (socket) {
      socket.onopen = socket.onclose = socket.onerror = socket.onmessage = null
      socket.close()
      socket = undefined
    }
  }
  const reconnect = () => {
    disconnect()
    if (stopped) return
    failures++
    connection(failures >= 3 ? 'degraded' : 'reconnecting')
    reconnectTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(failures - 1, 5)))
  }
  const connect = () => {
    if (stopped) return
    connection(failures ? 'reconnecting' : 'connecting')
    try {
      const u = new URL(task.baseUrl, window.location.href)
      u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:'
      u.pathname = `${u.pathname.replace(/\/+$/, '')}/ws`
      u.search = new URLSearchParams({ clientId: task.clientId }).toString()
      u.hash = ''
      socket = apiKey.trim()
        ? new WebSocket(u.toString(), ['comfyui', `comfyui-auth.${apiKey.trim()}`])
        : new WebSocket(u.toString())
      handshakeTimer = setTimeout(reconnect, 8000)
      socket.onopen = () => { clearTimeout(handshakeTimer); failures = 0; connection('connected') }
      socket.onclose = reconnect
      socket.onerror = reconnect
      socket.onmessage = (e) => {
        if (typeof e.data !== 'string') return
        let msg: any
        try { msg = JSON.parse(e.data) } catch { return }
        session.onMessage(msg)
      }
    } catch { reconnect() }
  }
  connect()
  return session
}

export async function resumeComfyTask(params: {
  task: ComfyTaskHandle
  apiKey: string
  timeoutSec: number
  onProgress?: (p: GenerationProgress) => void
  signal?: AbortSignal
}): Promise<GenerationResult> {
  return trackComfyTask(params)
}

// WS drives updates; history confirms results and recovers missed events.
async function trackComfyTask(params: {
  task: ComfyTaskHandle
  apiKey: string
  timeoutSec: number
  onProgress?: (p: GenerationProgress) => void
  signal?: AbortSignal
}, workflow: Record<string, any> = {}, existingSocket?: ComfySocketSession): Promise<GenerationResult> {
  const { task, apiKey, signal } = params
  const ctrl = new AbortController()
  const abort = () => ctrl.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const deadline = setTimeout(abort, Math.max(1, params.timeoutSec || 600) * 1000)
  let progress: GenerationProgress = { stage: 'queue', message: '正在确认 ComfyUI 任务状态…', connection: 'connecting' }
  const report = (next: Partial<GenerationProgress>) => {
    progress = { ...progress, ...next }
    params.onProgress?.(progress)
  }
  let socket = existingSocket
  let nextHistoryAt = 0
  let nextQueueAt = 0
  let queueRequested = true
  let terminalRetries = 0
  let terminalFailure: any[] | undefined
  let wakePending = false
  let wakeWait: (() => void) | undefined
  const wake = () => { wakePending = true; wakeWait?.() }
  const reconcile = () => { nextHistoryAt = 0; queueRequested = true; wake() }
  const activate = () => { if (document.visibilityState === 'visible') reconcile() }
  const interval = () => socket?.connection === 'connected' ? 30000 : 3000
  const wait = (ms: number): Promise<void> => {
    if (wakePending) { wakePending = false; return Promise.resolve() }
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); ctrl.signal.removeEventListener('abort', stop); wakeWait = undefined }
      const finish = () => { done(); wakePending = false; resolve() }
      const stop = () => { done(); reject(new DOMException('已停止跟踪', 'AbortError')) }
      const timer = setTimeout(finish, Math.max(0, ms))
      wakeWait = finish
      ctrl.signal.addEventListener('abort', stop, { once: true })
      if (ctrl.signal.aborted) stop()
    })
  }
  // Both per-request and tracking deadlines cover body reads, not only response headers.
  async function read(path: string, image = false): Promise<any> {
    const request = new AbortController()
    const stop = () => request.abort()
    ctrl.signal.addEventListener('abort', stop, { once: true })
    if (ctrl.signal.aborted) stop()
    const timer = setTimeout(stop, image ? 60000 : 15000)
    try {
      const headers = new Headers()
      if (apiKey.trim()) headers.set('Authorization', `Bearer ${apiKey.trim()}`)
      const res = await fetch(`${task.baseUrl}${path}`, { headers, signal: request.signal })
      if (res.status === 401 || res.status === 403) throw new ComfyTaskError(`[ComfyUI] 访问被拒绝 (HTTP ${res.status})，请检查凭据和来源后恢复任务。`, task, 'auth')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return image ? await res.blob() : await res.json()
    } finally { clearTimeout(timer); ctrl.signal.removeEventListener('abort', stop) }
  }
  try {
    checkTrackingSignal(ctrl.signal)
    socket ??= openComfySocket(task, apiKey)
    socket.onMessage = (msg) => {
      const d = msg?.data
      if (msg?.type === 'status') {
        queueRequested = true
        wake()
        return
      }
      if (!d || d.prompt_id !== task.promptId) return
      if (msg.type === 'executing' && d.node) {
        const title = workflow[d.node]?._meta?.title || workflow[d.node]?.class_type || d.node
        report({ stage: 'running', message: `正在执行：${title}`, percent: undefined })
      } else if (msg.type === 'progress' && d.max > 0) {
        report({ stage: 'running', message: `当前节点（${d.value}/${d.max}）`, percent: Math.round(d.value / d.max * 100) })
      } else if (msg.type === 'execution_start' || msg.type === 'execution_cached' || msg.type === 'executed') {
        report({ stage: 'running', message: msg.type === 'execution_cached' ? '正在复用已缓存节点…' : msg.type === 'executed' ? '节点已完成，继续执行工作流…' : 'ComfyUI 开始执行任务…', percent: undefined })
      }
      if (['execution_success', 'execution_error', 'execution_interrupted'].includes(msg.type) || (msg.type === 'executing' && d.node === null)) {
        if (msg.type === 'execution_error' || msg.type === 'execution_interrupted') terminalFailure = [[msg.type, d]]
        // execution_success precedes the history write; retry briefly while it lands.
        terminalRetries = 6
        reconcile()
      }
    }
    socket.onConnection = (connection) => {
      const wasConnected = progress.connection === 'connected'
      report({ connection })
      if (connection === 'connected' || wasConnected) reconcile()
      else { nextHistoryAt = Math.min(nextHistoryAt, Date.now() + 3000); wake() }
    }
    report({ connection: socket.connection })
    window.addEventListener('online', reconcile)
    document.addEventListener('visibilitychange', activate)
    for (;;) {
      checkTrackingSignal(ctrl.signal)
      if (Date.now() >= nextHistoryAt) {
        nextHistoryAt = Date.now() + interval()
        let item: any
        try { item = (await read(`/history/${encodeURIComponent(task.promptId)}`))?.[task.promptId] } catch (error) {
          if (error instanceof ComfyTaskError) throw error
          checkTrackingSignal(ctrl.signal)
          report({ message: '任务状态查询暂时失败，正在重试…' })
          nextHistoryAt = Math.min(nextHistoryAt, Date.now() + 3000)
        }
        if (item?.status?.status_str === 'error') throw new ComfyTaskError(formatExecutionError(item.status.messages, workflow).text, task, 'failed')
        if (!item || (item.status && item.status.completed === false && item.status.status_str !== 'success')) {
          if (terminalRetries > 0) {
            terminalRetries--
            nextHistoryAt = Math.min(nextHistoryAt, Date.now() + 500)
          } else if (terminalFailure) {
            throw new ComfyTaskError(formatExecutionError(terminalFailure, workflow).text, task, 'failed')
          }
          queueRequested = true
        } else {
          let outImg: { filename: string; subfolder?: string; type?: string } | undefined
          for (const nodeOut of Object.values<any>(item.outputs || {})) {
            for (const im of nodeOut?.images || []) {
              if (im?.filename && (!outImg || (im.type === 'output' && outImg.type !== 'output'))) outImg = im
            }
          }
          if (!outImg) {
            if (item.status?.completed) throw new ComfyTaskError('[ComfyUI] 工作流完成但没有输出图片，请检查 SaveImage 节点。', task, 'failed')
            nextHistoryAt = Math.min(nextHistoryAt, Date.now() + 3000)
          } else {
            report({ stage: 'download', message: '正在获取生成结果…', percent: undefined })
            const qs = new URLSearchParams({ filename: outImg.filename, subfolder: outImg.subfolder || '', type: outImg.type || 'output' })
            let blob: Blob | undefined
            try { blob = await read(`/view?${qs.toString()}`, true) } catch (error) {
              if (error instanceof ComfyTaskError) throw error
              checkTrackingSignal(ctrl.signal)
              report({ message: '图片下载暂时失败，正在重试…' })
              nextHistoryAt = Math.min(nextHistoryAt, Date.now() + 3000)
            }
            if (blob) {
              if (!blob.size || !blob.type.startsWith('image/')) throw new ComfyTaskError('[ComfyUI] 生成结果不是有效图片，可恢复后重新下载。', task)
              const imageUrl = await blobToDataUrl(blob)
              checkTrackingSignal(ctrl.signal)
              return { imageUrl, modelUsed: 'ComfyUI 工作流', providerUsed: 'comfyui' }
            }
          }
        }
      }
      if (queueRequested && Date.now() >= nextQueueAt) {
        queueRequested = false
        nextQueueAt = Date.now() + 3000
        try {
          const q = await read('/queue')
          const pending = (q?.queue_pending || []).findIndex((x: any) => x?.[1] === task.promptId)
          if (pending >= 0) report({ stage: 'queue', message: `排队中，前方还有 ${pending + (q.queue_running?.length || 0)} 个任务`, percent: undefined })
          else if ((q?.queue_running || []).some((x: any) => x?.[1] === task.promptId)) {
            if (progress.stage !== 'running') report({ stage: 'running', message: 'ComfyUI 正在执行任务…', percent: undefined })
          } else report({ message: '暂未在队列或历史中找到任务，继续确认…', percent: undefined })
        } catch (error) {
          if (error instanceof ComfyTaskError) throw error
          checkTrackingSignal(ctrl.signal)
          report({ message: '队列查询暂时失败，正在等待任务状态…' })
        }
      }
      await wait(Math.min(nextHistoryAt, queueRequested ? nextQueueAt : Infinity) - Date.now())
    }
  } catch (error) {
    if (error instanceof ComfyTaskError) throw error
    const message = ctrl.signal.aborted
      ? signal?.aborted ? '[ComfyUI] 已停止跟踪，后台任务继续执行，可恢复查看。' : '[ComfyUI] 等待结果超时，后台任务继续执行，可恢复查看。'
      : error instanceof Error ? error.message : '[ComfyUI] 跟踪任务失败，可恢复查看。'
    throw new ComfyTaskError(message, task, ctrl.signal.aborted && !signal?.aborted ? 'timeout' : 'tracking')
  } finally {
    socket?.close()
    clearTimeout(deadline)
    signal?.removeEventListener('abort', abort)
    window.removeEventListener('online', reconcile)
    document.removeEventListener('visibilitychange', activate)
  }
}

async function generateWithComfyUi(params: {
  recipe: RecipeState
  prompt: string
  config: ApiConfig
  baseUrl: string
  apiKey: string
  onProgress?: (p: GenerationProgress) => void
  onSubmitting?: (prepared?: PreparedComfyGeneration) => Promise<void>
  onSubmitted?: (task: ComfyTaskHandle) => Promise<void>
  signal?: AbortSignal
}): Promise<{ imageUrl: string; modelUsed: string; providerUsed: ImageProviderId }> {
  const { recipe, prompt, config, baseUrl, apiKey } = params
  const report = params.onProgress ?? (() => {})
  const cp = config.comfyuiParams
  const timeoutSec = Math.max(60, cp.timeoutSec || 600)
  const parsedInfo = parseComfyWorkflowNodes(cp.workflowJson)
  if (!parsedInfo.valid) {
    throw new Error(`[ComfyUI] ${parsedInfo.error || '工作流 JSON 无效'}`)
  }

  // 0. 预检：服务在线 + 节点/模型与本机匹配
  report({ stage: 'check', message: '正在检查 ComfyUI 服务与模型…' })
  await testComfyConnection(baseUrl, apiKey)
  const schemas = await fetchComfyObjectInfo(baseUrl, apiKey, cp.workflowJson)
  const extraImageNodes = getWorkflowImages(cp.workflowJson, [cp.portraitNodeId, cp.costumeNodeId, cp.poseNodeId, cp.stitchedNodeId], schemas)
  const extraImages = recipe.workflowImagesIdentity === workflowIdentity(cp.workflowJson) ? recipe.workflowImages || {} : {}
  const selectedJson = applyWorkflowOverrides(cp.workflowJson, cp.parameterOverrides, schemas)
  const check = await checkComfyWorkflow(baseUrl, apiKey, selectedJson, [
    cp.portraitNodeId,
    cp.costumeNodeId,
    cp.poseNodeId,
    cp.stitchedNodeId,
    ...extraImageNodes.filter((node) => extraImages[node.nodeId]?.url || (node.optional && node.role === 'character_sheet')).map((node) => node.nodeId),
  ], schemas)
  if (!check.ok) {
    throw new Error(`[ComfyUI] 工作流与本机不匹配：\n${check.errors.join('\n')}`)
  }
  const workflow: ComfyWorkflow = JSON.parse(check.fixedJson ?? selectedJson)

  // 1. 按映射槽位上传参考图并注入节点
  const slotUploads: Array<{ nodeId: string; src: string | null; prefix: string; label: string }> = [
    {
      nodeId: cp.portraitNodeId,
      src: recipe.portrait ? recipe.portrait.原图 || recipe.portrait.缩略图 : null,
      prefix: 'studio_portrait',
      label: '人像',
    },
    {
      nodeId: cp.costumeNodeId,
      src: recipe.costume ? recipe.costume.预览图 || recipe.costume.原图 || recipe.costume.缩略图 : null,
      prefix: 'studio_costume',
      label: '服装',
    },
    {
      nodeId: cp.poseNodeId,
      src: recipe.pose ? poseImagePath(recipe.pose) : null,
      prefix: 'studio_pose',
      label: '姿势',
    },
  ]
  const combinationError = validateReferenceCombinations(cp.workflowJson, [
    ...slotUploads.filter((slot) => slot.src && slot.nodeId && slot.nodeId !== 'none').map((slot) => slot.nodeId),
    ...extraImageNodes.filter((node) => extraImages[node.nodeId]?.url).map((node) => node.nodeId),
  ])
  if (combinationError) throw new Error(`[ComfyUI] ${combinationError}`)

  const invalidSlots = slotUploads.filter((slot) => slot.nodeId && slot.nodeId !== 'none' && !parsedInfo.imageNodes.some((node) => node.id === slot.nodeId))
  if (invalidSlots.length) {
    throw new Error(`[ComfyUI] ${invalidSlots.map((slot) => slot.label).join('、')}节点映射已失效，请重新识别或选择节点`)
  }
  const missingSlots = slotUploads.filter((slot) => slot.nodeId && slot.nodeId !== 'none' && !slot.src && parsedInfo.imageNodes.find((node) => node.id === slot.nodeId)?.emptyValue === undefined)
  if (missingSlots.length) {
    throw new Error(`[ComfyUI] 请先选择或上传：${missingSlots.map((slot) => slot.label).join('、')}`)
  }

  for (const slot of slotUploads) {
    if (!slot.nodeId || slot.nodeId === 'none' || !workflow[slot.nodeId]?.inputs) continue
    if (!slot.src) {
      const emptyValue = parsedInfo.imageNodes.find((node) => node.id === slot.nodeId)?.emptyValue
      if (emptyValue !== undefined) {
        workflow[slot.nodeId].inputs.image = emptyValue
        continue
      }
      throw new Error(`当前工作流需要「${slot.label}」参考图（节点 ${slot.nodeId}），请先在图库中选择`)
    }
    report({ stage: 'upload', message: `正在上传${slot.label}参考图…` })
    workflow[slot.nodeId].inputs.image = await uploadImageToComfy(baseUrl, slot.src, slot.prefix, apiKey)
  }

  for (const node of extraImageNodes) {
    const image = extraImages[node.nodeId]
    if (!image?.url) {
      if (node.optional && node.role === 'character_sheet') workflow[node.nodeId].inputs.image = '无'
      continue
    }
    report({ stage: 'upload', message: `正在上传${node.label}…` })
    workflow[node.nodeId].inputs.image = await uploadImageToComfy(baseUrl, image.url, 'studio_reference', apiKey)
  }

  if (cp.stitchedNodeId && cp.stitchedNodeId !== 'none' && workflow[cp.stitchedNodeId]?.inputs) {
    report({ stage: 'upload', message: '正在上传参考拼图…' })
    const stitchedDataUrl = await stitchRecipeCanvas(recipe)
    workflow[cp.stitchedNodeId].inputs.image = await uploadImageToComfy(baseUrl, stitchedDataUrl, 'studio_stitched', apiKey)
  }

  // 2. 注入提示词节点
  if (cp.promptNodeId && cp.promptNodeId !== 'none' && workflow[cp.promptNodeId]?.inputs) {
    const inputs = workflow[cp.promptNodeId].inputs
    for (const field of ['prompt', 'text', 'string', 'positive']) {
      if (typeof inputs[field] === 'string') {
        inputs[field] = prompt
        break
      }
    }
  }

  // 3. 随机化种子
  if (cp.randomizeSeed) {
    const nextSeed = Math.floor(Math.random() * 90000000000000) + 1000000
    for (const node of Object.values<any>(workflow)) {
      if (!node?.inputs) continue
      if (typeof node.inputs.seed === 'number') node.inputs.seed = nextSeed
      if (typeof node.inputs.noise_seed === 'number') node.inputs.noise_seed = nextSeed
    }
  }

  // /prompt is not idempotent: never retry an ambiguous submission.
  checkTrackingSignal(params.signal)
  await params.onSubmitting?.({ workflow: JSON.parse(JSON.stringify(workflow)) })
  checkTrackingSignal(params.signal)
  const clientId = `pose_studio_${crypto.randomUUID()}`
  const submittedAt = Date.now()
  report({ stage: 'queue', message: '正在提交工作流…' })
  // Subscribe before submission; HTTP reconciliation covers events received before prompt_id is known.
  const socket = openComfySocket({ baseUrl, clientId }, apiKey)
  try {
    let promptRes: Response
    let promptJson: any
    const submission = new AbortController()
    const abortSubmission = () => submission.abort()
    params.signal?.addEventListener('abort', abortSubmission, { once: true })
    if (params.signal?.aborted) abortSubmission()
    const submissionTimer = setTimeout(abortSubmission, 60000)
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (apiKey.trim()) headers.set('Authorization', `Bearer ${apiKey.trim()}`)
      promptRes = await fetch(`${baseUrl}/prompt`, {
        method: 'POST', headers,
        body: JSON.stringify({ prompt: workflow, client_id: clientId }),
        signal: submission.signal,
      })
      promptJson = await readJsonSafe(promptRes)
    } catch { throw new ComfySubmissionUnknownError() } finally {
      clearTimeout(submissionTimer)
      params.signal?.removeEventListener('abort', abortSubmission)
    }
    if (!promptRes.ok) {
      if (promptRes.status >= 500) throw new ComfySubmissionUnknownError()
      throw new ComfySubmissionRejectedError(formatComfyPromptError(promptJson, workflow, promptRes.status), promptRes.status)
    }
    if (typeof promptJson?.prompt_id !== 'string' || !promptJson.prompt_id) throw new ComfySubmissionUnknownError()
    const task: ComfyTaskHandle = { promptId: promptJson.prompt_id, clientId, baseUrl, submittedAt }
    try { await params.onSubmitted?.(task) } catch {
      throw new ComfyTaskError('[ComfyUI] 任务已提交，但保存恢复记录失败。请保留任务编号后恢复，勿重复提交。', task, 'storage')
    }
    return await trackComfyTask({ task, apiKey, timeoutSec, onProgress: params.onProgress, signal: params.signal }, workflow, socket)
  } finally { socket.close() }
}

/// 批量「尺寸选择」→ 各协议原生参数映射。比例是用户视角的统一口径，
/// 发送时换成各家认识的格式；'auto' 表示完全不发尺寸参数（按模型默认出图）。
const ASPECT_OPENAI: Record<string, string> = { '1:1': '1024x1024', '16:9': '1536x1024', '9:16': '1024x1536', '4:3': '1536x1024', '3:4': '1024x1536', '3:2': '1536x1024', '2:3': '1024x1536', '21:9': '1536x1024' }
const ASPECT_QWEN: Record<string, string> = { '1:1': '1328*1328', '16:9': '1664*928', '9:16': '928*1664', '4:3': '1472*1104', '3:4': '1104*1472', '3:2': '1584*1056', '2:3': '1056*1584', '21:9': '2016*864' }
const ASPECT_DOUBAO: Record<string, string> = { '1:1': '2048x2048', '16:9': '2560x1440', '9:16': '1440x2560', '4:3': '2304x1728', '3:4': '1728x2304', '3:2': '2496x1664', '2:3': '1664x2496', '21:9': '3024x1296' }

function applyBatchSize(config: ApiConfig, size?: string): ApiConfig {
  if (!size) return config // 未传（单张生成台）→ 保持各台现有配置，行为不变
  const c: ApiConfig = {
    ...config,
    gptParams: { ...config.gptParams },
    qwenParams: { ...config.qwenParams },
    doubaoParams: { ...config.doubaoParams },
    klingParams: { ...config.klingParams },
    geminiParams: { ...config.geminiParams },
  }
  if (size === 'auto') {
    c.gptParams.size = 'auto'
    c.qwenParams.size = 'auto'
    c.doubaoParams.size = 'auto'
    c.klingParams.aspectRatio = 'auto'
    c.geminiParams.aspectRatio = 'auto'
    return c
  }
  c.gptParams.size = (ASPECT_OPENAI[size] || 'auto') as ApiConfig['gptParams']['size']
  c.qwenParams.size = (ASPECT_QWEN[size] || 'auto') as ApiConfig['qwenParams']['size']
  c.doubaoParams.size = (ASPECT_DOUBAO[size] || 'auto') as ApiConfig['doubaoParams']['size']
  // 可灵旧模型（非 4.x）不支持 21:9，就近落到 16:9
  const klModel = c.providers.kling.model === 'custom' ? c.providers.kling.customModel : c.providers.kling.model
  c.klingParams.aspectRatio = (size === '21:9' && !/^kling-4/i.test(klModel || '') ? '16:9' : size) as ApiConfig['klingParams']['aspectRatio']
  c.geminiParams.aspectRatio = size as ApiConfig['geminiParams']['aspectRatio']
  return c
}

export async function generateCharacterImage(params: {
  recipe: RecipeState
  prompt: string
  config: ApiConfig
  /** 批量尺寸选择：'auto'=不发尺寸（模型默认）；'1:1'/'16:9'…=按比例映射后发送；不传=沿用配置 */
  size?: string
  onProgress?: (p: GenerationProgress) => void
  onSubmitting?: (prepared?: PreparedComfyGeneration) => Promise<void>
  onSubmitted?: (task: ComfyTaskHandle) => Promise<void>
  signal?: AbortSignal
}): Promise<{ imageUrl: string; modelUsed: string; providerUsed: ImageProviderId }> {
  const { recipe, prompt, onProgress } = params
  const provider = params.config.activeProvider
  const config = applyBatchSize(params.config, params.size)
  const pCfg = { ...config.providers[provider] }
  // 百炼按量计费：使用用户自己的专用 API Key（不再走服务器代持 token-plan Key）
  // 百炼按量计费：使用用户自己的专用 API Key（不再走服务器代持 token-plan Key）
  const apiKey = sanitizeApiKey(pCfg.apiKey)

  if (provider !== 'comfyui' && !apiKey) {
    throw new Error(`请先配置 ${PROVIDER_META[provider].name} 的 API Key`)
  }

  const rawSources = [
    recipe.portrait && (recipe.portrait.原图 || recipe.portrait.缩略图),
    recipe.costume && (recipe.costume.预览图 || recipe.costume.原图 || recipe.costume.缩略图),
    recipe.pose && poseImagePath(recipe.pose),
    ...(recipe.extraImages || []).map((x) => x.url),
    ...(provider === 'comfyui' && recipe.workflowImagesIdentity === workflowIdentity(config.comfyuiParams.workflowJson)
      ? Object.values(recipe.workflowImages || {}).map((image) => image.url) : []),
  ].filter(Boolean) as string[]

  // 参考图可选（1116y 口径）：0 张时各协议退化纯文生图；doubao 分支已空数组省略 image 键

  const model = pCfg.model === 'custom' ? pCfg.customModel.trim() : pCfg.model
  if (provider !== 'comfyui' && !model) {
    throw new Error('请选择或填写有效的模型名称')
  }

  const baseUrl = (pCfg.baseUrl.trim() || PROVIDER_META[provider].defaultBaseUrl).replace(/\/+$/, '')

  if (provider === 'comfyui') {
    return generateWithComfyUi({ recipe, prompt, config, baseUrl, apiKey, onProgress, onSubmitting: params.onSubmitting, onSubmitted: params.onSubmitted, signal: params.signal })
  }

  // 判断当前请求是否需要转换为本地 Base64：
  // 1) 用户显式选择了 base64 模式
  // 2) 或者勾选了「附带三合一 Canvas 合成图」（本地动态绘制无公网 URL）
  // 3) 或者使用 Gemini Native 原生接口 / OpenAI multipart/form-data 模式
  // 4) 豆包/可灵强制 base64：方舟与可灵机房都在国内，跨境抓新加坡站参考图经常 Timeout while downloading
  const needBase64 =
    config.imagePassMode === 'base64' ||
    config.sendStitchedSheet ||
    (provider === 'gemini' && config.geminiParams.endpointMode === 'native') ||
    (provider === 'gpt' && config.gptParams.endpointMode === 'images_edits') ||
    provider === 'doubao' ||
    provider === 'kling'

  // 豆包/可灵用原格式 dataURL（JPEG 体积小、请求体轻）；其余维持转 PNG
  const srcToRawDataUrl = async (s: string): Promise<string> => {
    if (s.startsWith('data:')) return s
    const r = await fetch(s)
    if (!r.ok) throw new Error('获取参考图失败')
    return blobToDataUrl(await r.blob())
  }

  // 参考图体积上限：多张原图直传会把请求体顶到十几 MB（批量/抽卡并发时更甚），
  // nginx 与上游网关都容易在传body阶段直接断连，浏览器只报 "Failed to fetch"。
  // 超过阈值就先缩到长边 1600 的 JPEG（对参考图保真度足够），把请求体压到几百 KB。
  const REF_MAX_CHARS = 1_600_000 // ≈1.2MB 二进制
  const capRefDataUrl = async (du: string): Promise<string> => {
    if (du.length <= REF_MAX_CHARS) return du
    try {
      const img = await loadImage(du)
      const maxSide = 1600
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * scale)
      c.height = Math.round(img.height * scale)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      const jpg = c.toDataURL('image/jpeg', 0.9)
      return jpg.length < du.length ? jpg : du
    } catch {
      return du
    }
  }
  const toRef =
    provider === 'doubao' || provider === 'kling' ? srcToRawDataUrl : (s: string) => srcToPngDataUrl(s)
  const imageRefs: string[] = needBase64
    ? await Promise.all(rawSources.map(async (s) => capRefDataUrl(await toRef(s))))
    : rawSources.map(toPublicHttpsUrl)

  const allImageRefs: string[] = config.sendStitchedSheet
    ? [...imageRefs, await capRefDataUrl(await stitchRecipeCanvas(recipe))]
    : imageRefs

  let res: Response
  let json: any

  // =========================================================================
  // 协议 1: OpenAI GPT Image (gpt-image-2.5 / gpt-image-2 / gpt-image-1.5 / 1)
  // =========================================================================
  if (provider === 'gpt') {
    const g = config.gptParams
    const v1 = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`

    if (g.endpointMode === 'images_edits_json') {
      // OpenAI 最新 /v1/images/edits JSON 协议：直接传 images: [{ image_url: "https://..." }]，无需上传文件流！
      const payload: Record<string, any> = {
        model,
        prompt,
        images: allImageRefs.map((ref) => ({ image_url: ref })),
      }
      if (g.size !== 'auto') payload.size = g.size
      if (g.quality !== 'auto') payload.quality = g.quality
      if (g.inputFidelity) payload.input_fidelity = g.inputFidelity
      if (g.background !== 'auto') payload.background = g.background
      if (g.outputFormat) payload.output_format = g.outputFormat
      if (g.moderation !== 'auto') payload.moderation = g.moderation

      res = await smartFetch(
        `${v1}/images/edits`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(payload),
        },
        config.useProxy
      )
      json = await res.json()
    } else if (g.endpointMode === 'images_edits') {
      // 传统 /v1/images/edits (multipart/form-data 二进制文件上传)
      const fd = new FormData()
      fd.append('model', model)
      fd.append('prompt', prompt)
      allImageRefs.forEach((du, i) => {
        fd.append('image[]', dataUrlToBlob(du), `ref_${i + 1}.png`)
      })
      if (g.size !== 'auto') fd.append('size', g.size)
      if (g.quality !== 'auto') fd.append('quality', g.quality)
      if (g.inputFidelity) fd.append('input_fidelity', g.inputFidelity)
      if (g.background !== 'auto') fd.append('background', g.background)
      if (g.outputFormat) fd.append('output_format', g.outputFormat)
      if (g.moderation !== 'auto') fd.append('moderation', g.moderation)

      res = await smartFetch(
        `${v1}/images/edits`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: fd,
        },
        config.useProxy
      )
      json = await res.json()
    } else if (g.endpointMode === 'responses') {
      // OpenAI Responses API (/v1/responses) 支持直接传 HTTPS image_url 或 Base64
      const inputContent = [
        ...allImageRefs.map((ref) => ({ type: 'input_image', image_url: ref })),
        { type: 'input_text', text: prompt },
      ]
      const toolCfg: Record<string, any> = { type: 'image_generation' }
      if (g.size !== 'auto') toolCfg.size = g.size
      if (g.quality !== 'auto') toolCfg.quality = g.quality
      if (g.background !== 'auto') toolCfg.background = g.background
      if (g.inputFidelity) toolCfg.input_fidelity = g.inputFidelity
      if (g.outputFormat) toolCfg.output_format = g.outputFormat

      res = await smartFetch(
        `${v1}/responses`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            input: [{ role: 'user', content: inputContent }],
            tools: [toolCfg],
          }),
        },
        config.useProxy
      )
      json = await res.json()
    } else {
      // 兼容中转站 Chat Completions，支持直接传 HTTPS URL
      const content = [
        { type: 'text', text: prompt },
        ...allImageRefs.map((ref) => ({ type: 'image_url', image_url: { url: ref } })),
      ]
      res = await smartFetch(
        `${v1}/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content }],
            modalities: ['text', 'image'],
          }),
        },
        config.useProxy
      )
      json = await res.json()
    }
  }
  // =========================================================================
  // 协议 2: Google Gemini 原生 / Nano Banana
  // =========================================================================
  else if (provider === 'gemini') {
    const gm = config.geminiParams
    if (gm.endpointMode === 'native') {
      const root = baseUrl.replace(/\/v1(?:beta)?$/, '')
      const url = `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
      const parts = [
        ...allImageRefs.map((du) => ({
          inlineData: { mimeType: 'image/png', data: du.split(',')[1] },
        })),
        { text: prompt },
      ]
      const isGemini3 = model.includes('gemini-3')
      const imageConfig: Record<string, string> = {}
      if (gm.aspectRatio && gm.aspectRatio !== 'auto') imageConfig.aspectRatio = gm.aspectRatio
      if (isGemini3 && gm.imageSize) {
        imageConfig.imageSize = gm.imageSize
      }

      res = await smartFetch(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              responseModalities: ['TEXT', 'IMAGE'],
              imageConfig,
            },
          }),
        },
        config.useProxy
      )
      json = await res.json()
    } else {
      const v1 = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`
      const content = [
        { type: 'text', text: `${prompt}\n(Output ${gm.aspectRatio !== 'auto' ? `aspect ratio: ${gm.aspectRatio}, ` : ''}resolution: ${gm.imageSize})` },
        ...allImageRefs.map((ref) => ({ type: 'image_url', image_url: { url: ref } })),
      ]
      res = await smartFetch(
        `${v1}/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content }],
            modalities: ['text', 'image'],
          }),
        },
        config.useProxy
      )
      json = await res.json()
    }
  }
  // =========================================================================
  // 协议 3: 阿里云百炼 Qwen-Image (DashScope multimodal-generation)
  // =========================================================================
  else if (provider === 'qwen') {
    const qw = config.qwenParams
    // 生图走 DashScope 原生 multimodal 端点（挂在站点根路径 /api/v1/services/aigc/…）。
    // 用户可能把 baseUrl 填成 OpenAI 兼容模式的 …/compatible-mode/v1（或 …/v1），
    // 这里统一剥掉这些后缀回到站点根，再拼原生路径，避免拼出 …/compatible-mode/v1/api/v1/… 的双重路径。
    const nativeRoot = baseUrl
      .replace(/\/compatible-mode\/v1$/, '')
      .replace(/\/api\/v1$/, '')
      .replace(/\/v1$/, '')
    const endpoint = baseUrl.includes('/services/aigc/')
      ? baseUrl
      : `${nativeRoot}/api/v1/services/aigc/multimodal-generation/generation`

    // Qwen-Image 原生支持直接传入公网 HTTPS URL 或 Base64 Data URL: {"image": "https://..."}
    const content = [
      ...imageRefs.map((ref) => ({ image: ref })),
      { text: prompt },
    ]

    res = await smartFetch(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          input: {
            messages: [
              {
                role: 'user',
                content,
              },
            ],
          },
          parameters: {
            // 'auto'（批量未选尺寸）→ 不发 size，按模型默认出图
            ...(qw.size && qw.size !== 'auto' ? { size: qw.size } : {}),
            n: qw.n || 1,
            prompt_extend: qw.promptExtend,
            watermark: qw.watermark,
            ...(qw.negativePrompt.trim() ? { negative_prompt: qw.negativePrompt.trim() } : {}),
          },
        }),
      },
      config.useProxy
    )
    // 空响应 / 非 JSON（例如中转对错误路径回 404 空 body）会让 res.json() 抛
    // "Unexpected end of JSON input"，掩盖真实原因。这里换成可读报错：带 HTTP 状态与端点。
    const qText = await res.text()
    if (!qText.trim()) {
      throw new Error(`[Qwen] 空响应（HTTP ${res.status}）：端点 ${endpoint} 没有返回内容。请核对 Base URL（按量计费中转填 …/compatible-mode/v1 即可，生图会自动拼原生路径）与模型名是否被该平台支持；若刚改过配置请 Ctrl+F5 硬刷新加载新版`)
    }
    try {
      json = JSON.parse(qText)
    } catch {
      throw new Error(`[Qwen] 响应不是 JSON（HTTP ${res.status}）：${qText.slice(0, 200)}`)
    }
  }
  // =========================================================================
  // 协议 4: MiniMax——H3-Image 走 /v1/images/generations|edits；image-01 走旧 /v1/image_generation
  // =========================================================================
  else if (provider === 'minimax') {
    const v1 = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`
    const mmHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }
    if (/h3/i.test(model)) {
      // 有参考图 → 图编辑端点（images[].image_url 支持公网 URL / data:image base64，1-16 张）
      const withRefs = allImageRefs.length > 0
      const body: Record<string, any> = withRefs
        ? { model, prompt, images: allImageRefs.map((u) => ({ image_url: u })), response_format: 'b64_json', n: 1 }
        : { model, prompt, ...(config.geminiParams.aspectRatio !== 'auto' ? { aspect_ratio: config.geminiParams.aspectRatio } : {}), area: '2K', response_format: 'b64_json', n: 1 }
      res = await smartFetch(
        `${v1}/images/${withRefs ? 'edits' : 'generations'}`,
        { method: 'POST', headers: mmHeaders, body: JSON.stringify(body) },
        config.useProxy,
      )
    } else {
      const body: Record<string, any> = {
        model,
        prompt,
        ...(config.geminiParams.aspectRatio !== 'auto' ? { aspect_ratio: config.geminiParams.aspectRatio } : {}),
        response_format: 'base64',
      }
      // image-01 角色参考（subject_reference）：仅公网 URL 可传，Base64 模式退化为纯文生图
      const first = allImageRefs[0]
      if (first && /^https?:\/\//i.test(first)) {
        body.subject_reference = { type: 'character', image_file: first }
      }
      res = await smartFetch(
        `${v1}/image_generation`,
        { method: 'POST', headers: mmHeaders, body: JSON.stringify(body) },
        config.useProxy,
      )
    }
    // 空响应/半截 JSON 守卫：上游断流时给出可读报错，而不是裸 JSON.parse 异常
    const mmText = await res.text()
    if (!mmText.trim()) throw new Error(`[MiniMax] 空响应（HTTP ${res.status}）：端点没有返回内容，请重试`)
    try {
      json = JSON.parse(mmText)
    } catch {
      throw new Error(`[MiniMax] 响应 JSON 不完整（HTTP ${res.status}，${mmText.length} 字符）：上游传输中途断流，请重试；尾部=${mmText.slice(-60)}`)
    }
  }
  // =========================================================================
  // 协议 5: 自定义新增模型（任意 OpenAI 兼容 / Gemini 兼容出图端点）
  // =========================================================================
  else if (provider === 'custom') {
    const protocol = pCfg.protocol || 'openai-chat'
    if (protocol === 'gemini') {
      const root = baseUrl.replace(/\/v1(?:beta)?$/, '')
      const url = `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
      const parts = [
        ...allImageRefs.map((ref) =>
          ref.startsWith('data:')
            ? { inlineData: { mimeType: 'image/png', data: ref.split(',')[1] } }
            : { fileData: { mimeType: 'image/png', fileUri: ref } },
        ),
        { text: prompt },
      ]
      res = await smartFetch(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { ...(config.geminiParams.aspectRatio !== 'auto' ? { aspectRatio: config.geminiParams.aspectRatio } : {}) } },
          }),
        },
        config.useProxy,
      )
    } else if (protocol === 'openai-images') {
      const v1 = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`
      res = await smartFetch(
        `${v1}/images/generations`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ ...(allImageRefs.length ? { image: allImageRefs } : {}), model, prompt, response_format: 'b64_json', ...(params.size && params.size !== 'auto' ? { size: ASPECT_OPENAI[params.size] || '1024x1024' } : {}) }),
        },
        config.useProxy,
      )
    } else {
      const v1 = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`
      const content = [
        { type: 'text', text: prompt },
        ...allImageRefs.map((ref) => ({ type: 'image_url', image_url: { url: ref } })),
      ]
      res = await smartFetch(
        `${v1}/chat/completions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages: [{ role: 'user', content }], modalities: ['text', 'image'] }),
        },
        config.useProxy,
      )
    }
    json = await res.json()
  }
  // =========================================================================
  // 协议 6: 可灵 Kling 官方 API（POST /v1/images/generations 建任务 → 轮询 GET /{task_id}）
  // =========================================================================
  else if (provider === 'kling') {
    const kl = config.klingParams
    const root = baseUrl.replace(/\/v1\/?$/, '')
    const v1 = `${root}/v1`
    const klHeaders = { 'Content-Type': 'application/json', Authorization: await klingAuthHeader(apiKey) }
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const checkAbort = () => {
      if (params.signal?.aborted) throw new Error('已取消')
    }

    // 图片 4.0 走新式接口：模型在路径里（POST /image-generation/kling-4.0），请求体是 contents/settings，
    // 建任务返回 data.id，轮询 GET /tasks?task_ids=，结果在 data[].outputs（官方文档 2026 新版）
    const is4 = /^kling-4/i.test(model)

    if (!is4 && kl.imageReference === 'face' && !/v1[-_.]?5/i.test(model)) {
      throw new Error('[Kling] 人脸参考（image_reference=face）仅 kling-v1-5 支持，请改选该模型或把参考类型改为「主体特征」')
    }

    // 可灵单次只吃 1 张参考图：优先用三合一合成图，其次按 人物 > 服饰 > 姿势 顺序取第一张
    let refImage = config.sendStitchedSheet
      ? allImageRefs[allImageRefs.length - 1]
      : allImageRefs[0]
    // 可灵限制参考图 ≤10MB：原图 base64 超限时降级到 1024px PNG
    if (refImage && refImage.length > 9_500_000) {
      try {
        refImage = await srcToPngDataUrl(refImage)
      } catch {
        /* 降级失败就按原图发，交给可灵自己报错 */
      }
    }

    // 可灵有三套图片接口：
    //   4.0  POST /image-generation/kling-4.0  ← kling-4.0（新式 contents/settings，无 /v1 前缀）
    //   旧版 POST /v1/images/generations       ← kling-v2-1 / kling-v3 / kling-v2 / kling-v1-5 / kling-v1
    //   Omni POST /v1/images/omni-image        ← kling-image-o1 / kling-v3-omni（3.0 Omni，支持多图 image_list）
    const isOmni = /omni/i.test(model) || /^kling-image-/i.test(model)
    const createPath = isOmni ? '/images/omni-image' : '/images/generations'
    // image_fidelity / human_fidelity 的口径是 0-1 的浮点，界面上按 0-100 显示，这里换算
    const fid = (v: number) => Math.max(0, Math.min(1, Math.round(v) / 100))
    // 可灵文档：仅 kling-v2-1（及更早的 1.5 / 2）接受这两个参数，3.0 / 4.0 系列不认识
    const supportsFidelity = /kling-v1[-_.]?5|kling-v2/i.test(model)
    const nClamped = Math.max(1, Math.min(9, Math.round(kl.n || 1)))

    let createUrl: string
    let body: Record<string, unknown>
    if (is4) {
      // 4.0：prompt 必填；参考图作为 refer_image 素材放进 contents，用 @id 在提示词里引用；
      // 没有独立的 negative_prompt / fidelity 字段，负向描述并入提示词（官方：提示词可含正向与负向描述）
      let text = prompt
      const contents: Record<string, unknown>[] = []
      if (refImage) {
        // url 字段接受公网 URL 或裸 Base64（data: 前缀不是可访问 URL，剥掉只留编码本体）
        const raw = refImage.startsWith('data:') ? refImage.slice(refImage.indexOf(',') + 1) : refImage
        contents.push({ type: 'refer_image', url: raw, id: 'ref1' })
        text = `以 @ref1 中的形象为参考，保持其外观特征。${text}`
      }
      if (kl.negativePrompt.trim()) text += `。画面中不要出现：${kl.negativePrompt.trim()}`
      contents.unshift({ type: 'prompt', text })
      body = {
        contents,
        settings: {
          result_type: 'single',
          n: nClamped,
          // 4.0 清晰度从 2k 起步（枚举 2k/4k/8k），旧配置里的 1k 自动抬到 2k
          resolution: !kl.resolution || kl.resolution === '1k' ? '2k' : kl.resolution,
          aspect_ratio: kl.aspectRatio,
        },
      }
      createUrl = `${root}/image-generation/${model}`
    } else {
      body = {
        model_name: model,
        prompt,
        // auto 是 4.0 才有的比例；8k 也是 4.0 专属——切回旧模型时归一到合法值，避免无谓的 400
        aspect_ratio: kl.aspectRatio === 'auto' ? '1:1' : kl.aspectRatio,
        resolution: kl.resolution === '8k' ? '2k' : kl.resolution || '1k',
      }
      if (!isOmni) body.n = nClamped
      // 图生图时不支持负向提示词（可灵文档明确），此时不发送，避免无谓的 400
      if (!refImage && kl.negativePrompt.trim()) body.negative_prompt = kl.negativePrompt.trim()
      if (refImage) {
        // data:image/png;base64,xxx 或公网 https URL，均可直接透传
        if (isOmni) {
          body.image_list = [{ image: refImage }]
        } else {
          body.image = refImage
          if (supportsFidelity) {
            body.image_fidelity = fid(kl.imageFidelity)
            body.image_reference = kl.imageReference
            if (kl.imageReference === 'subject') body.human_fidelity = fid(kl.humanFidelity)
          }
        }
      }
      createUrl = `${v1}${createPath}`
    }

    // 创建任务也可能撞上新网关的瞬时连接重置（curl 35/7 = TLS/连接层失败，请求尚未发出）。
    // 只对这类「未送达」的网络错误重试；鉴权/余额/参数等业务错误不重试，避免重复建任务扣额度。
    let createRes: Response | undefined
    let createJson: any = {}
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        createRes = await smartFetch(createUrl, { method: 'POST', headers: klHeaders, body: JSON.stringify(body) }, config.useProxy)
        createJson = await createRes.json().catch(() => ({}))
      } catch (e: any) {
        if (attempt < 3) { await sleep(1500); continue }
        throw new Error(`[Kling] 创建任务连接失败：${String(e?.message || e)}`)
      }
      const netErr = !createRes.ok && typeof createJson?.code !== 'number' ? String(createJson?.error?.message || '') : ''
      if (netErr && /curl: \((35|7)\)/.test(netErr) && attempt < 3) { await sleep(1500); continue }
      break
    }
    if (!createRes) throw new Error('[Kling] 创建任务失败：无响应')
    if (!createRes.ok || (typeof createJson?.code === 'number' && createJson.code !== 0)) {
      const msg = createJson?.message || createJson?.error?.message || `创建任务失败 (HTTP ${createRes.status})`
      const code = createJson?.code
      const reqId = createJson?.request_id ? `，request_id=${createJson.request_id}` : ''
      // 鉴权类错误补一条定位建议：可灵 1002=不是三段式 JWT（说明这把 Key 走的是老口径），1003=JWT 未被认可，
      // 1101/1102 是计费问题（HTTP 429），与 Key 无关。提示用户该填 API Key 还是 AK/SK，别让人猜。
      let hint = ''
      if (code === 1002) hint = '（可灵认为这不是三段式 JWT：请确认设置里 Base URL 是 https://api-beijing.klingai.com，以及复制的是控制台「API 密钥」而不是 AK/SK 中的单个）'
      else if (code === 1003) hint = '（JWT 未被认可：AK/SK 可能填错或已失效；如果控制台只给了一个 API Key，就不要再填 AccessKey:SecretKey）'
      else if (code === 1103) hint = '（请求的资源无权限：这把 Key 所属账号没有开通该接口/该模型，不是余额问题）'
      else if (code === 1102)
        hint =
          '（该计费项余额为 0。已经买过资源包却仍报这条时按顺序核对：①买的是「图像生成」资源包吗——视频包不能抵图片调用；②Key 与资源包在同一个人账号下吗（子账号/团队空间的包不通用）；③资源包覆盖当前模型吗——可灵按「模型版本 × 资源包类型」分开计费，只覆盖 4.0 的包调 kling-v2-1 / kling-v3 会报这条，kling-image-o1 / kling-v3-omni 走 /images/omni-image 也单独算；④控制台「资源包」里是否已显示到账。以上都对仍报错，把本条 message 里的 request_id 发给可灵客服查账）'
      else if (code === 1101) hint = '（可灵账户欠费（后付费场景）：到开放平台充值、余额充足后重试；这一项与 API Key 无关）'
      else if (code === 1000 || code === 1001) hint = '（可灵鉴权失败：Key 无效/被禁用，或该账号未开通图片生成）'
      else if (code === 1201 || /model/i.test(msg)) hint = `（模型 ID 不对：图片 4.0 填 kling-4.0（走 /image-generation/kling-4.0）；/images/generations 认 kling-v2-1 / kling-v3 / kling-v2 / kling-v1-5 / kling-v1；3.0 Omni 的 kling-image-o1 / kling-v3-omni 走 /images/omni-image。你填的是 ${model}）`
      throw new Error(`[Kling] ${msg}（code ${code ?? '-'}，HTTP ${createRes.status}${reqId}）${hint}`)
    }
    // 新式接口（4.0）返回 data.id，旧式返回 data.task_id
    const taskId: string | undefined = is4 ? createJson?.data?.id : createJson?.data?.task_id
    if (!taskId) throw new Error(`[Kling] 未返回任务 ID：${JSON.stringify(createJson).slice(0, 200)}`)

    // 轮询任务：默认 3s 一次，最长 5 分钟（可灵出图一般 20-60s）。
    // 关键：任务建好后就在可灵那边跑，查询偶发 502/连接重置只是网络抖动，不能因此放弃整次生成——
    // 连续失败才判定真失败，单次抖动继续轮询。
    const deadline = Date.now() + 5 * 60 * 1000
    let imageUrl = ''
    let statusText = 'submitted'
    let pollFails = 0
    let lastPollErr = ''
    while (Date.now() < deadline) {
      checkAbort()
      await sleep(3000)
      // 4.0 用统一任务查询 GET /tasks?task_ids=（无 /v1），旧版用各自创建路径 + /{task_id}
      const qUrl = is4 ? `${root}/tasks?task_ids=${encodeURIComponent(taskId)}` : `${v1}${createPath}/${taskId}`
      let qJson: any = null
      try {
        const qRes = await smartFetch(qUrl, { method: 'GET', headers: klHeaders }, config.useProxy)
        qJson = await qRes.json().catch(() => ({}))
        // 代理/网络层失败（如 502「Proxy request failed: curl…」，无可灵 code）：按抖动处理
        if (!qRes.ok && typeof qJson?.code !== 'number') {
          throw new Error(qJson?.error?.message || `HTTP ${qRes.status}`)
        }
      } catch (e: any) {
        pollFails++
        lastPollErr = String(e?.message || e)
        if (pollFails >= 6) throw new Error(`[Kling] 查询任务连续失败 ${pollFails} 次：${lastPollErr}（任务 ${taskId} 可能仍在生成，可到可灵后台查看）`)
        params.onProgress?.({ stage: 'running', message: `可灵查询抖动，重试中（${pollFails}/6）…` })
        continue
      }
      // 可灵业务错误（鉴权/余额等，带 code）：重试无益，直接报
      if (typeof qJson?.code === 'number' && qJson.code !== 0) {
        throw new Error(`[Kling] 查询任务失败：${qJson?.message || `code ${qJson.code}`}`)
      }
      pollFails = 0
      if (is4) {
        // 新式响应 data 是数组；成功状态是 succeeded（旧版是 succeed）；图在 outputs[] 里 type=image 的 url
        const d = (Array.isArray(qJson?.data) ? qJson.data[0] : qJson?.data) || {}
        const status = String(d.status || '')
        statusText = status || statusText
        params.onProgress?.({ stage: 'running', message: `可灵生成中（${statusText}）…` })
        if (status === 'succeeded') {
          const outs = Array.isArray(d.outputs) ? d.outputs : []
          const img = outs.find((o: any) => o?.type === 'image' && o?.url)
          imageUrl = img?.url || ''
          break
        }
        if (status === 'failed') {
          throw new Error(`[Kling] 任务失败：${d?.message || '未返回原因'}`)
        }
        continue
      }
      const d = qJson?.data || {}
      const status = String(d.task_status || '')
      statusText = status || statusText
      params.onProgress?.({ stage: 'running', message: `可灵生成中（${statusText}）…` })
      if (status === 'succeed') {
        // 旧版结果在 task_result.images，Omni 可能给 series_images
        const imgs = d?.task_result?.images || d?.task_result?.series_images || d?.images || d?.series_images
        if (Array.isArray(imgs) && imgs.length) {
          const first = imgs[0]
          imageUrl = first?.url || (first?.b64 ? `data:image/png;base64,${first.b64}` : '')
        }
        break
      }
      if (status === 'failed') {
        throw new Error(`[Kling] 任务失败：${d?.task_status_msg || '未返回原因'}`)
      }
    }
    if (!imageUrl) throw new Error(`[Kling] 等待超时（${statusText}），任务 ${taskId} 可能仍在生成，请稍后到可灵后台查看`)
    return { imageUrl, modelUsed: model, providerUsed: provider }
  }
  // =========================================================================
  // 协议 7: 字节火山方舟 Doubao Seedream (/api/v3/images/generations)
  // =========================================================================
  else {
    const db = config.doubaoParams
    let endpoint = baseUrl
    if (!endpoint.endsWith('/images/generations')) {
      if (endpoint.endsWith('/api/v3') || endpoint.endsWith('/v1')) {
        endpoint = `${endpoint}/images/generations`
      } else {
        endpoint = `${endpoint}/api/v3/images/generations`
      }
    }

    const fullBody: Record<string, unknown> = {
      model,
      prompt,
      ...(allImageRefs.length ? { image: allImageRefs } : {}), // 参考图可选：空则纯文生图（Seedream 4.x 原生支持 URL 数组或 Base64）
      // 'auto'（批量未选尺寸）→ 不发 size，按模型默认出图
      ...(db.size && db.size !== 'auto' ? { size: db.size } : {}),
      // 仅在多图模式下发该参数：'disabled' 是"单图"的默认语义，不发即单图；
      // 而 doubao-seedream-5-5 等模型根本不支持该参数，无条件发送会让每次生成先吃一个 400
      ...(db.sequentialImageGeneration && db.sequentialImageGeneration !== 'disabled'
        ? { sequential_image_generation: db.sequentialImageGeneration }
        : {}),
      watermark: db.watermark,
      response_format: db.responseFormat,
    }
    const doubaoPost = (b: Record<string, unknown>) =>
      smartFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(b),
        },
        config.useProxy
      )
    res = await doubaoPost(fullBody)
    json = await res.json()
    if (!res.ok) {
      const j = json as { error?: { message?: string }; message?: string }
      const msg = String(j?.error?.message ?? j?.message ?? '')
      // 老模型（如 Seedream 3.0-t2i）不支持部分新参数：错误文案会点名 `the parameter \`X\` is not supported` → 摘掉该参数原样重试一次
      const mm = msg.match(/parameter\s+`([^`]+)`\s+is not supported/i)
      if (mm && mm[1] && mm[1] in fullBody) {
        const lean = { ...fullBody }
        delete lean[mm[1]]
        res = await doubaoPost(lean)
        json = await res.json()
      } else if (/Timeout while downloading url=/i.test(msg)) {
        // 方舟（境内）跨境抓取我们服务器上的参考图 URL 超时 → 浏览器先取图转 Base64 原样重发（浏览器到自家服务器不慢）
        const b64Refs = await Promise.all(allImageRefs.map(async (ref) => {
          if (ref.startsWith('data:')) return ref
          try { const r = await fetch(ref); return r.ok ? await blobToDataUrl(await r.blob()) : ref } catch { return ref }
        }))
        res = await doubaoPost({ ...fullBody, image: b64Refs })
        json = await res.json()
      }
    }
  }

  if (!res.ok) {
    const errMsg =
      json?.error?.message ||
      json?.message ||
      json?.base_resp?.status_msg ||
      json?.code ||
      `请求失败 (HTTP ${res.status})`
    // 百炼的「Key 无效」绝大多数不是 Key 本身错，而是区域/业务空间不匹配或复制带了空白，
    // 这里把排查顺序直接写进报错，省得来回猜。
    if (provider === 'qwen' && (res.status === 401 || res.status === 403)) {
      throw new Error(
        `[Qwen] 百炼拒绝了这个 API Key（HTTP ${res.status}）：${errMsg}。请依次确认：` +
          `① Key 与 Base URL 必须同一区域/同一业务空间——北京是 dashscope.aliyuncs.com，新加坡是 dashscope-intl.aliyuncs.com，业务空间是 ws-xxx.区域.maas.aliyuncs.com；` +
          `② Key 在「百炼控制台 → API-KEY」里仍存在、未删除未过期，且对该业务空间有权限；` +
          `③ 复制时没带换行/空格（本页已自动清理空白，若仍报错说明是 ①② 的问题）。改完 Ctrl+F5 再试。`
      )
    }
    throw new Error(`[${PROVIDER_META[provider].shortName}] ${errMsg}`)
  }

  const imageUrl = extractUniversalImage(json)
  if (!imageUrl) {
    const fallbackText =
      json?.choices?.[0]?.message?.content ||
      json?.output?.choices?.[0]?.message?.content?.[0]?.text ||
      JSON.stringify(json).slice(0, 260)
    throw new Error(`接口已响应但未解析到图片输出：${fallbackText}`)
  }

  return { imageUrl, modelUsed: model, providerUsed: provider }
}
