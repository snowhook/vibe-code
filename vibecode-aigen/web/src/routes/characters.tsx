import { createFileRoute } from '@tanstack/react-router'
import { GalleryPage } from '@/components/gallery/GalleryPage'

export const Route = createFileRoute('/characters')({
  staticData: { title: '人物库' },
  component: CharactersPage,
})

function CharactersPage() {
  return (
    <GalleryPage
      kind="portrait"
      title="人物库"
      description="原生人像 + 我的上传，统一标签/归档口径"
    />
  )
}
