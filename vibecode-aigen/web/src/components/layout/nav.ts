import {
  AlertTriangleIcon, BoxIcon, BoxesIcon, FilmIcon, FolderIcon, FrameIcon, HomeIcon, ImagePlusIcon, ImagesIcon, LayoutGridIcon,
  PaletteIcon, SettingsIcon, SparklesIcon, TagsIcon, UserIcon, UserRoundIcon,
  WandSparklesIcon, type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  title: string
  to: string
  icon: LucideIcon
  badge?: string
  search?: Record<string, string>
}
export interface NavGroup {
  label: string
  items: NavItem[]
}

/** WUHOOK多角色生成台 IA（2026-11-18 调整：专注图片生成，视频线下架；提示词库→案例库；标签分类入菜单） */
export const navGroups: NavGroup[] = [
  {
    label: '工作台',
    items: [
      { title: '首页', to: '/', icon: HomeIcon },
      { title: '三要素合成台', to: '/studio', icon: WandSparklesIcon },
      { title: '结构化生成台', to: '/custom-studio', icon: ImagePlusIcon },
      { title: '全自由生成台', to: '/free-studio', icon: SparklesIcon },
      { title: '人物资产生成台', to: '/consistency-studio', icon: UserRoundIcon },
      { title: '场景道具生成台', to: '/scene-studio', icon: BoxIcon },
      { title: '综合画布合成台', to: '/canvas-studio', icon: FrameIcon },
      { title: 'AI图批量生成台', to: '/batch-studio', icon: LayoutGridIcon },
      { title: '图片生成记录', to: '/gen-vault', icon: ImagesIcon },
    ],
  },
  {
    label: '图库',
    items: [
      { title: '人物库', to: '/characters', icon: UserIcon },
      { title: '服饰库', to: '/costumes', icon: PaletteIcon },
      { title: '姿势库', to: '/poses', icon: BoxesIcon },
      { title: '表情库', to: '/expressions', icon: FilmIcon },
      { title: '人物资产库', to: '/asset-library', icon: FolderIcon },
    { title: '场景道具库', to: '/scene-library', icon: BoxIcon },
    ],
  },
  // 「提示词案例库」分组改为按分类动态生成（见 AppSidebar：loadCats → 全部案例 + 各分类）
  {
    label: '配置与说明',
    items: [
      { title: '系统环境设置', to: '/settings', icon: SettingsIcon },
      { title: '标签分类', to: '/tags', icon: TagsIcon },
      { title: '免责与使用说明', to: '/disclaimer', icon: AlertTriangleIcon },
    ],
  },
]

export function activeNavTo(pathname: string): string {
  const all = navGroups.flatMap((g) => g.items.map((i) => i.to)).sort((a, b) => b.length - a.length)
  for (const to of all) {
    if (to === '/') continue
    if (pathname === to || pathname.startsWith(to + '/')) return to
  }
  if (pathname === '/' || pathname === '/index') return '/'
  const hit = navGroups.flatMap((g) => g.items).find((i) => i.to === '/' )
  return hit ? hit.to : pathname
}