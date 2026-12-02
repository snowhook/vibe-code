import { createFileRoute, redirect } from '@tanstack/react-router'

/** 旧路由兼容：/portraits → /characters */
export const Route = createFileRoute('/portraits')({
  beforeLoad: () => {
    throw redirect({ to: '/characters', replace: true })
  },
})
