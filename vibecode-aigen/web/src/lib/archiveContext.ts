/// 生成库归档上下文：人物资产台的 `useAssetModule` 在 hook 里（拿不到角色名/项目名），
/// 由页面在渲染时把当前角色名与项目名写进来，归档时读取。仅内存，刷新即失效。
let ctx: { tag?: string; project?: string } = {}

export function setArchiveContext(next: { tag?: string; project?: string }) {
  ctx = { tag: next.tag || undefined, project: next.project || undefined }
}

export function getArchiveContext(): { tag?: string; project?: string } {
  return ctx
}
