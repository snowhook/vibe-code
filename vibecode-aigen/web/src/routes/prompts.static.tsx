import { createFileRoute } from '@tanstack/react-router'
import { PromptLibrary } from '@/components/prompts/PromptLibrary'

export const Route = createFileRoute('/prompts/static')({
  staticData: { title: '提示词案例库' },
  validateSearch: (s: Record<string, unknown>): { cat?: string } => ({
    cat: typeof s.cat === 'string' && s.cat ? s.cat : undefined,
  }),
  component: StaticPrompts,
})

function StaticPrompts() {
  const { cat } = Route.useSearch()
  return <PromptLibrary type="static" initialCat={cat} />
}