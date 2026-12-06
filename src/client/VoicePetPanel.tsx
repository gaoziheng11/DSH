import React, { useEffect, useRef, useState } from 'react'
import { HEALTH_PATH, PANEL_ID, type HostHealth } from '../shared/contract'
import { checkMicrophone, playTestTone } from './audio-check'
import { VoiceConversation } from './VoiceConversation'
import { styles } from './styles'

type Probe = (signal: AbortSignal) => Promise<string>
type ProbeId = 'host' | 'microphone' | 'speaker'

const checks: { id: ProbeId; label: string; run: Probe }[] = [
  { id: 'host', label: '检查 Host', run: checkHost },
  { id: 'microphone', label: '检查麦克风', run: checkMicrophone },
  { id: 'speaker', label: '播放测试音', run: playTestTone },
]

export function VoicePetPanel() {
  const active = useRef<AbortController | null>(null)
  const [voiceActive, setVoiceActive] = useState(false)
  const [running, setRunning] = useState<ProbeId | null>(null)
  const [results, setResults] = useState<Partial<Record<ProbeId, string>>>({})

  useEffect(() => () => active.current?.abort(), [])

  async function runCheck(id: ProbeId, run: Probe): Promise<void> {
    if (voiceActive || active.current) return
    const controller = new AbortController()
    active.current = controller
    setRunning(id)

    try {
      const result = await run(controller.signal)
      if (!controller.signal.aborted) setResults((previous) => ({ ...previous, [id]: result }))
    } catch (error) {
      if (!controller.signal.aborted) {
        setResults((previous) => ({
          ...previous,
          [id]: '失败：' + (error instanceof Error ? error.message : String(error)),
        }))
      }
    } finally {
      active.current = null
      if (!controller.signal.aborted) setRunning(null)
    }
  }

  return (
    <section className="dvp" aria-label="语音桌宠">
      <style>{styles}</style>
      <div className="dvp-shell">
        <VoiceConversation disabled={running !== null} onActiveChange={setVoiceActive} />
        <details className="dvp-card dvp-diagnostics">
          <summary>设备检查</summary>
          <ul>
            {checks.map(({ id, label, run }) => (
              <li key={id}>
                <button type="button" disabled={voiceActive || running !== null} onClick={() => void runCheck(id, run)}>
                  {label}
                </button>
                <span className="dvp-muted" role="status">{running === id ? '检查中…' : (results[id] ?? '待检查')}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  )
}

async function checkHost(signal: AbortSignal): Promise<string> {
  const response = await fetch(HEALTH_PATH, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Host 返回 HTTP ' + response.status)

  const body: Partial<HostHealth> | null = await response.json()
  if (body?.plugin !== PANEL_ID || body.status !== 'ready') {
    throw new Error('返回内容与当前插件不匹配。')
  }
  return '插件 Host 已连接。'
}
