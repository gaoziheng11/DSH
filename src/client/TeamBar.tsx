import React, { useCallback, useEffect, useRef, useState } from 'react'
import { TEAM_PATH, pending, specialties, statusLabels, type JobView, type TeamView } from '../shared/team'
import { WORKSPACE_PATH } from '../shared/workspace'
import { describeError, getJson } from './panel-api'
import { DshPrompt } from './DshPrompt'
import { Markdown } from './Markdown'
import { PlanEditor } from './PlanEditor'
import { Icon } from './PetArt'

const headers = { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'team' }

export function postTeam<T>(agentId: string, data: Record<string, unknown>, signal?: AbortSignal) {
  return getJson<T>(TEAM_PATH, { method: 'POST', headers, body: JSON.stringify({ ...data, agentId }),
    signal: signal ?? AbortSignal.timeout(data.action === 'authorize-notifications' ? 70_000 : 45_000) })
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
  configureBot(): void
  refresh(): void
  onConnectionChanged(): void
  connectionDisabled: boolean
  say(text: string): void
  disabled: boolean
}

export function TeamBar({ view, configure, configureBot, refresh, onConnectionChanged, connectionDisabled, say, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<{ id: string; text: string }>()
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [filter, setFilter] = useState<'all' | 'active' | 'past'>('all')
  useEffect(() => {
    if (view.plan) { setOpen(true); setFilter('all') }
  }, [view.plan?.id])
  const running = view.jobs.filter(j => pending(j.status))
  const attention = running.filter(j => j.status === 'review' || j.status === 'waiting')
  const count = attention.length + (view.plan?.steps ? 1 : 0)
  const latest = attention[0] ?? running.find(j => j.status !== 'queued') ?? running[0] ?? view.jobs[0]
  const jobs = view.jobs.filter(j => !attention.includes(j) && (filter === 'all' || pending(j.status) === (filter === 'active')))
  const priority = view.notice?.text ?? (view.plan ? (view.plan.steps ? '分工待确认' : '正在拆分任务…') : undefined)
  const summary = latest ? latest.name + ' · ' + statusLabels[latest.status] + (latest.step ? ' · ' + latest.step : '')
    : view.members.length ? '说“让' + view.members[0].name + '过来”' : '添加子代理，分配后台工作'
  const groups = new Map<string, JobView[]>()
  for (const job of jobs) {
    const key = job.plan?.id ?? job.id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(job)
  }

  async function action(data: Record<string, unknown>) {
    setSending(true)
    setError('')
    setFeedback('')
    try {
      const value = await postTeam<{ text?: string; status?: string }>(view.owner, data)
      if (value.status) setFeedback(value.status)
      if (value.text && typeof data.id === 'string') setRead({ id: data.id, text: value.text })
      if (data.action === 'start-plan') setFilter('all')
      refresh()
    } catch (cause) { setError(describeError(cause)); refresh() }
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
      setFeedback('')
      onConnectionChanged()
      refresh()
    } catch (cause) { setError(describeError(cause)) }
    finally { setSending(false) }
  }

  const row = (job: JobView) => <TaskRow key={job.id} job={job} owner={view.owner} action={action} busy={sending} refresh={refresh} />
  return <section className="dvp-team" aria-label="团队与消息" data-open={open}>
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
      <div className="dvp-wechat">
        <div className="dvp-team-line">
          <strong><Icon name="message" />微信机器人</strong>
          <button type="button" onClick={configureBot}>机器人设置</button>
          <span className="dvp-muted">扫码后用手机和主代理聊天、派工，无需打开电脑版微信。</span>
        </div>
      </div>
      <div className="dvp-wechat">
        <div className="dvp-team-line">
          <strong><Icon name="message" />电脑版微信 · 好友消息{view.background && ' · 持续检查'}</strong>
          <span className="dvp-muted" role="status">{view.wechat ? view.connection : '登录微信后连接，可在“管理团队”开启托盘提醒。'}</span>
          <button type="button" disabled={sending || connectionDisabled} onClick={() => void toggleWeChat()}
            title={connectionDisabled ? '请在对话空闲时切换连接' : undefined}>
            {view.wechat ? '断开微信' : '连接微信'}</button>
        </div>
        {!view.wechat && <p className="dvp-muted">在本机识别未读预览。云端播报会收到朗读内容，智能拟稿会将来信发给当前模型。发送前需确认。</p>}
        {view.wechat && <>
          {view.tray && <div className="dvp-receivers">
            <span data-ready={view.signal === 'ready'}>闪烁提醒 · {view.signal === 'ready' ? '监听中' : view.signal === 'unavailable' ? '不可用' : '启动中'}</span>
            <span data-ready={view.access === 'allowed'}>通知预览 · {!view.notifications ? '未开启' :
              view.access === 'allowed' ? '已授权' : view.access === 'unavailable' ? '不可用' :
              view.access === 'denied' ? '被系统拒绝' : view.access === 'unspecified' ? '待授权' : '检测中'}</span>
          </div>}
          {view.hint && <p className="dvp-warning">微信发出了提醒，暂未读到对应预览。可以在后台展开微信核对。</p>}
          <div className="dvp-small-actions dvp-receive-actions">
            <button type="button" disabled={sending} onClick={() => void action({ action: 'restore', background: true })}
              title="展开微信并放到其他窗口后面，随后读取未读列表">放到后台查看</button>
            {view.source !== 'window' && <button type="button" disabled={sending}
              onClick={() => void action({ action: 'restore' })}>展开微信</button>}
            <button type="button" onClick={configure}>托盘提醒设置</button>
            {view.notifications && view.access === 'unspecified' && <button type="button" disabled={sending}
              onClick={() => void action({ action: 'authorize-notifications' })}>请求 Windows 通知权限</button>}
            {view.hint && <button type="button" disabled={sending}
              onClick={() => void action({ action: 'dismiss-hint', id: view.hint })}>忽略提醒</button>}
          </div>
          {view.access === 'denied' && <p className="dvp-muted">可在 Windows 隐私设置中检查通知访问权限。</p>}
          {feedback && view.source === 'window' && <p className="dvp-muted" role="status">{feedback}</p>}
        </>}
        {view.inbox.length > 0 && <div className="dvp-small-actions">
          {view.inbox.map(m => <button type="button" key={m.id} disabled={sending}
            aria-pressed={m.id === read?.id} onClick={() => void action({ action: 'read', id: m.id })}>选择并查看 · {m.from}</button>)}
        </div>}
        {read && view.inbox.some(m => m.id === read.id) && <p className="dvp-team-plain">{read.text}</p>}
      </div>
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
      {!jobs.length && !view.plan && !attention.length && <p className="dvp-muted">{view.jobs.length ? '这个筛选下暂无任务。' : '叫来子代理后直接派工，或说“团队协作”加上目标。'}</p>}
    </div>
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
  return <article className="dvp-team-job" data-status={job.status}>
    <div className="dvp-team-line">
      {job.plan && <b className="dvp-index">{job.plan.index}</b>}
      <strong>{job.name}</strong>
      {job.botBinding && <small>微信机器人</small>}
      <small>{new Date(job.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
      <strong className="dvp-state">{statusLabels[job.status]}</strong>
    </div>
    {!card && <p className="dvp-job-title">{job.title}</p>}
    {!card && <p className="dvp-muted">{job.step}</p>}
    <div className="dvp-team-line">
      {job.status === 'done' && job.kind !== 'wechat' &&
        <button type="button" onClick={() => void toggle()}>{value ? '收起结果' : '查看结果'}</button>}
      {!card && pending(job.status) && job.status !== 'sending' && <button type="button" disabled={busy}
        onClick={() => void action({ action: 'cancel', jobId: job.id })}>取消任务</button>}
    </div>
    {value && <Markdown text={value} />}
    {job.requests?.map(req => <DshPrompt key={req.nonce} agentId={owner} jobId={job.id} request={req} close={refresh} />)}
    {card && <div className="dvp-team-review">
      <div className="dvp-team-line">
        <strong>回复给 {card.from}</strong>
        <button type="button" disabled={busy} onClick={() => void action({ action: 'cancel', jobId: job.id })}>取消任务</button>
      </div>
      <p className="dvp-muted">{card.needsCheck ? '后台预览' : '未读预览'} · {card.original}</p>
      <p className="dvp-team-plain">{card.draft}</p>
      <div className="dvp-team-line">
        {card.needsCheck ? <>
          <span className="dvp-muted">将展开微信并放到其他窗口后面。核对未读会话后，还需单独确认发送。</span>
          <button type="button" className="dvp-primary" disabled={busy} onClick={() => void action({
            action: 'verify', jobId: job.id, nonce: card.nonce,
          })}>在后台核对微信会话</button>
        </> : <>
        <span className="dvp-muted">请核对预览和收件人。提交期间请勿操作微信。</span>
        <button type="button" className="dvp-primary" disabled={busy} onClick={() => void action({
          action: 'send', jobId: job.id, from: card.from, draft: card.draft, nonce: card.nonce,
        })}>确认发送给 {card.from}</button>
        </>}
      </div>
    </div>}
  </article>
}
