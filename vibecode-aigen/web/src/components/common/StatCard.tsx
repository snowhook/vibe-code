import type { ReactNode } from 'react'

/** 统计块：纸底 + 发丝线，标签用等宽字，数字用等宽数字对齐 */
export function StatCard({
  title,
  value,
  icon,
  desc,
}: {
  title: string
  value: ReactNode
  icon: ReactNode
  desc?: string
}) {
  return (
    <div className="min-h-[92px] border border-border bg-card px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="truncate font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
          {title}
        </div>
        <div className="flex size-5 items-center justify-center text-muted-foreground [&_svg]:size-3.5">
          {icon}
        </div>
      </div>
      <div className="mt-3 truncate font-mono text-[26px] leading-none font-semibold tracking-[-0.02em] tabular-nums">
        {value}
      </div>
      <div className="mt-2 truncate text-[11px] text-muted-foreground">{desc || '\u00a0'}</div>
    </div>
  )
}
