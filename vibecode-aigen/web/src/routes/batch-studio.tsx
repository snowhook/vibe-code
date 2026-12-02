import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { EraserIcon, LayersIcon, ListTreeIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from '@/lib/notifications'
import { clearBatchState, loadBatchSlice, saveBatchSlice } from '@/lib/batchState'
import { ModelCompare } from '@/components/batch/ModelCompare'
import { MultiPrompt } from '@/components/batch/MultiPrompt'

export const Route = createFileRoute('/batch-studio')({
  staticData: { title: 'AI图批量生成台' },
  component: BatchStudio,
})

function BatchStudio() {
  const [init] = useState(() => loadBatchSlice<{ tab: 'compare' | 'multi' }>('tab', { tab: 'compare' }))
  const [tab, setTab] = useState<'compare' | 'multi'>(init.tab === 'multi' ? 'multi' : 'compare')
  useEffect(() => { saveBatchSlice('tab', { tab }) }, [tab])
  // 一键清空：清掉持久化快照后 bump key 强制两个子组件 remount，回到空默认（图片+提示词+勾选全清）
  const [resetKey, setResetKey] = useState(0)
  const clearAll = () => {
    clearBatchState()
    setResetKey((k) => k + 1)
    toast.success('已清空工作区')
  }
  const tabs = [
    { id: 'compare' as const, label: '多模型对比生成', icon: LayersIcon },
    { id: 'multi' as const, label: '多提示词连续生成', icon: ListTreeIcon },
  ]
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="AI图批量生成台"
        description="多模型对比 / 多提示词连续，小并发批量出图；结果先展示，手动勾选后才存入图片生成记录。"
        actions={
          <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={clearAll} title="清空两个子模块的全部图片、提示词与勾选">
            <EraserIcon className="size-3.5" />
            清空工作区
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors',
              tab === t.id ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-transparent hover:bg-muted',
            )}
          >
            <t.icon className="size-3.5" /> {t.label}
          </button>
        ))}
      </div>
      {/* 两个子模块都保持挂载，切换 Tab 不丢已生成的结果；resetKey 变化时 remount 实现一键清空 */}
      <div className={cn(tab !== 'compare' && 'hidden')}><ModelCompare key={`c${resetKey}`} /></div>
      <div className={cn(tab !== 'multi' && 'hidden')}><MultiPrompt key={`m${resetKey}`} /></div>
    </div>
  )
}