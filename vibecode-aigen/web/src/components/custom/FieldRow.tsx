/// 结构化要素行：预设胶囊点选 + 自由新值（可存回预设库）
import { PlusIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { FieldDef } from '@/lib/customStudio'

export function FieldRow({ def, presets, value, onChange, onAddPreset }: {
  def: FieldDef
  presets: string[]
  value: string[]
  onChange: (v: string[]) => void
  onAddPreset?: (v: string) => void
}) {
  const [draft, setDraft] = useState('')
  const isText = def.kind === 'text'
  const toggle = (v: string) => {
    if (def.kind === 'once') onChange(value.includes(v) ? [] : [v])
    else onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  }
  const addDraft = (persist: boolean) => {
    const v = draft.trim()
    if (!v) return
    if (isText) onChange([...value, v])
    else if (def.kind === 'once') onChange([v])
    else toggle(v)
    if (persist && onAddPreset && !isText) onAddPreset(v)
    setDraft('')
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold">{def.label}</span>
        {value.length > 0 && (
          <button type="button" className="text-[10px] text-muted-foreground hover:text-foreground" title="清空本项"
            onClick={() => onChange([])}>已选 {value.length} ×</button>
        )}
      </div>
      {isText ? (
        <Textarea rows={2} placeholder={def.placeholder}
          value={value.join('，')}
          onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}
          className="text-xs" />
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button key={p} type="button" onClick={() => toggle(p)}
              className={cn('rounded-[2px] border px-2.5 py-0.5 text-xs',
                value.includes(p) ? 'border-primary bg-primary text-primary-foreground' : 'border-transparent bg-muted/60 text-muted-foreground hover:text-foreground')}>
              {p}
            </button>
          ))}
          {value.filter((v) => !presets.includes(v)).map((v) => (
            <span key={v} className="flex items-center gap-1 rounded-[2px] border border-primary/60 bg-primary/10 px-2 py-0.5 text-xs">
              {v}
              <button type="button" onClick={() => toggle(v)}><XIcon className="size-3" /></button>
            </span>
          ))}
        </div>
      )}
      {!isText && (
        <div className="flex gap-1.5">
          <Input className="h-7 max-w-56 text-xs" placeholder={`自定义${def.label}值，回车应用`} value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addDraft(false) }} />
          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" title="应用并把这个值存进预设库（共享）"
            onClick={() => addDraft(true)}>
            <PlusIcon className="size-3" /> 新值入库
          </Button>
        </div>
      )}
    </div>
  )
}
