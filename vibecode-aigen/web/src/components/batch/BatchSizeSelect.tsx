/// 批量生成的「统一出图比例」控制：一个开关 + 比例 chips。
/// 关（value='')=按各模型默认尺寸出图，不发 size 参数；开=所有勾选的模型都用同一比例，
/// 由 aiGenerator.applyBatchSize 映射成各厂商原生参数。
import { useState } from 'react'
import { RatioIcon } from 'lucide-react'

export const BATCH_ASPECTS = ['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2', '21:9'] as const

export function BatchSizeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(Boolean(value))
  const on = open || Boolean(value)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        title={on ? '关闭后各模型按自己的默认比例出图' : '打开后所有模型统一用同一个出图比例'}
        onClick={() => {
          const next = !on
          setOpen(next)
          if (!next) onChange('')
        }}
        aria-pressed={on}
        className={
          'flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors ' +
          (on
            ? 'border-foreground/30 bg-secondary text-foreground'
            : 'border-input text-muted-foreground hover:bg-secondary hover:text-foreground')
        }
      >
        <RatioIcon className="size-3" />
        统一出图比例
      </button>
      {on && (
        <div className="flex flex-wrap items-center gap-1">
          {BATCH_ASPECTS.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onChange(a === value ? '' : a)}
              aria-pressed={value === a}
              className={
                'h-7 rounded-md border px-2 font-mono text-[11px] tabular-nums transition-colors ' +
                (value === a
                  ? 'border-foreground/40 bg-foreground text-background'
                  : 'border-input text-muted-foreground hover:bg-secondary hover:text-foreground')
              }
            >
              {a}
            </button>
          ))}
          <span className="ml-0.5 text-[10px] text-muted-foreground">
            {value ? '所有模型都按这个比例出图' : '选一个比例'}
          </span>
        </div>
      )}
    </div>
  )
}
