import { useEffect } from 'react'
import { Outlet, createFileRoute, useNavigate, useRouterState } from '@tanstack/react-router'

export const Route = createFileRoute('/prompts')({
  staticData: { title: '提示词案例库' },
  component: PromptsIndex,
})

// /prompts 仅作父路由：命中子路由（/prompts/static）时渲染 Outlet；
// 直接访问 /prompts 时重定向到案例库（菜单已改为按分类，不再有独立总览页）。
function PromptsIndex() {
  const navigate = useNavigate()
  const onChild = useRouterState({ select: (s) => s.matches.some((m) => (m.routeId as string).startsWith('/prompts/')) })
  useEffect(() => {
    if (!onChild) void navigate({ to: '/prompts/static', replace: true })
  }, [onChild, navigate])
  if (onChild) return <Outlet />
  return null
}