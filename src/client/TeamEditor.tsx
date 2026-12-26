import React, { useState } from 'react'
import { MAX_NOTES, specialties, type Member, type Specialty } from '../shared/team'
import type { WorkspaceView } from '../shared/workspace'

type FormMember = Omit<Member, 'id'> & { id?: string }
const suggestions: Partial<Record<Specialty, string>> = {
  wechat: '小微', web: '小搜', code: '小码', writing: '小文', slides: '小美', custom: '小研',
}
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
  const [background, setBackground] = useState(!!agent.team?.background)
  const [tray, setTray] = useState(!!agent.team?.tray)
  const [notifications, setNotifications] = useState(!!agent.team?.notifications)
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
      void act({ action: 'team-settings', wakeWord: word, wechat: listen, background: listen && background,
        tray: listen && tray, notifications: listen && tray && notifications }).then(result => {
        if (result) {
          setMessage('主代理设置已保存。')
          setTray(!!result.agent.team?.tray)
          setNotifications(!!result.agent.team?.notifications)
          setBackground(!!result.agent.team?.background)
        }
      })
    }}>
      <label className="dvp-field">连续会话唤醒词
        <input value={word} maxLength={20} onChange={e => setWord(e.target.value)} disabled={disabled} placeholder="留空直接聊天，例如填写“小白小白”" />
      </label>
      <p className="dvp-muted">开启连续会话后，单独说出唤醒词开始聊天。说“先休息”回到待机。待机时仍会识别语音，云端识别会上传录音。</p>
      <label className="dvp-toggle"><input type="checkbox" checked={listen} disabled={disabled} onChange={e => setListen(e.target.checked)} />连接电脑版微信，提醒未读消息</label>
      {listen && <div className="dvp-tray-settings">
        <label className="dvp-toggle"><input type="checkbox" checked={tray} disabled={disabled}
          onChange={e => setTray(e.target.checked)} />启用托盘提醒</label>
        <p className="dvp-muted">最小化时尝试读取微信会话控件。收进托盘时可监听微信闪烁，只有闪烁时无法判断发件人。轮询不会弹出微信。</p>
        {tray && <>
          <label className="dvp-toggle"><input type="checkbox" checked={notifications} disabled={disabled}
            onChange={e => setNotifications(e.target.checked)} />从 Windows 通知读取微信预览</label>
          <p className="dvp-muted">Windows 通知权限覆盖所有应用。插件在本机筛选来源，只读取个人微信通知内容。若微信没有向通知中心提供预览，可在团队任务中点“放到后台查看”。</p>
        </>}
        <label className="dvp-toggle"><input type="checkbox" checked={background} disabled={disabled}
          onChange={e => setBackground(e.target.checked)} />关闭桌宠面板后继续检查未读消息</label>
        <p className="dvp-muted">需要 DSH 继续运行。面板关闭时不录音、不播报。断开微信会关闭上述选项。</p>
      </div>}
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
      {!draft.id && !draft.name && <div>
        <p className="dvp-muted">选一个模板填入名字和职责，修改后点「添加子代理」。微信回复单独派工，其他成员可以参与团队协作。</p>
        <div className="dvp-small-actions">
          {(Object.keys(suggestions) as Specialty[]).filter(kind => !members.some(m => m.name === suggestions[kind])).map(kind =>
            <button type="button" key={kind} disabled={disabled} onClick={() => change({ name: suggestions[kind], kind,
              duty: specialties[kind].duty || '整理实验记录，对照原始数据核验结论并标出不确定项。' })}>
              {kind === 'custom' ? '科研辅助' : specialties[kind].label}
            </button>)}
        </div>
      </div>}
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
      {draft.kind !== 'wechat' && <div className="dvp-notes">
        <label className="dvp-field">专属记忆<textarea rows={3} maxLength={MAX_NOTES} value={draft.notes ?? ''} disabled={disabled}
          placeholder="例如，交付报告时附上原始数据路径，日期使用年、月、日。" onChange={e => change({ notes: e.target.value })} /></label>
        <div className="dvp-team-line">
          <span className="dvp-muted">仅提供给这位成员的工作模型。也可说“让{draft.name || '小文'}记住…”</span>
          <small>{draft.notes?.length ?? 0} / {MAX_NOTES}</small>
          <button type="button" disabled={disabled || !draft.notes} onClick={() => change({ notes: '' })}>清空笔记</button>
        </div>
        <label className="dvp-toggle"><input type="checkbox" disabled={disabled} checked={draft.recallLast !== false}
          onChange={e => change({ recallLast: e.target.checked })} />单独派工时参考同一目录内上次的结果</label>
      </div>}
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
