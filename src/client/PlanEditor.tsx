import React, { useState } from 'react'
import { MAX_STEPS, pending, specialties, type PlanStep, type PlanView, type TeamView } from '../shared/team'

interface Props {
  plan: PlanView
  view: TeamView
  busy: boolean
  action(data: Record<string, unknown>): Promise<void>
}

export function PlanEditor({ plan, view, busy, action }: Props) {
  const [steps, setSteps] = useState(plan.steps ?? [])
  const members = view.members.filter(m => plan.members.includes(m.id))
  const occupied = (id: string) => view.jobs.some(job => job.memberId === id && pending(job.status))
  function edit(i: number, patch: Partial<PlanStep>) {
    setSteps(list => list.map((s, n) => n === i ? { ...s, ...patch } : s))
  }
  function remove(i: number) {
    setSteps(list => list.filter((_, n) => n !== i).map(s => ({
      ...s, after: s.after.filter(n => n !== i + 1).map(n => n > i + 1 ? n - 1 : n),
    })))
  }
  const conflict = steps.some(s => occupied(s.memberId))
  return <section className="dvp-plan" aria-label="协作分工">
    <div className="dvp-team-line">
      <strong>{plan.steps ? '核对分工' : '正在拆分任务…'}</strong>
      <span className="dvp-muted">{plan.model}</span>
      <button type="button" disabled={busy} onClick={() => void action({ action: 'discard-plan', planId: plan.id })}>放弃计划</button>
    </div>
    <p className="dvp-goal">{plan.goal}</p>
    <p className="dvp-muted">{plan.cwd ? '工作目录 · ' + plan.cwd : '仅生成文字，无法调用工具或创建文件。'}</p>
    {plan.warning && <p className="dvp-warning">{plan.warning}</p>}
    {plan.steps && <>
      {steps.map((s, i) => <div className="dvp-plan-step" key={i}>
        <div className="dvp-team-line">
          <b className="dvp-index">{i + 1}</b>
          <select disabled={busy} value={s.memberId} aria-label={'第 ' + (i + 1) + ' 步负责人'}
            onChange={e => edit(i, { memberId: e.target.value })}>
            {members.map(m => <option value={m.id} key={m.id}>{m.name} · {specialties[m.kind].label}{occupied(m.id) ? '（忙碌）' : ''}</option>)}
          </select>
          {steps.length > 1 && <button type="button" aria-label={'移除第 ' + (i + 1) + ' 步'} disabled={busy} onClick={() => remove(i)}>移除</button>}
        </div>
        <textarea aria-label={'第 ' + (i + 1) + ' 步任务'} disabled={busy} value={s.input} rows={3} maxLength={1200}
          placeholder="说明工作内容、交付物和验收要求" onChange={e => edit(i, { input: e.target.value })} />
        {i > 0 && <div className="dvp-deps">
          <span>{s.after.length ? '等候并读取' : '独立执行'}</span>
          {steps.slice(0, i).map((_, k) => <label key={k}>
            <input type="checkbox" checked={s.after.includes(k + 1)} disabled={busy}
              aria-label={'第 ' + (i + 1) + ' 步接收第 ' + (k + 1) + ' 步结果'}
              onChange={e => edit(i, { after: e.target.checked ? [...s.after, k + 1] : s.after.filter(n => n !== k + 1) })} />
            第 {k + 1} 步</label>)}
        </div>}
      </div>)}
      {steps.length < MAX_STEPS && <button type="button" disabled={busy} className="dvp-add-step" onClick={() => {
        const member = members.find(m => !steps.some(s => s.memberId === m.id)) ?? members[0]
        setSteps([...steps, { memberId: member.id, input: '', after: [steps.length] }])
      }}>＋ 添加步骤</button>}
      <p className="dvp-muted">勾选后会等对应步骤完成，再把结果交给该成员。不同成员可并行，请避免同时修改同一文件。{plan.cwd && '确认后可使用 DSH 工具。'}</p>
      {conflict && <p className="dvp-warning">有成员正忙，请改派或稍后再开始。</p>}
      <button type="button" className="dvp-primary" disabled={busy || conflict || steps.some(s => !s.input.trim())}
        onClick={() => void action({ action: 'start-plan', planId: plan.id, steps })}>确认执行 {steps.length} 步</button>
    </>}
  </section>
}
