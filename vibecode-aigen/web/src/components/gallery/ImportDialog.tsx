/**
 * 批量导入器（表情库首发，结构通用）：
 * 粘贴 JSON / 选 JSON·CSV 文件 → 字段映射 → 写 aigen_expression_v1。
 * 目标结构 ExpressionEntry: {id,name,tags[],thumb,orig,desc?,group?,w?,h?,bytes?}
 */
import { useMemo, useState } from 'react'
import { importExpressions } from '@/lib/merged'
import type { ExpressionEntry } from '@/types/gallery'
import { toast } from '@/lib/notifications'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const EXAMPLE = `[
  {"名称":"惊喜-张嘴","标签":["惊喜","女"],"图":"https://.../a.webp","分组":"五官动态"},
  {"id":"my-exp-2","name":"眯眼笑","tags":["喜"],"orig":"/om-library/xx.webp"}
]`

/** 结构自适应解析：id?? / name?? / tags(数组或分隔串) / thumb||orig||图 / desc||描述 / group||分组 */
function mapRow(r: Record<string, unknown>, i: number): ExpressionEntry | null {
  const g = (...ks: string[]) => ks.map((k) => r[k]).find((v) => v !== undefined && v !== '')
  const id = String(g('id', 'ID', '编号') ?? `imp-${Date.now().toString(36)}-${i}`)
  const name = String(g('name', '名称', '标题') ?? id)
  const tg = g('tags', '标签')
  const tags = Array.isArray(tg) ? tg.map(String) : String(tg ?? '').split(/[\s,，、;；|]+/).filter(Boolean)
  const img = String(g('orig', '图', '原图', 'thumb', '缩略图', 'url') ?? '')
  if (!img) return null
  const desc = g('desc', '描述')
  const group = g('group', '分组')
  return {
    id, name, tags, thumb: img, orig: img,
    desc: desc ? String(desc) : undefined,
    fields: group ? { 分组: String(group) } : undefined,
  }
}

function parseInput(text: string): Record<string, unknown>[] | null {
  const t = text.trim()
  if (!t) return null
  if (t.startsWith('[') || t.startsWith('{')) {
    try {
      const v = JSON.parse(t)
      const arr = Array.isArray(v) ? v : Array.isArray(v.items) ? v.items : Object.values(v)
      return arr.filter((x: unknown) => x && typeof x === 'object') as Record<string, unknown>[]
    } catch {
      return null
    }
  }
  // CSV：首行表头
  const lines = t.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return null
  const head = lines[0].split(/[,，]/).map((s) => s.trim())
  return lines.slice(1).map((l) => {
    const cells = l.split(/[,，]/)
    const o: Record<string, unknown> = {}
    head.forEach((h, i) => (o[h] = (cells[i] || '').trim()))
    return o
  })
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const parsed = useMemo(() => {
    const rows = parseInput(text)
    if (!rows) return { ok: false, rows: [] as ExpressionEntry[], dropped: 0 }
    const out: ExpressionEntry[] = []
    let dropped = 0
    rows.forEach((r, i) => {
      const m = mapRow(r, i)
      if (m) out.push(m)
      else dropped++
    })
    return { ok: true, rows: out, dropped }
  }, [text])

  const onFile = (f: File | undefined) => {
    if (!f) return
    f.text().then(setText)
  }

  const run = async () => {
    if (!parsed.rows.length) return toast.error('没有可导入的行（每行需要 图/orig/thumb/url 之一）')
    setBusy(true)
    const total = await importExpressions(parsed.rows)
    setBusy(false)
    if (total >= parsed.rows.length) toast.success(`已导入 ${parsed.rows.length} 条到表情库（库内共 ${total}）`)
    else toast.error('写入失败：检查网络')
    if (parsed.dropped) toast.warning(`跳过 ${parsed.dropped} 行：缺图片地址。图片若还在本机，先用旧站「我的图库」上传后拿路径`)
    onClose()
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>批量导入 · 表情库</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            支持 JSON 数组/对象、CSV（首行表头）。字段自适应：<code>id/编号</code>、<code>name/名称</code>、
            <code>tags/标签</code>（数组或分隔串）、<code>orig/thumb/图/url</code>（必填）、<code>desc/描述</code>、<code>group/分组</code>。
            写入通道：构建时已内置，无需配置
          </p>
          <Textarea rows={8} placeholder={EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-xs" />
          <div className="flex items-center gap-3">
            <input type="file" accept=".json,.csv,.txt" className="text-xs" onChange={(e) => onFile(e.target.files?.[0])} />
            <span className="ml-auto text-xs">
              {parsed.ok ? <b>{parsed.rows.length} 条可导入{parsed.dropped ? `，跳过 ${parsed.dropped}` : ''}</b> : text.trim() ? <b className="text-red-500">解析失败</b> : '待解析'}
            </span>
            <Button onClick={run} disabled={busy || !parsed.rows.length}>{busy ? '导入中…' : '导入'}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
