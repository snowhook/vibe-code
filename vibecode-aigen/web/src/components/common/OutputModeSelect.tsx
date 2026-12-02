/// 出图方式分段控件：单张直出 / 三张抽卡（三个生成台共享同一偏好）。
/// 选中态用 ink 实心块（色卡簿语言里"选中=盖印"），不再靠白底+阴影——压平阴影后那样是看不见的。
import { useOutputMode, setOutputMode } from '@/lib/drawMode'
import { cn } from '@/lib/utils'

export function OutputModeSelect({ className }: { className?: string }) {
  const mode = useOutputMode()
  const opts = [
    { v: 'single', label: '单张直出', title: '一次生成 1 张（默认）' },
    { v: 'draw3', label: '三张抽卡', title: '一次并行生成 3 张供挑选，3 张都存入图片生成记录，消耗 3 次额度' },
  ] as const
  return (
    <div
      className={cn('inline-flex items-stretch rounded-[2px] border border-border bg-card', className)}
      role="group"
      aria-label="出图方式"
    >
      {opts.map((o, i) => {
        const on = mode === o.v
        return (
          <button
            key={o.v}
            type="button"
            title={o.title}
            aria-pressed={on}
            onClick={() => setOutputMode(o.v)}
            className={cn(
              'px-3 py-1 font-mono text-[11px] tracking-[0.06em] transition-colors',
              i > 0 && 'border-l border-border',
              on
                ? 'bg-foreground font-bold text-background'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
