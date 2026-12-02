import { createFileRoute } from '@tanstack/react-router'
import { ExpressionLibrary } from '@/components/expressions/ExpressionLibrary'

export const Route = createFileRoute('/expressions')({
  staticData: { title: '表情库' },
  component: ExpressionLibrary,
})
