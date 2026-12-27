import React, { useCallback, useEffect, useRef, useState } from 'react'
import { TEAM_PATH, pending, specialties, statusLabels, type JobView, type TeamView } from '../shared/team'
import { describeError, getJson } from './panel-api'
import { DshPrompt } from './DshPrompt'
import { Markdown } from './Markdown'
import { PlanEditor } from './PlanEditor'
import { Icon } from './PetArt'

const headers = { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'team' }
const roles = { web: '查资料', code: '写代码', writing: '改稿子', slides: '做 PPT' }

export function postTeam<T>(agentId: string, data: Record<string, unknown>, signal?: AbortSignal) {
  return getJson<T>(TEAM_PATH, { method: 'POST', headers, body: JSON.stringify({ ...data, agentId }),
    signal: signal ?? AbortSignal.timeout(45_000) })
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
  say(text: string): void
  disabled: boolean
}

export function TeamBar({ view, configure, refresh, say, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [filter, setFilter] = useState<'all' | 'active' | 'past'>('all')
  useEffect(() => {
    if (view.plan) { setOpen(true); setFilter('all') }
  }, [view.plan?.id])
  const running = view.jobs.filter(j => pending(j.status))
  const attention = running.filter(j => j.status === 'waiting')
  const count = attention.length + (view.plan?.steps ? 1 : 0)
  const latest = attention[0] ?? running.find(j => j.status !== 'queued') ?? running[0] ?? view.jobs[0]
  const jobs = view.jobs.filter(j => !attention.includes(j) && (filter === 'all' || pending(j.status) === (filter === 'active')))
  const priority = view.notice?.text ?? (view.plan ? (view.plan.steps ? '分工待确认' : '正在拆分任务…') : undefined)
  const first = view.members[0]
  const cue = !first ? '添加子代理，分配后台工作'
    : view.speaker ? '直接说要做的事，或切回主代理'
    : view.semanticRouting === false ? '说“让' + first.name + '过来”'
    : first.kind === 'custom' ? '说说你想找谁，或直接叫' + first.name
    : '试试“想跟' + roles[first.kind] + '的那位聊聊”'
  const summary = latest ? latest.name + ' · ' + statusLabels[latest.status] + (latest.step ? ' · ' + latest.step : '') : cue
  const groups = new Map<string, JobView[]>()
  for (const job of jobs) {
    const key = job.plan?.id ?? job.id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(job)
  }

  async function action(data: Record<string, unknown>) {
    setSending(true)
    setError('')
    try {
      await postTeam(view.owner, data)
      if (data.action === 'start-plan') setFilter('all')
      refresh()
    } catch (cause) { setError(describeError(cause)); refresh() }
    finally { setSending(false) }
  }

  const row = (job: JobView) => <TaskRow key={job.id} job={job} owner={view.owner} action={action} busy={sending} refresh={refresh} />
  return <section className="dvp-team" aria-label="代理团队" data-open={open}>
    <div className="dvp-team-line">
      <span className="dvp-avatar" aria-hidden="true">{(view.speaker || view.leader).slice(0, 1)}</span>
      <strong className="dvp-team-who">{view.speaker ? '子代理 · ' + view.speaker : '主代理 · ' + view.leader}</strong>
      <span className="dvp-muted" role="status" title={priority ?? summary}>{priority ?? summary}</span>
      {view.speaker && <button type="button" disabled={disabled} onClick={() => say('回到主代理')}>回到主代理</button>}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-attention={!!count}>
        <Icon name="tasks" />{open ? '收起团队' : count ? count + ' 项待确认' : '团队任务' + (running.length ? ' · ' + running.length : '')}
      </button>
      <button type="button" onClick={configure}><Icon name="team" />管理团队</button>
    </div>
    <div className="dvp-team-body" hidden={!open}>
      <div className="dvp-team-line dvp-panel-title">
        <strong>团队任务</strong><span className="dvp-muted">{view.members.length} 位成员</span>
        {!!running.length && <small>{running.length} 项进行中</small>}
      </div>
      {(error || view.error) && <p role="alert" className="dvp-error">{error || view.error}</p>}
      {attention.map(row)}
      {view.plan && <PlanEditor key={view.plan.id + !!view.plan.steps} plan={view.plan} view={view} busy={sending} action={action} />}
      <div className="dvp-small-actions dvp-members">
        {view.members.map(member => <button type="button" disabled={disabled} key={member.id}
          aria-pressed={view.speaker === member.name} data-busy={running.some(j => j.memberId === member.id)}
          onClick={() => say('让' + member.name + '过来')}>{member.name} · {specialties[member.kind].label}</button>)}
        {!view.members.length && <span className="dvp-muted">在“管理团队”中添加子代理、工作职责和音色。</span>}
      </div>
      {first && view.semanticRouting !== false && <p className="dvp-muted dvp-team-hint">
        <Icon name="message" />{view.speaker ? '想回到主代理，可以说“还是你接着陪我聊吧”。' : '可以按职责找人，或说“请刚才那位再来一下”。'}
      </p>}
      {!!view.jobs.length && <div className="dvp-filters" aria-label="筛选任务">
        {(['all', 'active', 'past'] as const).map((k, i) => <button type="button" key={k}
          aria-pressed={filter === k} onClick={() => setFilter(k)}>{['全部', '进行中', '已结束'][i]}</button>)}
      </div>}
      {Array.from(groups, ([id, list]) => {
        if (!list[0].plan) return row(list[0])
        const batch = view.jobs.filter(j => j.plan?.id === id)
        const done = batch.filter(j => j.status === 'done').length
        return <section className="dvp-batch" key={id}>
          <div className="dvp-team-line"><strong>团队协作</strong><span className="dvp-muted">完成 {done} / {batch.length} 步</span>
            {batch.some(j => pending(j.status)) && <button type="button" disabled={sending} onClick={() => {
              if (window.confirm('停止这组协作？已执行的操作不会撤销。')) void action({ action: 'cancel-plan', planId: id })
            }}>停止协作</button>}
          </div>
          <progress max={batch.length} value={done} aria-label="协作完成进度" />
          {list.map(row)}
        </section>
      })}
      {!jobs.length && !view.plan && !attention.length && <p className="dvp-muted">{view.jobs.length ? '这个筛选下暂无任务。' : '告诉成员要做什么，或点「团队协作」一起分工。'}</p>}
    </div>
  </section>
}

function TaskRow({ job, owner, busy, action, refresh }: {
  job: JobView; owner: string; busy: boolean; action(data: Record<string, unknown>): Promise<void>; refresh(): void
}) {
  const [value, setValue] = useState('')
  async function toggle() {
    if (value) { setValue(''); return }
    try {
      const data = await postTeam<{ result: string }>(owner, { action: 'result', jobId: job.id })
      setValue(data.result)
    } catch (e) { setValue(describeError(e)) }
  }
  return <article className="dvp-team-job" data-status={job.status}>
    <div className="dvp-team-line">
      {job.plan && <b className="dvp-index">{job.plan.index}</b>}
      <strong>{job.name}</strong>
      <small>{new Date(job.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
      <strong className="dvp-state">{statusLabels[job.status]}</strong>
    </div>
    <p className="dvp-job-title">{job.title}</p>
    <p className="dvp-muted">{job.step}</p>
    <div className="dvp-team-line">
      {job.status === 'done' &&
        <button type="button" onClick={() => void toggle()}>{value ? '收起结果' : '查看结果'}</button>}
      {pending(job.status) && <button type="button" disabled={busy}
        onClick={() => void action({ action: 'cancel', jobId: job.id })}>取消任务</button>}
    </div>
    {value && <Markdown text={value} />}
    {job.requests?.map(req => <DshPrompt key={req.nonce} agentId={owner} jobId={job.id} request={req} close={refresh} />)}
  </article>
}
