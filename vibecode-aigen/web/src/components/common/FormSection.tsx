import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// 分组卡片：纸底 + 发丝线；标题左侧留一个等宽序号位（如「1. 参考图组合」会被折成 01 + 标题）
export function Section({ title, desc, actions, children, className, frameClassName }: { title: string; desc?: string; actions?: ReactNode; children: ReactNode; className?: string; frameClassName?: string }) {
  const m = /^(\d+)\.\s*(.*)$/.exec(title)
  const index = m ? m[1].padStart(2, '0') : undefined
  const label = m ? m[2] : title
  return (
    <section className={cn('@container/section min-w-0 rounded-[2px] border border-border bg-card p-4 sm:p-5', frameClassName)}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-2.5">
        <div className="flex min-w-0 items-baseline gap-2.5 [overflow-wrap:anywhere]">
          {index && (
            <span className="shrink-0 font-mono text-[10px] tracking-[0.18em] text-muted-foreground">
              {index}
            </span>
          )}
          <h2 className="truncate text-[15px] font-semibold tracking-[-0.005em]">{label}</h2>
          {desc && <p className="min-w-0 truncate text-xs text-muted-foreground">{desc}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-1.5 [&>div]:flex-wrap">{actions}</div>}
      </div>
      <div className={cn('mt-4 grid min-w-0 gap-4 @lg/section:grid-cols-2', className)}>{children}</div>
    </section>
  )
}

// 表单项：标签 + 输入框 + 提示
export function Field({ label, htmlFor, hint, badge, children }: { label: string; htmlFor?: string; hint?: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2">
      <div className="flex min-h-5 flex-wrap items-center gap-2">
        <label htmlFor={htmlFor} className="text-sm leading-snug font-medium select-none [overflow-wrap:anywhere]">
          {label}
        </label>
        {badge}
      </div>
      <div className="min-w-0 [&_button[role=combobox]]:min-w-0 [&_button[role=combobox]]:bg-background [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:overflow-hidden [&_input]:bg-background">{children}</div>
      {hint && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{hint}</p>}
    </div>
  )
}
