import React, { useEffect, useState } from 'react'
import { MAX_PERSONA_CHARS, type AgentState } from '../shared/contract'

interface AgentSettingsProps {
  agent?: AgentState
  disabled: boolean
  onSave(persona: string): Promise<boolean>
}

export function AgentSettings({ agent, disabled, onSave }: AgentSettingsProps) {
  const persona = agent?.persona ?? ''
  const [draft, setDraft] = useState(persona)

  useEffect(() => { setDraft(persona) }, [persona])

  return (
    <details className="dvp-key">
      <summary>人格提示词 <span>{persona ? '使用自定义人格' : '使用默认桌宠人格'}</span></summary>
      <form onSubmit={(event) => {
        event.preventDefault()
        const prompt = draft.trim()
        void onSave(prompt).then((saved) => { if (saved) setDraft(prompt) })
      }}>
        <label className="dvp-field">
          用一句话描述桌宠的称呼、性格和说话方式
          <textarea rows={5} value={draft} maxLength={MAX_PERSONA_CHARS} disabled={disabled}
            placeholder="例如：你叫小墨，说话简短、稳重，每次称呼我为队长。"
            onChange={(event) => setDraft(event.target.value)} />
        </label>
        <p className="dvp-muted">保存后开启新对话。留空保存可恢复默认人格。</p>
        <div className="dvp-small-actions">
          <button type="submit" disabled={disabled || draft.trim() === persona}>保存人格</button>
        </div>
      </form>
    </details>
  )
}
