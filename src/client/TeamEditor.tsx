import React, { useState } from 'react'
import { MAX_NOTES, specialties, type Member, type Specialty } from '../shared/team'
import type { WorkspaceView } from '../shared/workspace'

type FormMember = Omit<Member, 'id'> & { id?: string }
const suggestions: Record<Specialty, string> = {
  web: '小搜', code: '小码', writing: '小文', slides: '小美', custom: '小研',
}
function newMember(index: number): FormMember {
  return { name: '', kind: 'web', duty: specialties.web.duty, persona: '',
    localVoice: [61, 45, 75, 50, 66][index % 5], cloudVoice: index % 2 ? 'stella' : 'tide' }
}

export function TeamEditor({ agent, disabled, act }: {
  agent: WorkspaceView['agent']; disabled: boolean
  act(data: Record<string, unknown>): Promise<WorkspaceView | undefined>
}) {
  const { members, wakeWord } = agent.team ?? { members: [], wakeWord: '' }
  const [word, setWord] = useState(wakeWord)
  const [semanticRouting, setSemanticRouting] = useState(agent.team?.semanticRouting !== false)
  const [draft, setDraft] = useState<FormMember>(() => newMember(members.length))
  const [message, setMessage] = useState('')
  function change(patch: Partial<FormMember>) { setDraft({ ...draft, ...patch }); setMessage('') }

  async function saveMember(remove = false) {
    const updated = await act(remove ? { action: 'remove-member', id: draft.id } : { action: 'save-member', ...draft })
    if (updated) {
      setMessage(remove ? '已移除子代理。' : '已保存，可以说“让' + draft.name + '过来”。')
      setDraft(newMember(updated.agent.team?.members.length ?? 0))
    }
  }

  return <div className="dvp-team-editor">
    <p>当前主代理是 <strong>{agent.name}</strong>。每个主代理有自己的团队。</p>
    <form onSubmit={e => {
      e.preventDefault()
      void act({ action: 'team-settings', wakeWord: word, semanticRouting }).then(result => {
        if (result) {
          setWord(result.agent.team?.wakeWord ?? '')
          setSemanticRouting(result.agent.team?.semanticRouting !== false)
          setMessage('主代理设置已保存。')
        }
      })
    }}>
      <label className="dvp-field">连续会话唤醒词
        <input value={word} maxLength={20} onChange={e => { setWord(e.target.value); setMessage('') }} disabled={disabled} placeholder="留空直接聊天，例如填写“小白小白”" />
      </label>
      <p className="dvp-muted">开启连续会话后，单独说出唤醒词开始聊天。说“先休息”回到待机。待机时仍会识别语音，云端识别会上传录音。</p>
      <div className="dvp-routing">
        <label className="dvp-toggle"><input type="checkbox" checked={semanticRouting} disabled={disabled} aria-describedby="dvp-routing-info"
          onChange={e => { setSemanticRouting(e.target.checked); setMessage('') }} />语义切换</label>
        <p>{semanticRouting ? '可以按职责找人，比如“我想跟擅长编程的那位聊聊”，也可以说“请刚才那位再来一下”。' : '可以直接点名，或在「团队任务」里点击成员切换。'}</p>
        <p className="dvp-muted" id="dvp-routing-info">开启后，当前模型会根据本次输入、团队成员姓名和职责、最近由谁接话及任务状态，在当前团队内选择接话人。判断时不会附带过往任务正文、结果或专属记忆。</p>
      </div>
      <button type="submit" disabled={disabled}>保存主代理设置</button>
    </form>

    <h3>子代理 · {members.length}</h3>
    <div className="dvp-small-actions">
      {members.map(m => <button type="button" key={m.id} disabled={disabled} aria-pressed={m.id === draft.id}
        onClick={() => { setDraft(m); setMessage('') }}>{m.name} · {specialties[m.kind].label}</button>)}
      <button type="button" disabled={disabled} aria-pressed={!draft.id} onClick={() => { setDraft(newMember(members.length)); setMessage('') }}>＋ 新增子代理</button>
    </div>
    {message && <p className="dvp-muted" role="status">{message}</p>}
    <form onSubmit={e => { e.preventDefault(); void saveMember() }}>
      {!draft.id && !draft.name && <div>
        <p className="dvp-muted">选一个模板填入名字和职责，修改后点「添加子代理」。职责写得越具体，越容易找到合适的人。</p>
        <div className="dvp-small-actions">
          {(Object.keys(suggestions) as Specialty[]).filter(kind => !members.some(m => m.name === suggestions[kind])).map(kind =>
            <button type="button" key={kind} disabled={disabled} onClick={() => change({ name: suggestions[kind], kind,
              duty: specialties[kind].duty || '整理实验记录，对照原始数据核验结论并标出不确定项。' })}>
              {kind === 'custom' ? '科研辅助' : specialties[kind].label}
            </button>)}
        </div>
      </div>}
      <div className="dvp-field-grid">
        <label>子代理名字<input value={draft.name} required maxLength={24} disabled={disabled} placeholder="如 小搜" onChange={e => change({ name: e.target.value })} /></label>
        <label>工作类型<select disabled={disabled} value={draft.kind} onChange={e => {
          const kind = e.target.value as Specialty
          change({ kind, duty: draft.duty === specialties[draft.kind].duty || !draft.duty ? specialties[kind].duty : draft.duty })
        }}>{Object.entries(specialties).map(([kind, { label }]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
      </div>
      <label className="dvp-field">工作职责<textarea rows={2} required value={draft.duty} maxLength={1200} disabled={disabled}
        placeholder="平时负责什么，要交付什么，怎么验证" onChange={e => change({ duty: e.target.value })} /></label>
      <label className="dvp-field">子代理人格<textarea rows={2} value={draft.persona} maxLength={1800} disabled={disabled}
        placeholder="称呼、性格、回复风格" onChange={e => change({ persona: e.target.value })} /></label>
      <div className="dvp-notes">
        <label className="dvp-field">专属记忆<textarea rows={3} maxLength={MAX_NOTES} value={draft.notes ?? ''} disabled={disabled}
          placeholder="例如，交付报告时附上原始数据路径，日期使用年、月、日。" onChange={e => change({ notes: e.target.value })} /></label>
        <div className="dvp-team-line">
          <span className="dvp-muted">仅提供给这位成员的工作模型。也可说“让{draft.name || '小文'}记住…”</span>
          <small>{draft.notes?.length ?? 0} / {MAX_NOTES}</small>
          <button type="button" disabled={disabled || !draft.notes} onClick={() => change({ notes: '' })}>清空笔记</button>
        </div>
        <label className="dvp-toggle"><input type="checkbox" disabled={disabled} checked={draft.recallLast !== false}
          onChange={e => change({ recallLast: e.target.checked })} />单独派工时参考同一目录内上次的结果</label>
      </div>
      <div className="dvp-field-grid">
        <label>本机音色<select disabled={disabled} value={draft.localVoice} onChange={e => change({ localVoice: Number(e.target.value) })}>
          {Array.from({ length: 100 }, (_, index) => index + 3).map(n => <option value={n} key={n}>{n >= 58 ? '中文男声 ' : '中文女声 '}{n}</option>)}
        </select></label>
        <label>云端音色<select disabled={disabled} value={draft.cloudVoice} onChange={e => change({ cloudVoice: e.target.value === 'tide' ? 'tide' : 'stella' })}>
          <option value="stella">Stella · 女声</option><option value="tide">Tide · 男声</option>
        </select></label>
      </div>
      <p className="dvp-muted">子代理使用主代理当前的工作目录。工作职责会用作提示词，可用工具和权限由 DSH 决定。</p>
      <div className="dvp-small-actions">
        <button type="submit" className="dvp-primary" disabled={disabled || !draft.name.trim() || !draft.duty.trim()}>{draft.id ? '保存子代理' : '添加子代理'}</button>
        {draft.id && <button type="button" disabled={disabled} onClick={() => {
          if (window.confirm('移除“' + draft.name + '”？已有任务记录保留。')) void saveMember(true)
        }}>移除子代理</button>}
      </div>
    </form>
  </div>
}
