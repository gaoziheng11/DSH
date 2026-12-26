import React, { useState } from 'react'
import { specialties, type Member, type Specialty } from '../shared/team'
import type { WorkspaceView } from '../shared/workspace'

type FormMember = Omit<Member, 'id'> & { id?: string }
function newMember(index: number): FormMember {
  return { name: '', kind: 'wechat', duty: specialties.wechat.duty, persona: '',
    localVoice: [61, 45, 75, 50, 66][index % 5], cloudVoice: index % 2 ? 'stella' : 'tide' }
}

export function TeamEditor({ agent, disabled, act }: {
  agent: WorkspaceView['agent']; disabled: boolean
  act(data: Record<string, unknown>): Promise<WorkspaceView | undefined>
}) {
  const { members, wakeWord, wechat } = agent.team ?? { members: [], wakeWord: '', wechat: false }
  const [word, setWord] = useState(wakeWord)
  const [listen, setListen] = useState(wechat)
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
      void act({ action: 'team-settings', wakeWord: word, wechat: listen }).then(result => {
        if (result) setMessage('主代理设置已保存。')
      })
    }}>
      <label className="dvp-field">连续会话唤醒词
        <input value={word} maxLength={20} onChange={e => setWord(e.target.value)} disabled={disabled} placeholder="留空直接聊天，例如填写“小白小白”" />
      </label>
      <p className="dvp-muted">开启连续会话后，单独说出唤醒词开始聊天。说“先休息”回到待机。待机时仍会识别语音，云端识别会上传录音。</p>
      <label className="dvp-toggle"><input type="checkbox" checked={listen} disabled={disabled} onChange={e => setListen(e.target.checked)} />直连电脑版微信，提醒未读消息</label>
      <p className="dvp-muted">保持桌宠面板和微信聊天列表展开。优先读取无障碍控件，必要时自动用 Windows 中文 OCR 识别窗口。在「团队任务」查看连接状态。</p>
      <p className="dvp-muted">连续会话中先提醒来信人，问“说了什么”才读预览。云端播报会收到朗读内容，智能拟稿会将来信交给所选模型。发送前需要点击确认。</p>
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
      <div className="dvp-field-grid">
        <label>子代理名字<input value={draft.name} required maxLength={24} disabled={disabled} placeholder="如 小微" onChange={e => change({ name: e.target.value })} /></label>
        <label>工作类型<select disabled={disabled} value={draft.kind} onChange={e => {
          const kind = e.target.value as Specialty
          change({ kind, duty: draft.duty === specialties[draft.kind].duty || !draft.duty ? specialties[kind].duty : draft.duty })
        }}>{Object.entries(specialties).map(([kind, { label }]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
      </div>
      <label className="dvp-field">工作职责<textarea rows={2} required value={draft.duty} maxLength={1200} disabled={disabled}
        placeholder="平时负责什么，要交付什么，怎么验证" onChange={e => change({ duty: e.target.value })} /></label>
      <label className="dvp-field">子代理人格<textarea rows={2} value={draft.persona} maxLength={1800} disabled={disabled}
        placeholder="称呼、性格、回复风格" onChange={e => change({ persona: e.target.value })} /></label>
      <div className="dvp-field-grid">
        <label>本机音色<select disabled={disabled} value={draft.localVoice} onChange={e => change({ localVoice: Number(e.target.value) })}>
          {Array.from({ length: 100 }, (_, index) => index + 3).map(n => <option value={n} key={n}>{n >= 58 ? '中文男声 ' : '中文女声 '}{n}</option>)}
        </select></label>
        <label>云端音色<select disabled={disabled} value={draft.cloudVoice} onChange={e => change({ cloudVoice: e.target.value === 'tide' ? 'tide' : 'stella' })}>
          <option value="stella">Stella · 女声</option><option value="tide">Tide · 男声</option>
        </select></label>
      </div>
      <p className="dvp-muted">微信任务只拟稿并等你确认。其余工作使用主代理当前的 DSH 工作目录和宿主工具权限。工作职责是提示词，工具可用性由 DSH 决定。</p>
      <div className="dvp-small-actions">
        <button type="submit" className="dvp-primary" disabled={disabled || !draft.name.trim() || !draft.duty.trim()}>{draft.id ? '保存子代理' : '添加子代理'}</button>
        {draft.id && <button type="button" disabled={disabled} onClick={() => {
          if (window.confirm('移除“' + draft.name + '”？已有任务记录保留。')) void saveMember(true)
        }}>移除子代理</button>}
      </div>
    </form>
  </div>
}
