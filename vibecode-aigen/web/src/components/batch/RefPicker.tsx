/// 批量生成共用：参考图上传/管理（上传走 uploadSample → 站内持久路径）。
import { useRef } from 'react'
import { UploadIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/lib/notifications'
import { uploadSample } from '@/lib/promptcats'

export function RefPicker({ refs, onChange, label = '参考图' }: { refs: string[]; onChange: (refs: string[]) => void; label?: string }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const upload = async (fs: FileList | null) => {
    if (!fs?.length) return
    const added: string[] = []
    for (const f of Array.from(fs)) {
      try { added.push(await uploadSample(f)) } catch (e) { toast.error(String((e as Error).message || '上传失败')) }
    }
    if (added.length) onChange([...refs, ...added])
    if (fileRef.current) fileRef.current.value = ''
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>{label}（{refs.length}）</span>
        <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => fileRef.current?.click()}>
          <UploadIcon className="size-3" /> 上传
        </Button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
      </div>
      {refs.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {refs.map((u, i) => (
            <div key={`${u}-${i}`} className="group relative size-12 overflow-hidden rounded-md border">
              <img src={u} alt="参考" className="size-full object-cover" loading="lazy" decoding="async" />
              <button
                type="button"
                aria-label="移除参考图"
                className="absolute right-0 top-0 hidden rounded-bl bg-black/60 p-0.5 text-white group-hover:block"
                onClick={() => onChange(refs.filter((_, j) => j !== i))}
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}