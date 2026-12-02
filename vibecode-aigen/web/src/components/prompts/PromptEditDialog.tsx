import { useQueryClient } from '@tanstack/react-query'
import { ImagePlusIcon, XIcon } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { MAX_PROMPT_SAMPLES, savePrompt, type PromptEntry, type PromptType } from '@/lib/prompts'
import { uploadSample, type CatNode } from '@/lib/promptcats'
import { useStudio } from '@/store/studioStore'
import { toast } from '@/lib/notifications'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const MAX_SAMPLES = MAX_PROMPT_SAMPLES

export function PromptEditDialog({ item, type, cats, defaultCat = '', defaultSub = '', onClose }: {
  item: PromptEntry | null; type: PromptType; cats: CatNode[]; defaultCat?: string; defaultSub?: string; onClose: () => void
}) {
  const qc = useQueryClient()
  const [title, setTitle] = useState(item?.title || '')
  const [text, setText] = useState(item?.text || '')
  const [tags, setTags] = useState(item?.tags.join(' ') || '')
  // 新建时自动带入当前选中的分类（在「国风古韵」下点新增 → 归属国风古韵，不再落未分类）
  const [cat, setCat] = useState(item?.cat || (item ? '未归类' : defaultCat))
  const [sub, setSub] = useState(item?.sub || (item ? '' : defaultSub))
  const [samples, setSamples] = useState<string[]>(item?.samples || [])
  // 逐张记录模型：旧数据只有一个 model，编辑时把它当作所有已知样例的默认值
  const [sampleModels, setSampleModels] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = { ...(item?.sampleModels || {}) }
    if (item?.model) for (const u of item.samples || []) if (!init[u]) init[u] = item.model
    return init
  })
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saveFail, setSaveFail] = useState('')
  const [savedOk, setSavedOk] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const subs = cats.find((c) => c.name === cat)?.subs || []
  const { apiConfig } = useStudio()
  // 模型建议只列用户实际配置/选用过的（各厂商选中模型 + 模型池 + 自定义模型），不堆全部内置目录；已填过的样例模型名也纳入
  const modelSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const p of Object.values(apiConfig.providers)) {
      const hidden = new Set(p.hiddenModels || [])
      if (p.model && p.model !== 'custom' && !hidden.has(p.model)) set.add(p.model)
      for (const m of p.modelPool || []) if (m && !hidden.has(m)) set.add(m)
      if (p.customModel && !hidden.has(p.customModel)) set.add(p.customModel)
    }
    for (const v of Object.values(sampleModels)) { const t = v.trim(); if (t) set.add(t) }
    return Array.from(set)
  }, [apiConfig, sampleModels])

  const doUpload = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_SAMPLES - samples.length
    if (room <= 0) return toast.error(`样例最多 ${MAX_SAMPLES} 张`)
    setUploading(true)
    for (const f of Array.from(files).slice(0, room)) {
      try {
        const url = await uploadSample(f)
        setSamples((s) => (s.length >= MAX_SAMPLES ? s : [...s, url]))
      } catch (e) { toast.error((f.name || '图片') + '：' + (e instanceof Error ? e.message : '上传失败')) }
    }
    setUploading(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  const save = async () => {
    if (!title.trim() || !text.trim()) return toast.error('标题和内容都要填')
    if (!cat) return toast.error('请先选择类型分类（也可选「未归类」）再保存')
    setBusy(true)
    setSaveFail('')
    const ok = await savePrompt({
      id: item?.id || `p-${Date.now().toString(36)}`,
      type,
      title: title.trim(),
      text: text.trim(),
      tags: tags.split(/[\s,，、]+/).filter(Boolean),
      favorite: item?.favorite,
      cat: cat && cat !== '未归类' ? cat : undefined,
      sub: cat && cat !== '未归类' && sub ? sub : undefined,
      samples: samples.length ? samples : undefined,
      sampleModels: (() => {
        const m: Record<string, string> = {}
        for (const u of samples) { const v = (sampleModels[u] || '').trim(); if (v) m[u] = v }
        return Object.keys(m).length ? m : undefined
      })(),
      model: undefined,
      ts: Date.now(),
    })
    setBusy(false)
    if (ok) {
      setSavedOk(true)
      await qc.invalidateQueries({ queryKey: ['prompts'] })
      window.setTimeout(onClose, 600)
    } else setSaveFail('保存失败：网络问题，可改完直接重试')
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[88dvh] max-w-xl flex-col overflow-hidden">
        <DialogHeader><DialogTitle>{item ? '编辑提示词' : '新增提示词'}</DialogTitle></DialogHeader>
        {saveFail && <div className="shrink-0 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{saveFail}</div>}
        {savedOk && <div className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">✓ 已保存成功，正在关闭…</div>}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          <Input placeholder="标题" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea rows={6} placeholder="提示词正文（{ } 里是可替换占位）" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <select value={cat} onChange={(e) => { setCat(e.target.value); setSub('') }}
              className="h-9 flex-1 rounded-md border border-input bg-transparent px-2 text-sm">
              <option value="">类型分类：请选择</option>
              <option value="未归类">未归类</option>
              {cats.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <select value={sub} onChange={(e) => setSub(e.target.value)} disabled={!cat || subs.length === 0}
              className="h-9 flex-1 rounded-md border border-input bg-transparent px-2 text-sm disabled:opacity-50">
              <option value="">二级分类（可选）</option>
              {subs.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <Input placeholder="标签，空格分隔" value={tags} onChange={(e) => setTags(e.target.value)} />
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
              <span>样例图片（可上传任意图片，每张标注模型名，可自定义）</span>
              <span className="font-mono tabular-nums">{samples.length}/{MAX_SAMPLES}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {samples.map((u) => {
                const picked = sampleModels[u] || ''
                return (
                  <div key={u} className="group relative">
                    <img src={u} alt="样例" className="aspect-square w-full rounded-[2px] border object-cover" loading="lazy" decoding="async" />
                    <button type="button" title="移除样例" className="absolute -right-1.5 -top-1.5 hidden size-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground group-hover:flex"
                      onClick={() => setSamples(samples.filter((x) => x !== u))}><XIcon className="size-3" /></button>
                    <input
                      value={picked}
                      list="aipose-model-list"
                      title={picked || '模型名（可自定义输入）'}
                      placeholder="模型名（可自定义）"
                      onChange={(e) => setSampleModels((m) => ({ ...m, [u]: e.target.value }))}
                      className="mt-1 h-7 w-full rounded-[2px] border border-input bg-transparent px-1 font-mono text-[10px]"
                    />
                  </div>
                )
              })}
            </div>
            <datalist id="aipose-model-list">
              {modelSuggestions.map((m) => <option key={m} value={m} />)}
            </datalist>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={uploading || samples.length >= MAX_SAMPLES} onClick={() => fileRef.current?.click()}>
                {uploading ? <span className="text-xs">上传中…</span> : <span className="flex items-center gap-1"><ImagePlusIcon className="size-4" />{samples.length >= MAX_SAMPLES ? '已满' : '上传样例'}</span>}
              </Button>
              <span className="text-[11px] text-muted-foreground">模型名可直接输入（外部生成的图也能标注）</span>
              <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void doUpload(e.target.files)} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>取消</Button>
            <Button onClick={save} disabled={busy || uploading}>{busy ? '保存中…' : '保存'}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
