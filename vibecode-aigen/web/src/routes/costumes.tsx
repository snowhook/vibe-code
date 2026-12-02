import { createFileRoute } from '@tanstack/react-router'
import { GalleryPage } from '@/components/gallery/GalleryPage'

export const Route = createFileRoute('/costumes')({
  staticData: { title: '服饰库' },
  component: CostumesPage,
})

function CostumesPage() {
  return (
    <GalleryPage
      kind="costume"
      title="服饰库"
      description="现实 + 二次元原生服装与我的服饰条目合并"
    />
  )
}
