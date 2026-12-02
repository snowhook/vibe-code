import type { ReactNode } from 'react'

export function PageHeader({
  title,
  description,
  actions,
  kicker,
}: {
  title: string
  description?: string
  actions?: ReactNode
  kicker?: string
}) {
  return (
    <div className="border-b border-border pb-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          {kicker && (
            <div className="mb-1.5 font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
              {kicker}
            </div>
          )}
          <h1 className="truncate text-[22px] leading-tight font-semibold tracking-[-0.01em]">{title}</h1>
          {description && (
            <p className="mt-1 max-w-[72ch] text-xs leading-relaxed text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-2">{actions}</div>
        )}
      </div>
    </div>
  )
}
