import React, { useEffect, useRef, useState } from 'react'
import {
  MAX_SECONDS, MODELS_PATH, TURN_PATH, type ModelCatalog, type VoiceReply,
} from '../shared/contract'
import { startVoiceAudio, type VoiceAudio } from './voice-audio'

type Phase = 'idle' | 'opening' | 'recording' | 'processing' | 'speaking'

interface Round {
  controller: AbortController
  audio?: VoiceAudio
  deadline?: ReturnType<typeof setTimeout>
  submitted: boolean
}

const labels: Record<Phase, string> = {
  idle: '',
  opening: '正在打开麦克风…',
  recording: '正在录音，最多 15 秒。',
  processing: '正在识别语音、生成回复并合成声音…',
  speaking: '正在播放回答…',
}

interface ConversationProps {
  disabled: boolean
  onActiveChange(active: boolean): void
}

export function VoiceConversation({ disabled, onActiveChange }: ConversationProps) {
  const active = useRef<Round | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [catalog, setCatalog] = useState<ModelCatalog>()
  const [requested, setRequested] = useState('')
  const [model, setModel] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [result, setResult] = useState<VoiceReply>()
  const [error, setError] = useState('')

  useEffect(() => () => {
    const round = active.current
    active.current = null
    if (round) closeRound(round)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setCatalogError('')
    const params = new URLSearchParams(requested ? { provider: requested } : {})
    void getJson<ModelCatalog>(MODELS_PATH + '?' + params, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    }).then((data) => {
      if (controller.signal.aborted) return
      setCatalog(data)
      setModel((previous) => data.models.some(({ id }) => id === previous)
        ? previous
        : (data.models.find(({ id, name }) => /flash/i.test(id + name))?.id ?? data.models[0]?.id ?? ''))
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setCatalogError(message(cause))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [requested, attempt])

  function complete(round: Round) {
    if (active.current !== round) return
    active.current = null
    closeRound(round)
    onActiveChange(false)
    setPhase('idle')
  }

  async function start() {
    if (disabled || active.current || !catalog?.speechReady || !catalog.provider || !model) return
    const round: Round = { controller: new AbortController(), submitted: false }
    active.current = round
    onActiveChange(true)
    setError('')
    setResult(undefined)
    setPhase('opening')
    try {
      round.audio = await startVoiceAudio(round.controller.signal)
      if (active.current !== round) {
        round.audio.dispose()
        return
      }
      setPhase('recording')
      round.deadline = setTimeout(() => void finish(), MAX_SECONDS * 1000)
    } catch (cause) {
      if (active.current !== round) return
      setError(message(cause))
      complete(round)
    }
  }

  async function finish() {
    const round = active.current
    if (!round?.audio || round.submitted || !catalog) return
    round.submitted = true
    clearTimeout(round.deadline)
    setPhase('processing')
    try {
      const pcm = await round.audio.finish()
      const params = new URLSearchParams({ provider: catalog.provider, model })
      const answer = await getJson<VoiceReply>(TURN_PATH + '?' + params, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Voice-Pet-Request': 'turn' },
        body: pcm,
        signal: AbortSignal.any([round.controller.signal, AbortSignal.timeout(95_000)]),
      })
      if (active.current !== round) return
      setResult(answer)
      if (answer.audio) {
        setPhase('speaking')
        await round.audio.play(answer.audio)
      }
    } catch (cause) {
      if (active.current === round) setError(message(cause))
    } finally {
      complete(round)
    }
  }

  return (
    <section aria-label="语音对话" style={{ display: 'grid', gap: '12px', maxWidth: '720px' }}>
      <p style={{ margin: 0 }}>点「开始录音」后说话，再点「结束并发送」。录音在本机识别，仅将转写发送给所选 DSH 模型。</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
        <label>
          服务商{' '}
          <select value={catalog?.provider ?? ''} disabled={loading || phase !== 'idle'}
            onChange={(event) => setRequested(event.target.value)}>
            {(catalog?.providers ?? []).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>
          模型{' '}
          <select value={model} disabled={loading || phase !== 'idle'}
            onChange={(event) => setModel(event.target.value)}>
            {(catalog?.models ?? []).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button type="button" disabled={loading || phase !== 'idle'} onClick={() => setAttempt(attempt + 1)}>
          刷新
        </button>
      </div>
      {loading && <span role="status">正在读取 DSH 模型…</span>}
      {catalogError && <span role="alert">{catalogError}</span>}
      {!loading && !catalogError && !model && <span role="status">请选择或配置一个可用的 DSH 模型。</span>}
      {catalog && !catalog.speechReady && <span role="status">请在工程目录执行 npm run setup:models，然后刷新。</span>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
        <button type="button" disabled={disabled || loading || !!catalogError || !catalog?.speechReady || !model || phase !== 'idle'}
          onClick={() => void start()}>开始录音</button>
        <button type="button" disabled={phase !== 'recording'} onClick={() => void finish()}>结束并发送</button>
        <button type="button" disabled={phase === 'idle'} onClick={() => {
          if (active.current) complete(active.current)
        }}>{phase === 'speaking' ? '停止播报' : '取消'}</button>
        <span role="status">{labels[phase]}</span>
      </div>
      {(error || result?.error) && <span role="alert">{error || result?.error}</span>}
      {result?.transcript && <div><strong>你说</strong><p>{result.transcript}</p></div>}
      {result?.reply && <div><strong>桌宠</strong><p style={{ whiteSpace: 'pre-wrap' }}>{result.reply}</p></div>}
    </section>
  )
}

function closeRound(round: Round): void {
  clearTimeout(round.deadline)
  round.controller.abort()
  round.audio?.dispose()
}

async function getJson<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: 'no-store' })
  const body = await response.json()
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'DSH 请求失败。')
  return body as T
}

function message(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return '请允许 DSH 使用麦克风或播放音频。'
  return error instanceof Error ? error.message : '操作失败，请重试。'
}
