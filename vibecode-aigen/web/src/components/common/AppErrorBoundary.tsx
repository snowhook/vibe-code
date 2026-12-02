/// 全局崩溃面板 + 错误边界：渲染/挂载/lazy chunk 失败 → 显示完整堆栈（用户可直接复制发我）+ 自动上报云端 KV aigen_crash_report_v1
import { Component, type ErrorInfo, type ReactNode, useState } from 'react'
import { kvSave } from '@/lib/kv'

declare const __AIGEN_BUILD__: string

let reported = false
function report(error: unknown, comp?: string) {
  if (reported) return
  reported = true
  const payload = {
    at: Date.now(),
    build: typeof __AIGEN_BUILD__ !== 'undefined' ? __AIGEN_BUILD__ : '?',
    msg: String((error as Error)?.message || error),
    stack: String((error as Error)?.stack || '').slice(0, 4000),
    comp: String(comp || '').slice(0, 2000),
    url: typeof location !== 'undefined' ? location.pathname : '',
    ua: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 160) : '',
  }
  try { void kvSave('aigen_crash_report_v1', payload) } catch { /* 上报失败不影响显示 */ }
}

export function CrashPanel({ error, compStack }: { error: unknown, compStack?: string }) {
  const [copied, setCopied] = useState(false)
  report(error, compStack)
  const text = `${String((error as Error)?.message || error)}\n${String((error as Error)?.stack || error)}`
  return (
    <div className="m-4 rounded-[2px] border border-destructive/40 bg-destructive/5 p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-destructive">页面出错了（堆栈已自动记录到云端，也可直接复制发我）</span>
        <button type="button" className="shrink-0 rounded-md border px-2 py-1 text-xs" onClick={() => location.reload()}>刷新重试</button>
      </div>
      <pre className="max-h-[50vh] select-text overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-3 font-mono text-[11px] leading-relaxed">{text}</pre>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" className="rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground"
          onClick={() => { void navigator.clipboard.writeText(text); setCopied(true) }}>
          {copied ? '已复制 ✓' : '复制错误信息'}
        </button>
        <a href="./" className="text-xs underline">回首页</a>
      </div>
    </div>
  )
}

interface State { error: Error | null, comp: string }

export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, comp: '' }

  static getDerivedStateFromError(error: Error): Partial<State> { return { error } }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ comp: String(info?.componentStack || '') })
    report(error, info?.componentStack ?? undefined)
  }

  render() {
    if (this.state.error) return <CrashPanel error={this.state.error} compStack={this.state.comp} />
    return this.props.children
  }
}
