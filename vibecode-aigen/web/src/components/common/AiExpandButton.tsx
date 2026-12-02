/// 通用「AI 扩写」按钮：把输入框里的草稿交给设置页选的文本模型扩写，再回调写回。
import { useState } from 'react'
import { LoaderIcon, SparklesIcon } from 'lucide-react'

import { toast } from '@/lib/notifications'
import { expandPromptText, type PromptExpandKind } from '@/services/aiGenerator'
import { useStudio } from '@/store/studioStore'

export function AiExpandButton({ value, kind = 'general', onDone, label = 'AI 扩写', className = '' }: {
  value: string
  kind?: PromptExpandKind
  onDone: (next: string) => void
  label?: string
  className?: string
}) {
  const { apiConfig } = useStudio()
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (!value.trim()) return toast.error('先写一点内容，再让 AI 扩写')
    setBusy(true)
    try {
      const next = await expandPromptText(value, apiConfig, kind)
      onDone(next)
      toast.success('已扩写，可再手动改')
    } catch (e) {
      toast.error(String((e as Error)?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={busy}
      title="用设置页「文本模型」里配的厂商，把这段草稿扩写得更具体（不改你写的颜色/款式）"
      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[2px] border border-input px-2 text-[11px] text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground disabled:opacity-50 ${className}`}
    >
      {busy ? <LoaderIcon className="size-3 animate-spin" /> : <SparklesIcon className="size-3" />}
      {busy ? '扩写中…' : label}
    </button>
  )
}
