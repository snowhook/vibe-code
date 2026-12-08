import { Link, useLocation, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { LayersIcon, LibraryBigIcon, SparklesIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { loadCats, DEFAULT_CATS } from '@/lib/promptcats'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { useStudio } from '@/store/studioStore'
import { activeNavTo, navGroups, type NavGroup, type NavItem } from './nav'
declare const __AIGEN_BUILD__: string

export function AppSidebar() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const active = activeNavTo(pathname)
  const { recipe } = useStudio()
  const count = [recipe.portrait, recipe.costume, recipe.pose].filter(Boolean).length

  // 「提示词案例库」按分类动态生成菜单：全部案例 + 各分类（链接 /prompts/static?cat=分类）
  const { data: catTree } = useQuery({ queryKey: ['promptcats'], queryFn: () => loadCats() })
  const search = useSearch({ strict: false }) as { cat?: string }
  const currentCat = pathname.startsWith('/prompts/static') ? (search.cat || '') : null
  const staticCats = catTree?.static?.length ? catTree.static : DEFAULT_CATS.static
  const promptsGroup: NavGroup = {
    label: '提示词案例库',
    items: [
      { title: '全部案例', to: '/prompts/static', icon: LibraryBigIcon },
      ...staticCats.map((c): NavItem => ({ title: c.name, to: '/prompts/static', icon: SparklesIcon, search: { cat: c.name } })),
    ],
  }
  const groups: NavGroup[] = []
  for (const g of navGroups) {
    groups.push(g)
    if (g.label === '图库') groups.push(promptsGroup)
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/">
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <LayersIcon className="size-4" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate text-sm font-semibold">WUHOOK多角色生成台</span>
                  <span className="truncate text-xs text-muted-foreground">个人图片生成 · 案例库</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {groups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarMenu>
              {group.items.map((item) => {
                const itemCat = item.search?.cat ?? ''
                const isActive = item.to === '/prompts/static'
                  ? currentCat === itemCat
                  : item.to === active
                return (
                  <SidebarMenuItem key={item.to + (item.search ? '?' + itemCat : '')}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
                      <Link to={item.to} search={item.search as never}>
                        <item.icon />
                        <span className="flex-1 truncate">{item.title}</span>
                        {item.badge && (
                          <Badge variant="secondary" className="ml-auto h-5 px-1.5 text-[10px] font-medium">
                            {item.badge}
                          </Badge>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="当前角色配方">
              <Link to="/studio" className="bg-primary/10 ring-1 ring-primary/25 hover:bg-primary/15">
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <SparklesIcon className="size-4" />
                </div>
                <div className="grid flex-1 text-left text-xs leading-tight">
                  <span className="truncate font-semibold">角色配方槽 ({count}/3)</span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {count === 0 ? '未选择 · 点击去图库挑选' : '点击进入三要素合成台'}
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <p className="px-1 pb-1 text-center text-[10px] text-muted-foreground/70">版本 {__AIGEN_BUILD__}</p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
