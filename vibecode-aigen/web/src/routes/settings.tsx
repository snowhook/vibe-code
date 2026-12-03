import { createFileRoute, Link } from '@tanstack/react-router'
import {
  CheckIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ScanSearchIcon,
  SparklesIcon,
  ZapIcon,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from '@/lib/notifications'
import { probeProvider, probeSummary } from '@/lib/aikit'
import { Field, Section } from '@/components/common/FormSection'
import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { detectComfyUi, PROVIDER_META, TEXT_MODEL_META } from '@/services/aiGenerator'
import { useStudio } from '@/store/studioStore'
import { clearGlobalFolder, globalFolderName, pickGlobalFolder } from '@/lib/projectFolder'
import type { CustomModelPreset, CustomModelProtocol, ImagePassMode, ImageProviderId, ProviderEndpointConfig, TextModelProviderId, VideoModelConfig, VideoProviderId } from '@/types/gallery'
import { VIDEO_META, VIDEO_PROVIDER_IDS, isVideoModelId, videoModelOptions } from '@/lib/videoGen'
import { ComfyConnectionStatus } from '@/components/studio/ComfyConnectionStatus'
import { COMFY_CONNECTION_LABELS } from '@/store/useComfyConnection'

export const Route = createFileRoute('/settings')({
  staticData: { title: 'API 配置' },
  component: SettingsPage,
})

const PROVIDER_ORDER: ImageProviderId[] = ['gemini', 'gpt', 'qwen', 'doubao', 'kling', 'minimax', 'comfyui', 'custom']

function SettingsPage() {
  const [gdir, setGdir] = useState(() => globalFolderName())
  const chooseGlobal = async () => {
    try { const n = await pickGlobalFolder(); if (n) { setGdir(n); toast.success(`下载目录已设为「${n}」`) } }
    catch (e) { const m = String((e as Error)?.message || e); if (!/abort/i.test(m)) toast.error(m) }
  }
  const dropGlobal = async () => { await clearGlobalFolder(); setGdir(''); toast.success('已恢复浏览器默认下载') }
  const { apiConfig, updateApiConfig, updateProviderConfig, comfyConnection } = useStudio()
  const [showKey, setShowKey] = useState(false)
  /** 同一个厂商卡里切换看「图片模型」还是「视频模型」 */
  const [modelKind, setModelKind] = useState<'image' | 'video'>('image')
  const [testingComfy, setTestingComfy] = useState(false)
  const [probeResults, setProbeResults] = useState<Record<string, { text: string; tone: 'ok' | 'bad' | 'warn' }>>({})
  const [liveModels, setLiveModels] = useState<Record<string, { value: string; label: string }[]>>({})
  const [probeBusy, setProbeBusy] = useState('')

  const runProbe = async (target: ImageProviderId, want: 'test' | 'models') => {
    const cfg = apiConfig.providers[target]
    setProbeBusy(`${target}:${want}`)
    try {
      const j = await probeProvider(target, {
        apiKey: cfg.apiKey.trim(),
        baseUrl: cfg.baseUrl.trim(),
        model: cfg.model !== 'custom' ? cfg.model : cfg.customModel || undefined,
        want,
      })
      setProbeResults((s) => ({ ...s, [target]: probeSummary(j) }))
      if (want === 'models') {
        const live = (j.models || []).map((m) => ({ value: m.id, label: m.label ? `${m.label}（${m.id}）` : m.id }))
        // 可灵（以及少数只提供生成接口的厂商）没有 /models 列表接口：退回内置清单，
        // 否则用户点「刷新模型列表」只会拿到一句"上游无列表接口"，以为按钮坏了
        const builtin = PROVIDER_META[target].models
          .filter((m) => m.value !== 'custom')
          .map((m) => ({ value: m.value, label: m.label }))
        const list = live.length ? live : builtin
        setLiveModels((s) => ({ ...s, [target]: list }))
        if (live.length) toast.success(`已拉到 ${live.length} 个模型，填入下方下拉列表`)
        else if (list.length)
          toast.warning(
            `${PROVIDER_META[target].name} 没有公开的「模型列表」接口，已用内置 ${list.length} 个模型顶上（可灵只有创建/查询生成任务接口）；官方出新模型时用下方「添加模型 ID」直接贴`,
            { duration: 8000 }
          )
        else toast.warning(`未拉到模型列表（${j.error || '上游无列表接口'}）——可点「连通测试」单测 Key，或手动填写模型 ID`)
      }
    } catch (e) {
      setProbeResults((s) => ({ ...s, [target]: { text: `✗ ${String((e as Error)?.message ?? e)}`, tone: 'bad' } }))
    } finally {
      setProbeBusy('')
    }
  }

  const pid = apiConfig.activeProvider
  const meta = PROVIDER_META[pid]
  const pCfg = apiConfig.providers[pid]

  const handleDetectComfy = async () => {
    setTestingComfy(true)
    try {
      const found = await detectComfyUi(pCfg.baseUrl, pCfg.apiKey)
      if (!found) {
        toast.error('未找到可用的 ComfyUI（已尝试当前地址、127.0.0.1:8000、127.0.0.1:8188），请确认已启动并检查跨域设置', {
          duration: 10000,
        })
        return
      }
      updateProviderConfig('comfyui', { baseUrl: found.baseUrl })
      toast.success(`已识别：${found.info}（${found.baseUrl}）`)
    } finally {
      setTestingComfy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="系统环境设置"
        actions={
          <Button size="sm" asChild>
            <Link to="/studio">
              <SparklesIcon className="size-4" />
              返回合成台
            </Link>
          </Button>
        }
      />

      {/* 协议切换标签 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        {PROVIDER_ORDER.map((id) => {
          const itemMeta = PROVIDER_META[id]
          const isActive = pid === id
          const hasKey =
            id === 'comfyui'
              ? Boolean(apiConfig.providers.comfyui.baseUrl.trim())
              : id === 'custom'
                ? apiConfig.customModels.length > 0 || Boolean(apiConfig.providers.custom.model.trim())
                : Boolean(apiConfig.providers[id].apiKey.trim())
          return (
            <button
              key={id}
              type="button"
              onClick={() => updateApiConfig({ activeProvider: id })}
              className={`flex items-center justify-between rounded-[2px] border px-3.5 py-2.5 text-left transition-colors ${
                isActive
                  ? 'border-foreground bg-foreground/[0.07] font-semibold'
                  : 'border-border/60 bg-card hover:bg-muted/40'
              }`}
            >
              <span className="min-w-0"><span className="block truncate text-sm">{itemMeta.name}</span><span className="block text-xs font-normal text-muted-foreground">{id === 'comfyui' ? COMFY_CONNECTION_LABELS[comfyConnection.status] : hasKey ? '已配置' : '未配置 Key'}</span></span>
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full ${
                  id === 'comfyui' && comfyConnection.status === 'connected' ? 'bg-emerald-500' : hasKey ? 'bg-amber-500' : 'bg-muted-foreground/30'
                }`}
                title={id === 'comfyui' ? COMFY_CONNECTION_LABELS[comfyConnection.status] : hasKey ? '已配置，尚未检测' : '未配置 Key'}
              />
            </button>
          )
        })}
      </div>

      {pid === 'comfyui' && <ComfyConnectionStatus />}

      {/* 当前厂商连接配置（custom 槽换成「自定义新增模型」管理器） */}
      {pid === 'custom' ? (
        <CustomModelsSection />
      ) : (
      <>
      <Section
        title={`${meta.name} 连接配置`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {pid === 'comfyui' && (
              <Button variant="outline" size="sm" onClick={handleDetectComfy} disabled={testingComfy}>
                <ScanSearchIcon className="size-3.5" />
                自动识别
              </Button>
            )}
            {pid !== 'comfyui' && (
              <>
                <Button variant="outline" size="sm" disabled={probeBusy === `${pid}:test`} onClick={() => void runProbe(pid, 'test')}>
                  <ZapIcon className="size-3.5" />
                  {probeBusy === `${pid}:test` ? '测试中…' : '连通测试'}
                </Button>
                <Button variant="outline" size="sm" disabled={probeBusy === `${pid}:models`} onClick={() => void runProbe(pid, 'models')}>
                  <RefreshCwIcon className="size-3.5" />
                  {probeBusy === `${pid}:models` ? '拉取中…' : '刷新模型列表'}
                </Button>
              </>
            )}
            {probeResults[pid] && (
              <span
                className={`text-xs ${
                  probeResults[pid].tone === 'ok' ? 'text-emerald-500' : probeResults[pid].tone === 'bad' ? 'text-red-500' : 'text-amber-500'
                }`}
              >
                {probeResults[pid].text}
              </span>
            )}
            <Button variant="ghost" size="sm" asChild>
              <a href={meta.docUrl} target="_blank" rel="noreferrer">
                <ExternalLinkIcon className="size-3.5" />
                文档
              </a>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                updateProviderConfig(pid, {
                  baseUrl: meta.defaultBaseUrl,
                  model: meta.models[0].value,
                })
                toast.success('已恢复默认')
              }}
            >
              <RotateCcwIcon className="size-3.5" />
              重置
            </Button>
          </div>
        }
      >
        <Field
          label={pid === 'comfyui' ? 'ComfyUI 地址 (Base URL)' : 'Base URL'}
          hint={
            pid === 'comfyui'
              ? `本地运行本站时填 /comfy（同源代理，无需改跨域设置）；直连时 ComfyUI 需加启动参数 --enable-cors-header "${typeof window !== 'undefined' ? window.location.origin : '*'}"。Desktop 版默认端口 8000，便携版 8188`
              : undefined
          }
        >
          <Input
            type={pid === 'comfyui' ? 'text' : 'url'}
            value={pCfg.baseUrl}
            onChange={(e) => updateProviderConfig(pid, { baseUrl: e.target.value })}
            placeholder={meta.defaultBaseUrl}
          />
        </Field>

        <Field label={pid === 'comfyui' ? 'API Key（可选，本地留空）' : 'API Key'}>
          <div className="relative">
            <Input
              type={showKey ? 'text' : 'password'}
              value={pCfg.apiKey}
              onChange={(e) => updateProviderConfig(pid, { apiKey: e.target.value })}
              placeholder={
                pid === 'comfyui'
                  ? '本地 ComfyUI 无需填写，远程鉴权可填 Token'
                  : pid === 'qwen'
                    ? '填百炼控制台 API Key（sk-…，按量计费）'
                    : '输入 API Key（仅保存在本地浏览器）'
              }
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showKey ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
            </button>
          </div>
        </Field>

        {pid !== 'comfyui' && VIDEO_PROVIDER_IDS.includes(pid as VideoProviderId) && (
          <Field label="这一类模型" hint="同一家只配一份 API（Key / 地址通用），生图模型和视频模型各自独立挑选">
            <div className="inline-flex rounded-[2px] border p-0.5 text-xs">
              {([['image', '图片模型'], ['video', '视频模型']] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setModelKind(k)}
                  className={`rounded-[2px] px-3 py-1 transition-colors ${
                    modelKind === k ? 'bg-foreground font-semibold text-background' : 'hover:bg-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
        )}

        {pid !== 'comfyui' && modelKind === 'image' && (
          <Field
            label="默认模型 ID"
            hint={(liveModels[pid]?.length ?? 0) > 0 ? `当前有 ${liveModels[pid].length} 个可选模型（服务端拉取或内置清单）` : undefined}
          >
            <Select
              value={pCfg.model}
              onValueChange={(v) => updateProviderConfig(pid, { model: v })}
            >
              <SelectTrigger className="w-full font-mono text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(() => {
                  const opts: { value: string; label: string }[] = []
                  const hiddenIds = pCfg.hiddenModels ?? []
                  // 视频模型（Veo、Seedance…）不进「图片模型」清单，归视频那一栏去管
                  const isVid = (id: string) => VIDEO_PROVIDER_IDS.includes(pid as VideoProviderId) && isVideoModelId(pid as VideoProviderId, id)
                  for (const m of liveModels[pid] || []) if (!hiddenIds.includes(m.value) && !isVid(m.value) && !opts.some((o) => o.value === m.value)) opts.push(m)
                  for (const m of meta.models) if (!hiddenIds.includes(m.value) && !isVid(m.value) && !opts.some((o) => o.value === m.value)) opts.push(m)
                  if (!opts.some((o) => o.value === 'custom')) opts.push({ value: 'custom', label: '✏️ 手动填写模型 ID…' })
                  if (pCfg.model && pCfg.model !== 'custom' && !opts.some((o) => o.value === pCfg.model)) opts.unshift({ value: pCfg.model, label: pCfg.model })
                  return opts.map((m) => (
                    <SelectItem key={m.value} value={m.value} className="font-mono text-xs">
                      {m.label}
                    </SelectItem>
                  ))
                })()}
              </SelectContent>
            </Select>
          </Field>
        )}

        {pid !== 'comfyui' && modelKind === 'image' && pCfg.model === 'custom' && (
          <Field label="自定义模型 ID">
            <Input
              value={pCfg.customModel}
              onChange={(e) => updateProviderConfig(pid, { customModel: e.target.value })}
              placeholder={pid === 'doubao' ? 'ep-2026xxxx 或模型 ID' : '输入模型 ID'}
              className="font-mono text-xs"
            />
          </Field>
        )}

        {pid !== 'comfyui' && modelKind === 'image' && (() => {
          const pool = pCfg.modelPool ?? []
          const hidden = pCfg.hiddenModels ?? []
          const visible = (id: string) => !hidden.includes(id) && !(VIDEO_PROVIDER_IDS.includes(pid as VideoProviderId) && isVideoModelId(pid as VideoProviderId, id))
          const cand: { value: string; label: string }[] = []
          for (const m of liveModels[pid] || []) if (visible(m.value) && !cand.some((o) => o.value === m.value)) cand.push(m)
          for (const m of meta.models) if (m.value !== 'custom' && visible(m.value) && !cand.some((o) => o.value === m.value)) cand.push(m)
          for (const id of pool) if (!cand.some((o) => o.value === id)) cand.push({ value: id, label: id })
          if (pCfg.model && pCfg.model !== 'custom' && !cand.some((o) => o.value === pCfg.model)) cand.unshift({ value: pCfg.model, label: pCfg.model })
          if (pCfg.model === 'custom' && pCfg.customModel.trim() && !cand.some((o) => o.value === pCfg.customModel.trim()))
            cand.unshift({ value: pCfg.customModel.trim(), label: pCfg.customModel.trim() })
          const toggle = (id: string) =>
            updateProviderConfig(pid, { modelPool: pool.includes(id) ? pool.filter((x) => x !== id) : [...pool, id] })
          /** 彻底移除一个模型：出池 + 进隐藏名单，内置模型也不会再从候选里冒出来 */
          const removeModel = (id: string) => {
            const nextPool = pool.filter((x) => x !== id)
            const nextHidden = hidden.includes(id) ? hidden : [...hidden, id]
            const patch: Partial<ProviderEndpointConfig> = { modelPool: nextPool, hiddenModels: nextHidden }
            const wasDefault = pCfg.model === id || (pCfg.model === 'custom' && pCfg.customModel.trim() === id)
            if (wasDefault) {
              if (pCfg.model === 'custom' && pCfg.customModel.trim() === id) {
                patch.customModel = ''
              } else {
                const fallback =
                  nextPool.find((x) => x !== id)
                  ?? cand.map((c) => c.value).find((v) => v !== id && !nextHidden.includes(v))
                  ?? 'custom'
                patch.model = fallback
              }
            }
            updateProviderConfig(pid, patch)
            toast.success(`已移除模型：${id}`)
          }
          const restoreHidden = () => {
            updateProviderConfig(pid, { hiddenModels: [] })
            toast.success(`已恢复 ${hidden.length} 个模型`)
          }
          return (
            <Field
              label="生成台可选模型池"
              hint={
                pool.length
                  ? `已选 ${pool.length} 个——生成台的模型下拉只列这些；点 ☆ 设为默认（生成台初始选中它）。点 × 可从列表里删掉（内置的停用/下线模型也能删）`
                  : '不勾选时，生成台列出该厂商全部内置/拉到的模型；点 ☆ 设为默认。点 × 可删掉已停用的内置模型，删掉的都在「恢复」里，随时能找回来'
              }
            >
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg border bg-muted/30 p-2.5">
                {cand.map((m) => {
                  const inPool = pool.includes(m.value)
                  const isDefault = pCfg.model === m.value || (pCfg.model === 'custom' && pCfg.customModel.trim() === m.value)
                  return (
                    <span
                      key={m.value}
                      className={`flex items-center rounded-[2px] border text-xs font-mono transition-colors ${
                        inPool ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'
                      }`}
                    >
                      <button type="button" onClick={() => toggle(m.value)} className="py-1 pr-1 pl-2.5" title="点击=加入/移出模型池">
                        {m.label}
                      </button>
                      <button
                        type="button"
                        title={isDefault ? '当前默认模型' : '设为默认模型（自动加入模型池）'}
                        onClick={() => {
                          updateProviderConfig(pid, { model: m.value, ...(inPool ? {} : { modelPool: [...pool, m.value] }) })
                          toast.success(`已设为默认：${m.label}`)
                        }}
                        className={`px-1.5 py-1 ${isDefault ? '' : 'opacity-50 hover:opacity-100'}`}
                      >
                        {isDefault ? '⭐' : '☆'}
                      </button>
                      <button
                        type="button"
                        title="从列表移除（内置模型也能删）"
                        onClick={() => removeModel(m.value)}
                        className="px-1.5 py-1 text-muted-foreground hover:text-destructive"
                      >
                        ×
                      </button>
                    </span>
                  )
                })}
                {!cand.length && <span className="text-xs text-muted-foreground">暂无候选：先「刷新模型列表」或在上方填模型 ID</span>}
              </div>
              {hidden.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span>已删除 {hidden.length} 个：{hidden.join('、')}</span>
                  <button type="button" onClick={restoreHidden} className="rounded-[2px] border px-1.5 py-0.5 hover:text-foreground">
                    恢复全部
                  </button>
                </div>
              )}
              <AddModelIdRow
                provider={pid}
                onAdd={(ids) => {
                  const fresh = ids.filter((id) => !pool.includes(id))
                  if (!fresh.length) {
                    toast.error('这些模型 ID 已经在列表里了')
                    return
                  }
                  updateProviderConfig(pid, { modelPool: [...pool, ...fresh] })
                  toast.success(`已添加 ${fresh.length} 个模型 ID${fresh.length < ids.length ? `（${ids.length - fresh.length} 个重复已跳过）` : ''}`)
                }}
              />
            </Field>
          )
        })()}

        {pid !== 'comfyui' && modelKind === 'video' && VIDEO_PROVIDER_IDS.includes(pid as VideoProviderId) && (
          <VideoModelField provider={pid as VideoProviderId} />
        )}
      </Section>

      {pid === 'comfyui' && (
        <p className="text-sm text-muted-foreground">模型由工作流决定。请返回合成台导入工作流，并设置人像、服装和姿势节点。</p>
      )}
      </>
      )}

      {pid !== 'comfyui' && (
        <TextModelSection />
      )}

      {/* 下载目录（全局默认） */}
      <Section title="图片下载目录" desc="挑一次，之后全站「下载」直接写进这个文件夹（不再堆进系统「下载」目录）。项目栏里还能给单个项目单独指定，优先用项目的。">
        <Field label="全局默认目录">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs">
              {gdir ? <>当前：<b className="font-medium">{gdir}</b></> : <span className="text-muted-foreground">未设置（走浏览器默认下载）</span>}
            </span>
            <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => void chooseGlobal()}>选择文件夹</Button>
            {gdir && <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-destructive" onClick={() => void dropGlobal()}>清除</Button>}
          </div>
        </Field>
        <Field label="说明">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            仅 Chrome / Edge 桌面版支持（File System Access API）；Firefox / Safari / 手机端会自动退回默认下载。
            文件夹句柄存在浏览器里，重启后第一次写入会再弹一次授权，点「允许」即可。
          </p>
        </Field>
      </Section>

      {/* 全局传输设置 */}
      {pid !== 'comfyui' && (
        <Section title="全局请求选项">
          <Field label="参考图传参方式">
            <Select
              value={apiConfig.imagePassMode}
              onValueChange={(v) => updateApiConfig({ imagePassMode: v as ImagePassMode })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="url">传递图片 URL（免上传文件，推荐）</SelectItem>
                <SelectItem value="base64">转 Base64 编码传输</SelectItem>
              </SelectContent>
            </Select>
          </Field>

          <Field
            label="服务端 CORS 代理 (/api/proxy)"
            hint="对千问百炼(dashscope)、豆包(火山)、MiniMax 国内站：无论开关状态都强制走服务器代理（它们不支持浏览器跨域直连，直连必报 Failed to fetch）；此开关只影响 Gemini/GPT/自定义端点。代理仅支持白名单域名"
          >
            <div className="flex h-9 items-center justify-between rounded-[2px] border bg-background px-3">
              <span className="text-xs text-muted-foreground">
                {apiConfig.useProxy ? '已启用（解决跨域限制）' : '已关闭（浏览器直连）'}
              </span>
              <Switch
                checked={apiConfig.useProxy}
                onCheckedChange={(v) => updateApiConfig({ useProxy: v })}
              />
            </div>
          </Field>
        </Section>
      )}

      <div className="flex justify-end">
        <Button size="sm" onClick={() => toast.success('配置已保存')}>
          <CheckIcon className="size-4" />
          保存配置
        </Button>
      </div>
    </>
  )
}

/** 归一化：只留字母数字和汉字，用来把「Kling image 3.0」「可灵 图片3.0」这类叫法折成同一个键 */
const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')

const TEXT_PROVIDERS: TextModelProviderId[] = ['qwen', 'deepseek', 'google', 'minimax']

/** 某厂商卡里的「视频模型」字段：内置清单 + 自己加的 + 可删（删了记进 hidden），⭐=当前用哪个 */
function VideoModelField({ provider }: { provider: VideoProviderId }) {
  const { apiConfig, updateApiConfig } = useStudio()
  const vm = apiConfig.videoModel
  const cur = vm[provider] || { model: '' }
  const [busy, setBusy] = useState(false)
  const meta = VIDEO_META[provider]
  const list = videoModelOptions(provider, cur)
  const patch = (p: Partial<VideoModelConfig>) =>
    updateApiConfig({ videoModel: { ...vm, [provider]: { ...cur, ...p }, active: provider } })

  const remove = (id: string) => {
    const nextHidden = (cur.hidden ?? []).includes(id) ? cur.hidden ?? [] : [...(cur.hidden ?? []), id]
    const nextPool = (cur.pool ?? []).filter((x) => x !== id)
    const rest = list.filter((x) => x !== id && !nextHidden.includes(x))
    patch({ hidden: nextHidden, pool: nextPool, ...(cur.model === id ? { model: rest[0] ?? '' } : {}) })
    toast.success(`已移除视频模型：${id}`)
  }

  /** 从厂商的「模型清单」里挑出视频那几个（拉不到就直说，别装作成功） */
  const refresh = async () => {
    const cfg = apiConfig.providers[provider]
    setBusy(true)
    try {
      const j = await probeProvider(provider, {
        apiKey: (cfg?.apiKey || '').trim(),
        baseUrl: (cfg?.baseUrl || '').trim(),
        want: 'models',
      })
      const ids = (j.models || []).map((m) => String(m.id || '').replace(/^models\//, '')).filter(Boolean)
      const vid = ids.filter((id) => isVideoModelId(provider, id))
      if (!vid.length) {
        const why = ids.length
          ? `返回的 ${ids.length} 个模型里没有视频模型`
          : j.error || '这家没有公开的模型清单接口'
        toast.error(`无法自动刷新清单：${why}。请用下方输入框手工添加模型 ID`, { duration: 8000 })
        return
      }
      const nextPool = [...new Set([...(cur.pool ?? []), ...vid])]
      const nextHidden = (cur.hidden ?? []).filter((x) => !vid.includes(x))
      patch({ pool: nextPool, hidden: nextHidden, ...(cur.model ? {} : { model: vid[0] }) })
      toast.success(`已拉到 ${vid.length} 个视频模型（清单共 ${ids.length} 个）`, { duration: 6000 })
    } catch (e) {
      toast.error(`无法自动刷新清单：${String((e as Error)?.message ?? e)}。请手工添加模型 ID`, { duration: 8000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Field
      label="视频模型"
      hint={`${meta.hint}；⭐=当前用这个（综合画布「生成视频」就调它），×=从列表删掉，下面可自己加模型 ID`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={busy} onClick={() => void refresh()}>
          <RefreshCwIcon className={`size-3.5 ${busy ? 'animate-spin' : ''}`} />
          {busy ? '拉取中…' : '刷新模型清单'}
        </Button>
        <span className="text-[11px] text-muted-foreground">
          从「{meta.name}」的模型清单里自动挑出视频模型；拉不到就手工加
        </span>
      </div>
      <div className="flex max-h-40 flex-wrap items-center gap-1.5 overflow-y-auto rounded-lg border bg-muted/30 p-2.5">
        {list.map((id) => {
          const isDefault = (cur.model || '') === id || (!cur.model && list[0] === id)
          return (
            <span
              key={id}
              className={`flex items-center rounded-[2px] border text-xs font-mono transition-colors ${
                isDefault ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'
              }`}
            >
              <button type="button" className="py-1 pr-1 pl-2.5" title="点一下＝用这个视频模型" onClick={() => patch({ model: id })}>
                {id}
              </button>
              <span className="px-1.5 py-1">{isDefault ? '⭐' : ''}</span>
              <button type="button" title="从列表删掉（内置的也能删）" onClick={() => remove(id)} className="px-1.5 py-1 text-muted-foreground hover:text-destructive">
                ×
              </button>
            </span>
          )
        })}
        {!list.length && <span className="text-xs text-muted-foreground">还没模型：下面加一个视频模型 ID</span>}
      </div>
      <AddModelIdRow
        onAdd={(ids) => {
          const fresh = ids.filter((id) => !list.includes(id))
          if (!fresh.length) {
            toast.error('这些视频模型 ID 已经在列表里了')
            return
          }
          const nextHidden = (cur.hidden ?? []).filter((x) => !fresh.includes(x))
          const nextPool = [...(cur.pool ?? []), ...fresh.filter((id) => !(cur.pool ?? []).includes(id))]
          patch({ pool: nextPool, hidden: nextHidden, ...(cur.model ? {} : { model: fresh[0] }) })
          toast.success(`已添加 ${fresh.length} 个视频模型`)
        }}
      />
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Key 与地址沿用本卡上方（{apiConfig.providers[provider]?.baseUrl || meta.defaultBase}）；按秒/按条计费，出片后先下载，厂商链接一般 24 小时后失效。
      </p>
    </Field>
  )
}

/** 「AI 出提示词」用的文本模型配置：千问 / DeepSeek / Google 三家预设，用户自己填 Key。 */
function TextModelSection() {
  const { apiConfig, setTextModelActive, updateTextModelEntry } = useStudio()
  const tm = apiConfig.textModel
  const pid = tm.active
  const cfg = tm[pid]
  const meta = TEXT_MODEL_META[pid]
  const [show, setShow] = useState(false)
  const filled = (p: TextModelProviderId) =>
    p === 'qwen'
      ? Boolean(tm.qwen.apiKey.trim() || apiConfig.providers.qwen.apiKey.trim())
      : Boolean(tm[p].apiKey.trim())

  return (
    <Section
      title="AI 出提示词 · 文本模型"
      actions={<span className="text-xs text-muted-foreground">合成台「AI 出提示词」使用，与生图通道独立</span>}
    >
      <Field label="使用哪个文本模型" hint="三选一；换厂商就填对应的 Key，不影响生图用的那个厂商">
        <div className="grid grid-cols-3 gap-2">
          {TEXT_PROVIDERS.map((p) => {
            const on = pid === p
            return (
              <button
                key={p}
                type="button"
                onClick={() => setTextModelActive(p)}
                className={`flex items-center justify-between rounded-[2px] border px-3 py-2 text-left transition-colors ${
                  on ? 'border-foreground bg-foreground/[0.07] font-semibold' : 'border-border/60 bg-card hover:bg-muted/40'
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm">{TEXT_MODEL_META[p].name}</span>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {filled(p) ? '已配置' : '未配置 Key'}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${filled(p) ? 'bg-amber-500' : 'bg-muted-foreground/30'}`}
                />
              </button>
            )
          })}
        </div>
      </Field>

      <Field
        label="Base URL"
        hint={`默认 ${meta.baseUrl}；可填到 /v1、/openai、/compatible-mode/v1，也可直接填完整的 …/chat/completions`}
      >
        <Input
          value={cfg.baseUrl}
          placeholder={meta.baseUrl}
          onChange={(e) => updateTextModelEntry(pid, { baseUrl: e.target.value })}
        />
      </Field>

      <Field
        label="API Key"
        hint={pid === 'qwen' ? '留空则沿用上方「阿里云百炼」生图通道的 Key' : `在 ${meta.name} 控制台创建 API Key 后填这里`}
      >
        <div className="flex gap-2">
          <Input
            type={show ? 'text' : 'password'}
            value={cfg.apiKey}
            placeholder={pid === 'qwen' ? '留空则用生图通道的 Key' : 'sk-…'}
            onChange={(e) => updateTextModelEntry(pid, { apiKey: e.target.value })}
          />
          <Button type="button" variant="outline" size="icon" onClick={() => setShow((v) => !v)} aria-label={show ? '隐藏 Key' : '显示 Key'}>
            {show ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
          </Button>
        </div>
      </Field>

      <Field label="模型 ID" hint="可直接手输；留空用该厂商默认模型">
        <Input
          list={`aigen-text-models-${pid}`}
          value={cfg.model}
          placeholder={meta.models[0]}
          onChange={(e) => updateTextModelEntry(pid, { model: e.target.value })}
        />
        <datalist id={`aigen-text-models-${pid}`}>
          {meta.models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
    </Section>
  )
}

/**
 * 用户嘴里的叫法 → 可灵真实 model_name。
 * 官方 ID 是 kling-v3 / kling-v2-1 这种，界面上人常写成「Kling image 3.0」，直接当 ID 提交会被拒
 * （报 code 1201 model not found）。这里只做「同一个意思」的映射，不做模糊猜模型。
 */
const KLING_MODEL_ALIASES: Record<string, string> = {
  // 图片 4.0 → kling-4.0（新式 /image-generation/kling-4.0，资源包常只覆盖这一代）
  '4': 'kling-4.0',
  '40': 'kling-4.0',
  v4: 'kling-4.0',
  image4: 'kling-4.0',
  image40: 'kling-4.0',
  kling4: 'kling-4.0',
  kling40: 'kling-4.0',
  klingv4: 'kling-4.0',
  klingimage4: 'kling-4.0',
  klingimage40: 'kling-4.0',
  kling图片4: 'kling-4.0',
  kling图片40: 'kling-4.0',
  '可灵图片4': 'kling-4.0',
  '可灵图片40': 'kling-4.0',
  '图片4': 'kling-4.0',
  '图片40': 'kling-4.0',
  // 图片 3.0 → kling-v3
  v3: 'kling-v3',
  '3': 'kling-v3',
  '30': 'kling-v3',
  image3: 'kling-v3',
  image30: 'kling-v3',
  kling3: 'kling-v3',
  kling30: 'kling-v3',
  klingv3: 'kling-v3',
  klingimage3: 'kling-v3',
  klingimage30: 'kling-v3',
  kling图片3: 'kling-v3',
  kling图片30: 'kling-v3',
  '可灵图片3': 'kling-v3',
  '可灵图片30': 'kling-v3',
  '图片3': 'kling-v3',
  '图片30': 'kling-v3',
  // Omni（多图参考 / 组图）→ kling-v3-omni
  omni: 'kling-v3-omni',
  klingomni: 'kling-v3-omni',
  klingv3omni: 'kling-v3-omni',
  image30omni: 'kling-v3-omni',
  klingimage30omni: 'kling-v3-omni',
  o1: 'kling-image-o1',
  klingo1: 'kling-image-o1',
  imageo1: 'kling-image-o1',
  klingimageo1: 'kling-image-o1',
  // 2.x / 1.x
  2: 'kling-v2',
  v2: 'kling-v2',
  kling2: 'kling-v2',
  klingv2: 'kling-v2',
  image2: 'kling-v2',
  '21': 'kling-v2-1',
  v21: 'kling-v2-1',
  kling21: 'kling-v2-1',
  klingv21: 'kling-v2-1',
  image21: 'kling-v2-1',
  klingimage21: 'kling-v2-1',
  '图片21': 'kling-v2-1',
  '可灵图片21': 'kling-v2-1',
  1: 'kling-v1',
  v1: 'kling-v1',
  kling1: 'kling-v1',
  klingv1: 'kling-v1',
  '15': 'kling-v1-5',
  v15: 'kling-v1-5',
  kling15: 'kling-v1-5',
  klingv15: 'kling-v1-5',
  '16': 'kling-v1-5',
  v16: 'kling-v1-5',
  kling16: 'kling-v1-5',
  klingv16: 'kling-v1-5',
}

/** 查别名：容忍把 kling 拼成 klin/klingg/可灵 之类的写法 */
function klingAlias(token: string): string | undefined {
  const key = normKey(token)
  const direct = KLING_MODEL_ALIASES[key]
  if (direct) return direct
  const stripped = key.replace(/^(klingg?|klin|可灵)+/, '')
  return stripped && stripped !== key ? KLING_MODEL_ALIASES[stripped] : undefined
}

/**
 * 手动批量添加模型 ID：内置模型表赶不上官方更新节奏时用。
 * 分隔符只认 换行 / 逗号 / 分号 / 顿号 / 竖线，**空格不算分隔符**——模型 ID 里可能带空格，
 * 把「Kling image 3.0」按空格切成三段只会加进去三个不存在的模型。
 */
function AddModelIdRow({ onAdd, provider }: { onAdd: (ids: string[]) => void; provider?: ImageProviderId }) {
  const [draft, setDraft] = useState('')
  const items = (() => {
    const raw = draft
      .split(/[\n,，;；、|]+/)
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
    const mapped = raw.map((token) => {
      const hit = provider === 'kling' ? klingAlias(token) : undefined
      return { raw: token, id: hit ?? token, renamed: Boolean(hit) && hit !== token }
    })
    // 单个 token 且带空格、又不在别名表里 → 提示这是模型名不是 ID
    const seen = new Set<string>()
    return { entries: mapped.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true))), renamed: mapped.filter((e) => e.renamed) }
  })()
  const submit = () => {
    const ids = items.entries.map((e) => e.id)
    if (!ids.length) {
      toast.error('先填模型 ID')
      return
    }
    onAdd(ids)
    if (items.renamed.length) {
      toast.success(
        `已按官方 ID 改写：${items.renamed.map((e) => `${e.raw} → ${e.id}`).join('，')}`,
        { duration: 6000 }
      )
    }
    setDraft('')
  }
  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          }}
          placeholder="添加模型 ID，多个用逗号 / 换行分隔"
          className="bg-background font-mono text-xs"
        />
        <Button size="sm" variant="outline" onClick={submit}>
          添加
        </Button>
      </div>
      {/* 把解析结果显式画出来：切了几个、哪个被改写，一眼可见，不用靠猜 */}
      {draft.trim() ? (
        <div className="space-y-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-muted-foreground">识别到 {items.entries.length} 个：</span>
            {items.entries.map((e) =>
              e.renamed ? (
                <span key={e.id} className="rounded-sm bg-emerald-500/15 px-1.5 py-0.5 font-mono text-emerald-600 dark:text-emerald-400">
                  {e.raw} → {e.id}
                </span>
              ) : (
                <span key={e.id} className="rounded-sm bg-muted px-1.5 py-0.5 font-mono">
                  {e.id}
                </span>
              )
            )}
          </div>
          {items.entries.some((e) => /\s/.test(e.id)) && (
            <p className="text-amber-600 dark:text-amber-400">
              「{items.entries.find((e) => /\s/.test(e.id))?.id}」里有空格，看着像模型名字而不是 ID；实际 ID 形如 kling-v3 / kling-v2-1
            </p>
          )}
        </div>
      ) : (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          多个 ID 用逗号或换行分隔（空格不再当作分隔符，避免把模型名切成几段）；加进来的 ID 会出现在上面的候选里，点一下即纳入模型池。
        </p>
      )}
    </div>
  )
}

const PROTOCOL_LABELS: Record<CustomModelProtocol, string> = {
  'openai-chat': 'OpenAI Chat 兼容（/chat/completions + modalities 出图）',
  'openai-images': 'OpenAI Images 兼容（/images/generations）',
  gemini: 'Gemini 原生（:generateContent）',
}

/** 自定义新增模型：登记任意 OpenAI / Gemini 兼容出图端点 */
function CustomModelsSection() {
  const { apiConfig, updateApiConfig, updateProviderConfig } = useStudio()
  const [draft, setDraft] = useState<{ name: string; protocol: CustomModelProtocol; baseUrl: string; apiKey: string; model: string }>({
    name: '',
    protocol: 'openai-chat',
    baseUrl: '',
    apiKey: '',
    model: '',
  })
  const [draftProbe, setDraftProbe] = useState<{ text: string; tone: 'ok' | 'bad' | 'warn' } | null>(null)
  const [draftModels, setDraftModels] = useState<{ value: string; label: string }[]>([])
  const [draftBusy, setDraftBusy] = useState(false)

  const testDraft = async () => {
    if (!draft.baseUrl.trim()) {
      toast.error('先填 Base URL')
      return
    }
    setDraftBusy(true)
    setDraftModels([])
    setDraftProbe(null)
    try {
      const j = await probeProvider(draft.protocol === 'gemini' ? 'gemini' : 'gpt', {
        apiKey: draft.apiKey.trim(),
        baseUrl: draft.baseUrl.trim(),
        model: draft.model.trim() || undefined,
        want: 'models',
      })
      const sum = probeSummary(j)
      const list = (j.models || []).map((m) => ({ value: m.id, label: m.label ? `${m.label}（${m.id}）` : m.id }))
      setDraftModels(list)
      setDraftProbe(list.length ? { text: `${sum.text}，点下方胶囊选用`, tone: sum.tone } : { text: `${sum.text}（无列表接口，仍可手动填模型 ID）`, tone: sum.tone })
    } catch (e) {
      setDraftProbe({ text: `✗ ${String((e as Error)?.message ?? e)}`, tone: 'bad' })
    } finally {
      setDraftBusy(false)
    }
  }
  const active = apiConfig.providers.custom

  const addModel = () => {
    if (!draft.name.trim() || !draft.baseUrl.trim() || !draft.model.trim()) {
      toast.error('请填写 名称 / Base URL / 模型 ID')
      return
    }
    const preset: CustomModelPreset = {
      id: `cust-${Date.now().toString(36)}`,
      name: draft.name.trim(),
      protocol: draft.protocol,
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      model: draft.model.trim(),
    }
    updateApiConfig({ customModels: [...apiConfig.customModels, preset] })
    updateProviderConfig('custom', { baseUrl: preset.baseUrl, apiKey: preset.apiKey, model: preset.model, protocol: preset.protocol })
    setDraft({ name: '', protocol: draft.protocol, baseUrl: '', apiKey: '', model: '' })
    toast.success(`已添加「${preset.name}」并设为当前使用`)
  }

  return (
    <>
      <Section title="当前使用的自定义模型">
        {active.model ? (
          <div className="rounded-[2px] bg-background p-3 text-sm">
            <span className="font-mono text-xs">{active.protocol || 'openai-chat'} · {active.model}</span>
            <div className="mt-1 truncate text-xs text-muted-foreground">{active.baseUrl}</div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">尚未选择。从下方列表点「使用」，或先添加一个模型。</p>
        )}
        {apiConfig.customModels.length > 0 && (
          <div className="space-y-2">
            {apiConfig.customModels.map((m) => {
              const isActive = active.baseUrl === m.baseUrl && active.model === m.model
              return (
                <div key={m.id} className={`flex items-center justify-between gap-2 rounded-[2px] border px-3 py-2 ${isActive ? 'border-primary bg-primary/6' : 'border-border/60 bg-card'}`}>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{m.name} <span className="ml-1 font-mono text-[11px] text-muted-foreground">{m.model}</span></div>
                    <div className="truncate text-xs text-muted-foreground">{PROTOCOL_LABELS[m.protocol]} · {m.baseUrl}{m.apiKey ? '' : ' ·（未填 Key）'}</div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    {!isActive && (
                      <Button variant="outline" size="sm" onClick={() => { updateProviderConfig('custom', { baseUrl: m.baseUrl, apiKey: m.apiKey, model: m.model, protocol: m.protocol }); toast.success(`已切换为「${m.name}」`) }}>使用</Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => updateApiConfig({ customModels: apiConfig.customModels.filter((x) => x.id !== m.id) })}>删除</Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Section>

      <Section title="新增自定义模型">
        <Field label="显示名称">
          <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="例如：GPT中转 / 即梦API / 内网SD" />
        </Field>
        <Field label="调用协议" hint="按所选服务的 API 形状选择；不确定时先试 OpenAI Chat 兼容">
          <Select value={draft.protocol} onValueChange={(v) => setDraft({ ...draft, protocol: v as CustomModelProtocol })}>
            <SelectTrigger className="w-full text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(PROTOCOL_LABELS) as CustomModelProtocol[]).map((p) => (
                <SelectItem key={p} value={p} className="text-xs">{PROTOCOL_LABELS[p]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Base URL" hint="填到 /v1 或直接填完整服务根地址">
          <Input value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} placeholder="https://api.example.com/v1" className="font-mono text-xs" />
        </Field>
        <Field label="API Key">
          <Input value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} placeholder="sk-…" className="font-mono text-xs" />
        </Field>
        <Field label="模型 ID">
          <Input value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="例如：gpt-image-1 / nano-banana / sd-xl" className="font-mono text-xs" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void testDraft()} disabled={draftBusy}>
            <ZapIcon className="size-3.5" />
            {draftBusy ? '检测中…' : '连通测试 + 拉取模型列表'}
          </Button>
          {draftProbe && (
            <span className={`text-xs ${draftProbe.tone === 'ok' ? 'text-emerald-500' : draftProbe.tone === 'bad' ? 'text-red-500' : 'text-amber-500'}`}>{draftProbe.text}</span>
          )}
        </div>
        {draftModels.length > 0 && (
          <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-[2px] border border-border/60 bg-muted/30 p-2">
            <div className="flex flex-wrap gap-1.5">
              {draftModels.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, model: m.value })}
                  className={`rounded-[2px] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    draft.model === m.value ? 'border-primary bg-primary text-primary-foreground' : 'border-border/60 bg-background hover:border-primary/60'
                  }`}
                >
                  {m.value}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex justify-end">
          <Button size="sm" onClick={addModel}>➕ 添加并使用</Button>
        </div>
      </Section>
    </>
  )
}
