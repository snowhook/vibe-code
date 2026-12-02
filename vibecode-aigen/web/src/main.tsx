import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/components/theme/ThemeProvider'
import { CrashPanel } from '@/components/common/AppErrorBoundary'
import { StudioProvider } from '@/store/studioStore'
import { installDownloadInterceptor } from '@/lib/projectFolder'
import { routeTree } from './routeTree.gen'
import './index.css'
import './notifications.css'

// 全站「下载」统一进用户指定的下载目录（没配就照旧走浏览器默认）
installDownloadInterceptor()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

const router = createRouter({
  routeTree,
  // 路由组件/lazy chunk 崩溃 → 自带堆栈的 CrashPanel（替代默认 Something went wrong!，且自动上报云端）
  defaultErrorComponent: ({ error }: { error: unknown }) => <CrashPanel error={error} />,
  // 子目录部署（/aigen/）必须给 router 同样的 basepath，否则整页打开深链会被当成未匹配路由 → Not Found
  basepath: import.meta.env.BASE_URL.replace(/\/+$/, '') || undefined,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
  interface StaticDataRouteOption {
    title?: string
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <StudioProvider>
          <RouterProvider router={router} />
        </StudioProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>
)
