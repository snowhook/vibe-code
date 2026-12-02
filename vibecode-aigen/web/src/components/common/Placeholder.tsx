import { ConstructionIcon } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { PageHeader } from '@/components/common/PageHeader'

export function Placeholder({ title, description }: { title: string; description: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState
        icon={ConstructionIcon}
        title="功能位已预留"
        description={`${description} —— 按规划先放一放，菜单占位，二期动工。`}
      />
    </>
  )
}
