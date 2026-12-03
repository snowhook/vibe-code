export interface PoseItem {
  source?: 'upload'
  /** 是否使用灰阶深度图（Depth Map）代替素体白模 */
  useDepth?: boolean
  id: string
  体系: string
  姿势编号: string
  分类: string
  姿势名称: string
  角度: string
  缩略图: string
  原图: string
  检索: string
  /** overlay 层运行时注入（aigen_overlay_native_v1） */
  归档?: boolean
  覆盖标签?: string[]
  覆盖名称?: string
  描述?: string
}

export interface PoseGroup {
  key: string
  system: string
  number: string
  name: string
  category: string
  items: PoseItem[]
  angles: Record<string, PoseItem>
  order: PoseItem[]
}

export interface CostumeView {
  id: string
  label: string
  缩略图: string
  预览图: string
  原图: string
}

export interface CostumeItem {
  source?: 'upload' | 'charadb' | 'gia-anime' | 'shisei'
  views?: CostumeView[]
  selectedView?: string
  一级分类?: '现实' | '二次元'
  来源?: string
  来源地址?: string
  日文名称?: string
  敏感?: boolean
  id: string
  分类: string
  服装名称: string
  标签: string[]
  关键词: string
  缩略图: string
  预览图: string
  原图: string
  检索: string
  /** overlay 层运行时注入 */
  归档?: boolean
  覆盖标签?: string[]
  覆盖名称?: string
  描述?: string
}

export interface PortraitItem {
  source?: 'upload'
  id: string
  分区: string
  发长: string
  发型名称: string
  标题: string
  宽: number
  高: number
  字节数: number
  精选: boolean
  热门: boolean
  缩略图: string
  原图: string
  检索: string
  /** overlay 层运行时注入 */
  归档?: boolean
  覆盖标签?: string[]
  覆盖名称?: string
  描述?: string
}

/** ===== aigen 统一层（合并视图 / 表情库 / 相似搜索共用） ===== */
export type GalleryKind = 'pose' | 'costume' | 'portrait' | 'expression'

/** 「我的图库」KV(footprint_pose_custom_v1) 里的历史条目形状（旧插件写入） */
export interface MyEntry {
  id: string
  name: string
  kind: 'pose' | 'costume' | 'portrait' | 'expression'
  fields?: Record<string, string>
  tags?: string
  thumb?: string
  orig?: string
  group?: string
  w?: number
  h?: number
  bytes?: number
  ts?: number
  arch?: 1
  /** 卡片展示焦点（0-100%） */
  焦點?: { x: number; y: number }
}

/** 表情库/新导入条目（aigen_expression_v1 及批量导入的目标结构） */
export interface ExpressionEntry {
  id: string
  name: string
  kind?: 'expression'
  fields?: Record<string, string>
  tags?: string[]
  desc?: string
  thumb: string
  orig: string
  group?: string
  w?: number
  h?: number
  bytes?: number
  ts?: number
  arch?: 1
}

/** 统一后的图库条目：原生 + 我的 全部归一到这个形状渲染/检索 */
export interface UnifiedItem {
  key: string
  kind: GalleryKind
  id: string
  来源: '原生' | '我的'
  名称: string
  标签: string[]
  缩略图: string
  原图: string
  归档: boolean
  描述: string
  分组?: string
  /** 卡片展示焦点（0-100%），上传图比例与卡片不符时框选用 */
  焦點?: { x: number; y: number }
  raw: PoseItem | CostumeItem | PortraitItem | MyEntry | ExpressionEntry
}

/** 原生条目 overlay（aigen_overlay_native_v1） */
export interface NativeOverlayEntry {
  标签?: string[]
  归档?: 1
  名称?: string
  描述?: string
  焦點?: { x: number; y: number }
}
export type NativeOverlay = Record<GalleryKind, Record<string, NativeOverlayEntry>>

export interface ExtraReferenceImage {
  role?: 'character_sheet'
  id: string
  name: string
  url: string
}

/** 可选表情槽：只带文字提示词（来自表情库），不进出图参考图列表 */
export interface RecipeExpression {
  id: string
  name: string
  desc?: string
  promptZh: string
  cover?: string
}

export interface RecipeState {
  portrait: PortraitItem | null
  costume: CostumeItem | null
  pose: PoseItem | null
  expression?: RecipeExpression | null
  workflowImages?: Record<string, ExtraReferenceImage>
  workflowImagesIdentity?: string
  extraImages?: ExtraReferenceImage[]
}

export type ImageProviderId = 'gemini' | 'gpt' | 'qwen' | 'doubao' | 'kling' | 'comfyui' | 'minimax' | 'custom'

// 「自定义新增模型」：用户自行登记的任意 OpenAI/Gemini 兼容出图端点
export type CustomModelProtocol = 'openai-chat' | 'openai-images' | 'gemini'

export interface CustomModelPreset {
  id: string
  name: string
  protocol: CustomModelProtocol
  baseUrl: string
  apiKey: string
  model: string
}

export interface ProviderEndpointConfig {
  baseUrl: string
  apiKey: string
  model: string
  customModel: string
  /** 仅 custom 槽使用：当前选中自定义模型的调用协议 */
  protocol?: CustomModelProtocol
  /** 生成台可选模型池（设置页勾选；空=用内置列表） */
  modelPool?: string[]
  /** 已删除（隐藏）的模型 ID：内置表里停用/下线的老模型用它从各处列表里彻底移除 */
  hiddenModels?: string[]
}

export type ImagePassMode = 'url' | 'base64'

export type WorkflowScalar = string | number | boolean

export interface WorkflowParameterOverrides {
  workflowId: string
  values: Record<string, Record<string, WorkflowScalar>>
}

export interface ComfyUiParams {
  parameterOverrides?: WorkflowParameterOverrides
  workflowPreset: 'qwen2509_3img' | 'qwen2509_2img' | 'qwen21_3img' | 'qwen21_2img' | 'custom'
  workflowJson: string
  promptNodeId: string
  portraitNodeId: string
  costumeNodeId: string
  poseNodeId: string
  stitchedNodeId: string
  randomizeSeed: boolean
  /** 单次生成最长等待秒数 */
  timeoutSec: number
  /** 配置结构版本，用于迁移旧版默认值 */
  configVersion?: number
}

export interface GptParams {
  endpointMode: 'images_edits_json' | 'images_edits' | 'responses' | 'chat'
  size: 'auto' | '1024x1536' | '1024x1024' | '1536x1024'
  quality: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  inputFidelity: 'high' | 'low'
  background: 'auto' | 'opaque' | 'transparent'
  outputFormat: 'png' | 'jpeg' | 'webp'
  moderation: 'auto' | 'low'
}

export interface GeminiParams {
  endpointMode: 'native' | 'openai_chat'
  aspectRatio: '3:4' | '1:1' | '4:3' | '9:16' | '16:9' | '3:2' | '2:3' | '21:9' | 'auto'
  imageSize: '1K' | '2K' | '4K'
}

export interface QwenParams {
  size: '1024*1536' | '1328*1328' | '928*1664' | '1664*928' | '1472*1104' | '1104*1472' | '1584*1056' | '1056*1584' | '2016*864' | 'auto'
  promptExtend: boolean
  watermark: boolean
  negativePrompt: string
  n: number
}

export interface DoubaoParams {
  size: '2K' | '4K' | '1K' | '1728x2304' | '2048x2048' | '1440x2560' | '2560x1440' | '2304x1728' | '2496x1664' | '1664x2496' | '3024x1296' | 'auto'
  sequentialImageGeneration: 'disabled' | 'auto'
  watermark: boolean
  responseFormat: 'b64_json' | 'url'
}

/** 可灵 Kling 官方 API（POST /v1/images/generations + 轮询任务） */
export interface KlingParams {
  aspectRatio: '3:4' | '1:1' | '4:3' | '3:2' | '2:3' | '16:9' | '9:16' | '21:9' | 'auto'
  n: number
  negativePrompt: string
  /** 输出清晰度：旧模型 1k / 2k（3.0 Omni 额外 4k）；图片 4.0 为 2k / 4k / 8k */
  resolution: '1k' | '2k' | '4k' | '8k'
  /** 参考图相似度，界面 0-100，发送时换算成可灵要求的 0-1（仅 1.5/2.x，4.0 无此参数） */
  imageFidelity: number
  /** 人物相似度，界面 0-100，发送 0-1（image_reference=subject 时生效，仅 1.5/2.x） */
  humanFidelity: number
  /** 参考类型：主体特征 / 人脸（人脸仅 kling-v1-5 支持且需单人脸；4.0 无此参数） */
  imageReference: 'subject' | 'face'
}

/** 「AI 出提示词」可用的文本模型厂商（与生图厂商独立） */
export type TextModelProviderId = 'qwen' | 'deepseek' | 'google' | 'minimax'

export interface TextModelConfig {
  /** 留空 = 用该厂商默认地址（千问留空还会沿用生图通道的地址与 Key） */
  baseUrl: string
  apiKey: string
  /** 留空 = 用该厂商默认模型（列表里的第一个） */
  model: string
}

export interface TextModelSettings {
  active: TextModelProviderId
  qwen: TextModelConfig
  deepseek: TextModelConfig
  google: TextModelConfig
  minimax: TextModelConfig
}

/** 视频生成厂商：与生图同一张卡、同一份 Key，只把「视频模型」单独选 */
export type VideoProviderId = 'gemini' | 'kling' | 'qwen' | 'doubao' | 'minimax'

export interface VideoModelConfig {
  /** 视频模型 ID（留空 = 用该厂商内置列表的第一个） */
  model: string
  /** 用户自己添加的视频模型 ID（与内置列表合并展示） */
  pool?: string[]
  /** 删掉的模型 ID（内置的也能删，删了记这里，不再冒出来） */
  hidden?: string[]
}

export interface VideoModelSettings {
  active: VideoProviderId
  gemini: VideoModelConfig
  kling: VideoModelConfig
  qwen: VideoModelConfig
  doubao: VideoModelConfig
  minimax: VideoModelConfig
}

export interface ApiConfig {
  activeProvider: ImageProviderId
  imagePassMode: ImagePassMode
  useProxy: boolean
  stylePreset: string
  sendStitchedSheet: boolean
  providers: Record<ImageProviderId, ProviderEndpointConfig>
  gptParams: GptParams
  geminiParams: GeminiParams
  qwenParams: QwenParams
  doubaoParams: DoubaoParams
  klingParams: KlingParams
  comfyuiParams: ComfyUiParams
  /** 自定义新增模型列表（activeProvider='custom' 时选一个用） */
  customModels: CustomModelPreset[]
  /** 「AI 出提示词」用的文本模型（与生图通道独立，可单独配 Key） */
  textModel: TextModelSettings
  /** 「画布生成视频」用的视频模型（与生图共用厂商 Key，只单独选模型） */
  videoModel: VideoModelSettings
}

export interface GenerationHistoryItem {
  id: string
  createdAt: number
  provider: ImageProviderId
  model: string
  prompt: string
  imageUrl: string
  recipeSummary: string
  snapshot?: GenerationSnapshot
}


export interface GenerationSnapshot {
  recipe: RecipeState
  prompt: string
  settings: Omit<ApiConfig, 'providers'>
  models: Record<ImageProviderId, Pick<ProviderEndpointConfig, 'model' | 'customModel'>>
  submittedWorkflowJson?: string
}
