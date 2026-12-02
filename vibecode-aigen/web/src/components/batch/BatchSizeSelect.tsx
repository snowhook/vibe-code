/// 批量生成的可选尺寸选择：不选=按模型默认尺寸出图（不发 size 参数）；
/// 选了=把比例映射成各厂商原生参数发送（aiGenerator.applyBatchSize）。
export const BATCH_ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'] as const

export function BatchSizeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground" title="不选按模型默认尺寸出图；选择后把对应尺寸参数发给模型">
      尺寸
      <select
        className="h-7 rounded-md border border-input bg-transparent px-1.5 text-[11px] text-foreground"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">模型默认</option>
        {BATCH_ASPECTS.map((a) => (
          <option key={a} value={a}>{a}</option>
        ))}
      </select>
    </label>
  )
}