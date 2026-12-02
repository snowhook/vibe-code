/// 全自由生成台：与结构化生成台同内核，固定 free 模式
import { createFileRoute } from '@tanstack/react-router'
import { CustomStudio } from './custom-studio'

export const Route = createFileRoute('/free-studio')({
  staticData: { title: '全自由生成台' },
  component: () => <CustomStudio fixedMode="free" />,
})
