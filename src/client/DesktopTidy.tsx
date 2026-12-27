import React, { useEffect, useRef, useState } from 'react'
import { TIDY_PATH, type TidyMode, type TidyPreview, type TidyResult } from '../shared/desktop-tidy'
import { describeError, getJson } from './panel-api'

type Props = { agentId: string; disabled: boolean }

export function DesktopTidy(props: Props) {
  return <TidyPanel key={props.agentId} {...props} />
}

function TidyPanel({ agentId, disabled }: Props) {
  const [preview, setPreview] = useState<TidyPreview>()
  const [selection, select] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const locked = disabled || busy || !agentId

  async function send(mode?: TidyMode) {
    if (locked || active.current || (!mode && (!preview || !selection.length))) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    setStatus(mode ? '正在生成预览…' : '正在移动已选快捷方式…')
    setPreview(undefined)
    try {
      const command = mode ? { action: 'preview', mode } : { action: 'confirm', nonce: preview?.nonce, selection }
      const data = await getJson<TidyPreview | TidyResult>(TIDY_PATH, {
        method: 'POST', headers: { 'X-Voice-Pet-Request': 'desktop-tidy', 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId, ...command }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
      })
      if (controller.signal.aborted) return
      const skipped = data.skipped ? ' 已跳过 ' + data.skipped + ' 项。' : ''
      const action = data.mode === 'group' ? '整理' : '撤销'
      if ('items' in data) {
        if (data.items.length) setPreview(data)
        select(data.items.map((_, index) => index))
        setStatus((data.items.length ? '请核对清单，预览在 3 分钟内有效。' : '暂无可' + action + '的快捷方式。') + skipped)
      } else setStatus('已' + action + ' ' + data.moved + ' 项。' + skipped)
    } catch (cause) {
      if (!controller.signal.aborted) {
        setStatus('')
        setError(describeError(cause))
      }
    } finally {
      active.current = null
      setBusy(false)
    }
  }

  return <details className="dvp-tidy">
    <style>{tidyStyles}</style>
    <summary>整理桌面快捷方式</summary>
    <p className="dvp-muted">只按名称整理个人桌面的 .lnk 和 .url 快捷方式。确认后移入桌面分组文件夹，原文件和公共桌面不动。撤销记录仅存本机，撤销后保留空文件夹。</p>
    <div className="dvp-small-actions">
      <button type="button" disabled={locked} onClick={() => void send('group')}>预览整理</button>
      <button type="button" disabled={locked} onClick={() => void send('restore')}>预览撤销</button>
    </div>
    {status && <p className="dvp-muted" role="status">{status}</p>}
    {error && <p className="dvp-error" role="alert">{error}</p>}
    {preview && <>
      <div className="dvp-small-actions">
        <button type="button" disabled={locked} onClick={() => select(preview.items.map((_, i) => i))}>全选</button>
        <button type="button" disabled={locked} onClick={() => select([])}>全不选</button>
      </div>
      <div className="dvp-tidy-list">
        {preview.items.map(({ name, folder }, i) => <label className="dvp-toggle" key={i}>
          <input type="checkbox" disabled={locked} checked={selection.includes(i)} onChange={event => {
            const checked = event.currentTarget.checked
            select(old => checked ? [...old, i] : old.filter(index => index !== i))
          }} />
          <span><bdi>{name}</bdi><small>{preview.mode === 'group' ? '桌面 → ' + folder : folder + ' → 桌面'}</small></span>
        </label>)}
      </div>
      <div className="dvp-small-actions">
        <button type="button" disabled={locked} onClick={() => { setPreview(undefined); setStatus('') }}>取消预览</button>
        <button type="button" className="dvp-primary" disabled={locked || !selection.length}
          onClick={() => void send()}>确认{preview.mode === 'group' ? '移动' : '撤销'} {selection.length} 项</button>
      </div>
    </>}
  </details>
}

const tidyStyles = `
.dvp .dvp-tidy { border-top: 1px solid var(--line); padding-top: 12px; min-width: 0; }
.dvp .dvp-tidy summary { font-size: 14px; font-weight: 650; cursor: pointer; }
.dvp .dvp-tidy p { margin-top: 8px; line-height: 1.6; }
.dvp .dvp-tidy-list { margin-top: 8px; max-height: 238px; overflow: auto; border-radius: 10px; background: var(--inset); }
.dvp .dvp-tidy-list label { padding: 9px 10px; cursor: pointer; overflow-wrap: anywhere; }
.dvp .dvp-tidy-list label + label { border-top: 1px solid var(--line); }
.dvp .dvp-tidy-list input { flex: none; }
.dvp .dvp-tidy-list small { display: block; margin-top: 2px; color: var(--muted); font-size: 12px; }
`
