import type { ReactNode } from 'react'
import { Link, useLocation } from '@tanstack/react-router'
import { BookOpenIcon } from 'lucide-react'
import { activeNavTo, navGroups, type NavGroup, type NavItem } from '@/components/layout/nav'
import { useStudio } from '@/store/studioStore'
declare const __AIGEN_BUILD__: string

/** v2「色卡簿」外壳：216px 轨道 + 92px 顶栏（配方扇）+ 内容区。
 *  只在 BASE_URL 含 aigen-v2 或 ?skin=v2 时挂载，见 __root.tsx。 */
export function ShellV2({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (l) => l.pathname })
  const { recipe } = useStudio()
  const active = activeNavTo(pathname)

  const slots = [
    { key: 'portrait', label: '人像', value: recipe.portrait?.id },
    { key: 'costume', label: '服装', value: recipe.costume?.id },
    { key: 'pose', label: '姿势', value: recipe.pose?.id },
  ] as const
  const filled = slots.filter((s) => s.value).length

  // 图库组末尾补「提示词案例库」入口。注意：标签分类后来被移去「配置与说明」组，
  // 旧写法靠 /tags 锚点插入会整组消失（2026-11-25 用户报菜单不见），改为不依赖锚点。
  const groups: NavGroup[] = navGroups.map((g) => {
    if (g.label !== '图库') return g
    if (g.items.some((i) => i.to === '/prompts/static')) return g
    const promptItem: NavItem = { title: '提示词案例库', to: '/prompts/static', icon: BookOpenIcon }
    return { ...g, items: [...g.items, promptItem] }
  })

  return (
    <div className="sk2-shell">
      <aside className="sk2-rail">
        <Link to="/" className="sk2-brand">
          <b>AIPOSE</b>
          <span>角色参考台 · 02</span>
        </Link>

        <nav className="sk2-nav">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="sk2-grp">{group.label}</div>
              {group.items.map((item) => {
                const isActive = item.to === active
                return (
                  <Link
                    key={item.to + item.title}
                    to={item.to}
                    search={item.search as never}
                    className={isActive ? 'on' : undefined}
                  >
                    <i />
                    <span>{item.title}</span>
                    {item.badge ? <em>{item.badge}</em> : null}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="sk2-rail-foot">
          <Link to="/studio" className="sk2-slotrow">
            {slots.map((s) => (
              <span key={s.key} className="sw" data-f={s.value ? s.key : undefined} />
            ))}
            <span className="sk2-lab" style={{ marginLeft: 'auto' }}>
              {filled}/3
            </span>
          </Link>
          <p className="sk2-lab">版本 {__AIGEN_BUILD__}</p>
        </div>
      </aside>

      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <header className="sk2-top">
          <div>
            <div className="sk2-fan">
              {slots.map((s, i) => (
                <Link
                  key={s.key}
                  to="/studio"
                  className={`chip c${i + 1}`}
                  title={`${s.label}：${s.value || '未选'}`}
                  data-filled={s.value ? '' : undefined}
                >
                  <span className="lb">{s.label}</span>
                  <span className="code">{s.value || '未选'}</span>
                </Link>
              ))}
            </div>
            <div className="sk2-fan-lab">
              <span className="sk2-lab">配方扇 {filled}/3</span>
              <Link to="/studio" className="sk2-lab" style={{ color: 'var(--sk-ink)', textDecoration: 'none' }}>
                去合成台 →
              </Link>
            </div>
          </div>

          <div className="right">
            <span className="sk2-badge">{__AIGEN_BUILD__}</span>
            <Link to="/" className="sk2-btn ghost">
              图库总览
            </Link>
            <Link to="/studio" className="sk2-btn">
              进合成台
            </Link>
          </div>
        </header>

        <main className="sk2-content">
          <div className="sk2-page">{children}</div>
        </main>
      </div>
    </div>
  )
}
