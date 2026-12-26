import React, { useCallback, useEffect, useRef, useState } from 'react'
import { TEAM_PATH, pending, specialties, statusLabels, type JobView, type TeamView } from '../shared/team'
import { WORKSPACE_PATH } from '../shared/workspace'
import { describeError, getJson } from './panel-api'
import { DshPrompt } from './DshPrompt'
import { Markdown } from './Markdown'

const headers = { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'team' }

export function postTeam<T>(agentId: string, data: Record<string, unknown>, signal?: AbortSignal) {
  return getJson<T>(TEAM_PATH, { method: 'POST', headers, body: JSON.stringify({ ...data, agentId }),
    signal: signal ?? AbortSignal.timeout(data.action === 'send' ? 35_000 : 20_000) })
}

export function useTeam(agentId?: string) {
  const [view, setView] = useState<TeamView>()
  const [error, setError] = useState('')
  const revision = useRef(0)
  const notice = useRef<string | undefined>(undefined)
  const refresh = useCallback(async () => {
    if (!agentId) return
    const request = ++revision.current
    try {
      const value = await getJson<TeamView>(TEAM_PATH + '?' + new URLSearchParams({ agentId }), {
        headers, signal: AbortSignal.timeout(5000),
      })
      if (request !== revision.current) return
      notice.current = value.notice?.id
      setView(value)
      setError('')
    } catch (cause) {
      if (request === revision.current) setError(describeError(cause))
    }
  }, [agentId])
  useEffect(() => {
    void refresh()
    const tick = setInterval(() => void refresh(), 1800)
    return () => { clearInterval(tick); revision.current++; notice.current = undefined }
  }, [refresh])
  return { view: view?.owner === agentId ? view : undefined, error, refresh, notice }
}

interface Props {
  view: TeamView
  configure(): void
  refresh(): void
  onConnectionChanged(): void
  connectionDisabled: boolean
  say(text: string): void
  disabled: boolean
}

export function TeamBar({ view, configure, refresh, onConnectionChanged, connectionDisabled, say, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<{ id: string; text: string }>()
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const running = view.jobs.filter(j => pending(j.status))
  const attention = running.filter(j => j.status === 'review' || j.status === 'waiting')
  const latest = attention[0] ?? running[0] ?? view.jobs[0]

  async function action(data: Record<string, unknown>) {
    setSending(true)
    setError('')
    try {
      const value = await postTeam<{ text?: string }>(view.owner, data)
      if (value.text && typeof data.id === 'string') setRead({ id: data.id, text: value.text })
      refresh()
    } catch (cause) { setError(describeError(cause)) }
    finally { setSending(false) }
  }

  async function toggleWeChat() {
    setSending(true)
    setError('')
    try {
      await getJson(WORKSPACE_PATH, {
        method: 'POST', headers: { ...headers, 'X-Voice-Pet-Request': 'workspace' },
        body: JSON.stringify({ action: 'team-settings', agentId: view.owner, wakeWord: view.wakeWord, wechat: !view.wechat }),
        signal: AbortSignal.timeout(15_000),
      })
      setRead(undefined)
      onConnectionChanged()
      refresh()
    } catch (cause) { setError(describeError(cause)) }
    finally { setSending(false) }
  }

  return <section className="dvp-team" aria-label="团队与消息">
    <div className="dvp-team-line">
      <strong className="dvp-team-who">{view.speaker ? '子代理 · ' + view.speaker : '主代理 · ' + view.leader}</strong>
      <span className="dvp-muted" role="status">{view.notice?.text ?? (latest
        ? latest.name + ' · ' + statusLabels[latest.status] + (latest.step ? ' · ' + latest.step : '')
        : view.members.length ? '说“让' + view.members[0].name + '过来”' : '添加子代理，分配后台工作')}</span>
      {view.speaker && <button type="button" disabled={disabled} onClick={() => say('回到主代理')}>回到主代理</button>}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-attention={!!attention.length}>
        {open ? '收起团队' : attention.length ? attention.length + ' 项待确认' : '团队任务' + (running.length ? ' · ' + running.length : '')}
      </button>
      <button type="button" onClick={configure}>管理团队</button>
    </div>
    {open && <div className="dvp-team-body">
      {attention.map(job => <TaskRow key={job.id} job={job} owner={view.owner} action={action} busy={sending} refresh={refresh} />)}
      {(error || view.error) && <p role="alert" className="dvp-error">{error || view.error}</p>}
      <div className="dvp-small-actions">
        {view.members.map(member => <button type="button" disabled={disabled} key={member.id}
          onClick={() => say('让' + member.name + '过来')}>{member.name} · {specialties[member.kind].label}</button>)}
        {!view.members.length && <span className="dvp-muted">在“管理团队”中添加子代理、工作职责和音色。</span>}
      </div>
      <div className="dvp-wechat">
        <div className="dvp-team-line">
          <strong>电脑版微信</strong>
          <span className="dvp-muted" role="status">{view.wechat ? view.connection : '打开微信聊天列表，保持窗口展开。'}</span>
          <button type="button" disabled={sending || connectionDisabled} onClick={() => void toggleWeChat()}
            title={connectionDisabled ? '请在对话空闲时切换连接' : undefined}>
            {view.wechat ? '断开微信' : '连接微信'}</button>
        </div>
        {!view.wechat && <p className="dvp-muted">在本机识别未读预览。云端播报会收到朗读内容，智能拟稿会将来信发给当前模型。发送前需确认。</p>}
        {view.inbox.length > 0 && <div className="dvp-small-actions">
          {view.inbox.map(m => <button type="button" key={m.id} disabled={sending}
            aria-pressed={m.id === read?.id} onClick={() => void action({ action: 'read', id: m.id })}>选择并查看 · {m.from}</button>)}
        </div>}
        {read && view.inbox.some(m => m.id === read.id) && <p className="dvp-team-plain">{read.text}</p>}
      </div>
      {view.jobs.filter(job => !attention.includes(job)).map(job => <TaskRow key={job.id} job={job} owner={view.owner} action={action} busy={sending} refresh={refresh} />)}
      {!view.jobs.length && <p className="dvp-muted">还没有任务。叫来子代理后，直接说要交给它的工作。</p>}
    </div>}
  </section>
}

function TaskRow({ job, owner, busy, action, refresh }: {
  job: JobView; owner: string; busy: boolean; action(data: Record<string, unknown>): Promise<void>; refresh(): void
}) {
  const [value, setValue] = useState('')
  const card = job.review
  async function toggle() {
    if (value) { setValue(''); return }
    try {
      const data = await postTeam<{ result: string }>(owner, { action: 'result', jobId: job.id })
      setValue(data.result)
    } catch (e) { setValue(describeError(e)) }
  }
  return <article className="dvp-team-job">
    <div className="dvp-team-line">
      <strong>{job.name}</strong>
      <span>{job.title}</span>
      <small>{new Date(job.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
      <strong>{statusLabels[job.status]}</strong>
      {job.status === 'done' && job.kind !== 'wechat' &&
        <button type="button" onClick={() => void toggle()}>{value ? '收起结果' : '查看结果'}</button>}
      {pending(job.status) && job.status !== 'sending' && <button type="button" disabled={busy}
        onClick={() => void action({ action: 'cancel', jobId: job.id })}>取消任务</button>}
    </div>
    <p className="dvp-muted">{job.step}</p>
    {value && <Markdown text={value} />}
    {job.requests?.map(req => <DshPrompt key={req.nonce} agentId={owner} jobId={job.id} request={req} close={refresh} />)}
    {card && <div className="dvp-team-review">
      <strong>回复给 {card.from}</strong>
      <p className="dvp-muted">未读预览 · {card.original}</p>
      <p className="dvp-team-plain">{card.draft}</p>
      <div className="dvp-team-line">
        <span className="dvp-muted">请核对预览和收件人。提交期间请勿操作微信。</span>
        <button type="button" className="dvp-primary" disabled={busy} onClick={() => void action({
          action: 'send', jobId: job.id, from: card.from, draft: card.draft, nonce: card.nonce,
        })}>确认发送给 {card.from}</button>
      </div>
    </div>}
  </article>
}
