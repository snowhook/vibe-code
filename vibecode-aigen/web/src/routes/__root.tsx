import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { useEffect } from 'react'
import { AppHeader } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { ShellV2 } from '@/components/skin/ShellV2'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppErrorBoundary } from '@/components/common/AppErrorBoundary'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
})

/** v2「色卡簿」是默认皮肤。留一个逃生口：?skin=v1 回到旧外壳（旧版页面也仍可访问）。 */
const SKIN_V2 =
  typeof location === 'undefined' ||
  new URLSearchParams(location.search).get('skin') !== 'v1'

function SkinMark() {
  useEffect(() => {
    document.documentElement.dataset.skin = 'v2'
    // 色卡簿是纸白系统：强制亮色，避免 v1 深色主题的半透明卡片压在纸底上发灰
    document.documentElement.classList.remove('dark')
    document.documentElement.style.colorScheme = 'light'
    return () => {
      delete document.documentElement.dataset.skin
    }
  }, [])
  return null
}

function RootLayout() {
  if (SKIN_V2) {
    return (
      <TooltipProvider>
        <SkinMark />
        <ShellV2>
          <AppErrorBoundary>
            <Outlet />
          </AppErrorBoundary>
        </ShellV2>
        <Toaster />
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <AppHeader />
          <main className="@container/main flex min-w-0 flex-1 flex-col px-4 pt-4 pb-10 sm:px-6 md:px-8">
            <div className="mx-auto flex min-w-0 w-full max-w-7xl flex-1 flex-col gap-4 md:gap-6">
              <AppErrorBoundary>
              <Outlet />
            </AppErrorBoundary>
            </div>
          </main>
        </SidebarInset>
      </SidebarProvider>
      <Toaster />
    </TooltipProvider>
  )
}
