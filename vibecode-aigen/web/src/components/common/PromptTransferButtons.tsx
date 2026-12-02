/// 提示词输入框旁的「去生成提示词 / 粘贴已生成提示词」按钮组。
/// 「去」跳结构化生成台（要点拼句 + AI 扩写都在那边）；「粘贴」取它最近一次 AI 扩写的结果。
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ClipboardPasteIcon, SparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { readGeneratedPrompt } from '@/lib/promptBridge'

export function PromptTransferButtons({
  onPaste,
  className,
  compact = true,
}: {
  /** 把最近生成的提示词写进当前输入框（一般是 setState）。 */
  onPaste: (text: string) => void
  className?: string
  compact?: boolean
}) {
  const [has, setHas] = useState(() => Boolean(readGeneratedPrompt()))

  // 另一个标签页生成完提示词后回到本页，按钮要立刻变为可用
  useEffect(() => {
    const sync = () => setHas(Boolean(readGeneratedPrompt()))
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])

  const size = compact ? 'h-7 px-2 text-[11px]' : ''

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <Button size="sm" variant="outline" className={cn('gap-1', size)} asChild title="去结构化生成台：勾要素 + 让 AI 写一段详细提示词">
        <Link to="/custom-studio">
          <SparklesIcon className="size-3" />
          去生成提示词
        </Link>
      </Button>
      <Button
        size="sm"
        variant="outline"
        className={cn('gap-1', size)}
        disabled={!has}
        title={has ? '把结构化生成台最近一次 AI 扩写的提示词粘到这里（会覆盖当前内容）' : '还没有生成过提示词：先点左边去生成'}
        onClick={() => {
          const g = readGeneratedPrompt()
          if (!g) {
            toast.warning('还没有可粘贴的提示词，先去生成')
            return
          }
          onPaste(g.text)
          toast.success('已粘贴最近生成的提示词')
        }}
      >
        <ClipboardPasteIcon className="size-3" />
        粘贴已生成提示词
      </Button>
    </div>
  )
}