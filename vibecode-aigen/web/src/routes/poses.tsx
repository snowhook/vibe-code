import { createFileRoute } from '@tanstack/react-router'
import { GalleryPage } from '@/components/gallery/GalleryPage'

export const Route = createFileRoute('/poses')({
  staticData: { title: '姿势库' },
  component: PosesPage,
})

function PosesPage() {
  return (
    <GalleryPage
      kind="pose"
      title="姿势库"
      description="原生姿势参考与我的姿势条目合并"
    />
  )
}
