import { MAX_TRANSCRIPT_CHARS, LISTEN_PATH, VAD_FRAME_BYTES, WORKLET_PATH, type VoiceReply } from '../shared/contract'
import { getJson } from './panel-api'
import { microphoneOptions, StreamingPlayback } from './voice-audio'
import { VoiceActivity } from './voice-activity'
import { cancelVoiceTurn, type VoiceTurnOptions } from './voice-turn-api'

import { closeOnlineAsr, onlineAsr, streamReply } from './streaming-api'

export type ContinuousPhase = 'listening' | 'recording' | 'processing' | 'speaking'

interface Settings extends VoiceTurnOptions {
  interrupt: boolean
  getReasoningEffort(): string | undefined
  phase(value: ContinuousPhase): void
  result(answer: VoiceReply): void
  error(error: unknown): void
  disconnected(error: unknown): void
}

interface Round {
  controller: AbortController
  id: string
  segments: Promise<void>
  frames: ArrayBuffer[]
  pending: number
  sequence: number
  transcript: string
  ended: boolean
  draft?: { controller: AbortController; id: string }
  timer?: ReturnType<typeof setTimeout>
}

const silence = new ArrayBuffer(VAD_FRAME_BYTES)
// Cold GPU model loading can briefly stall audio traffic on Windows.
const maxQueuedFrames = 128

export async function startContinuousVoice(settings: Settings, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  if (settings.speech.asr !== 'local') throw new Error('连续流式对话需要选择本机在线识别；云端 ASR 可用于手动录音。')
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
    throw new Error('当前 DSH 页面不支持连续录音。')
  }

  const context = new AudioContext({ latencyHint: 'interactive' })
  const ready = context.resume()
  void ready.catch(() => {})
  const listenPath = LISTEN_PATH + '?' + new URLSearchParams({ session: crypto.randomUUID() })
  const queue: ArrayBuffer[] = []
  let checking = false
  let stream: MediaStream | undefined
  let input: MediaStreamAudioSourceNode | undefined
  let mic: AudioWorkletNode | undefined
  let started = false
  let round: Round | undefined
  let phase: ContinuousPhase = 'listening'
  let playbackEnded = 0

  function update(value: ContinuousPhase) {
    phase = value
    settings.phase(value)
  }

  function cancelRound() {
    if (!round) return
    round.controller.abort()
    cancelVoiceTurn(round.id)
    closeOnlineAsr(round.id)
    cancelDraft(round)
    round = undefined
  }

  function dispose() {
    signal.removeEventListener('abort', dispose)
    cancelRound()
    queue.length = 0
    input?.disconnect()
    if (mic) {
      mic.port.onmessage = null
      mic.port.close()
      mic.disconnect()
    }
    stream?.getTracks().forEach((track) => track.stop())
    void context.close().catch(() => {})
    if (started) void fetch(listenPath, {
      method: 'DELETE', headers: { 'X-Voice-Pet-Request': 'listen' }, keepalive: true,
    }).catch(() => {})
  }

  function cancelDraft(current: Round) {
    clearTimeout(current.timer)
    if (current.draft) {
      current.draft.controller.abort()
      cancelVoiceTurn(current.draft.id)
      current.draft = undefined
    }
  }

  function partial(current: Round, transcript: string) {
    if (round !== current || current.controller.signal.aborted) return
    if (transcript.length > MAX_TRANSCRIPT_CHARS) throw new Error('本轮语音过长，请分成几轮。')
    if (current.transcript === transcript) return
    current.transcript = transcript
    settings.result({ transcript, reply: '' })
    cancelDraft(current)
    if (current.ended || !transcript) return
    // Chat APIs cannot append input to an in-flight prompt: replace the speculative
    // generation whenever the online hypothesis changes. Never speak or remember drafts.
    current.timer = setTimeout(() => {
      if (round !== current || current.ended) return
      const draft = { controller: new AbortController(), id: crypto.randomUUID() }
      current.draft = draft
      void streamReply(transcript, { ...settings, reasoningEffort: settings.getReasoningEffort() },
        draft.id, AbortSignal.any([current.controller.signal, draft.controller.signal]), async () => {}, true,
      ).catch(() => { /* Final generation reports actionable errors. */ })
    }, 350)
  }

  function sendFrames(current: Round, final = false) {
    if (!final && current.frames.length < 3) return
    const pcm = new Uint8Array(current.frames.length * VAD_FRAME_BYTES)
    current.frames.forEach((frame, i) => pcm.set(new Uint8Array(frame), i * VAD_FRAME_BYTES))
    current.frames = []
    if (++current.pending > 32) {
      failRound(current, new Error('在线识别跟不上录音，请检查本机负载。'))
      return
    }
    const sequence = current.sequence++
    current.segments = current.segments.then(async () => {
      current.controller.signal.throwIfAborted()
      const result = await onlineAsr(current.id, sequence, pcm.buffer, final, current.controller.signal)
      partial(current, result.transcript)
    }).finally(() => current.pending--)
    void current.segments.catch((error: unknown) => failRound(current, error))
  }

  const activity = new VoiceActivity({
    start() {
      cancelRound()
      round = {
        id: crypto.randomUUID(), controller: new AbortController(), segments: Promise.resolve(),
        frames: [], pending: 0, sequence: 0, transcript: '', ended: false,
      }
      update('recording')
    },
    frame(pcm) {
      if (!round) return
      round.frames.push(pcm)
      sendFrames(round)
    },
    segment() {},
    end() {
      if (!round) return
      round.ended = true
      cancelDraft(round)
      sendFrames(round, true)
      if (round) void answer(round)
    },
  })

  function failRound(current: Round, error: unknown) {
    if (signal.aborted || round !== current || current.controller.signal.aborted) return
    cancelRound()
    activity.clear()
    settings.error(error)
    update('listening')
  }

  async function answer(current: Round) {
    update('processing')
    const playback = new StreamingPlayback(context, current.controller.signal, (error) => failRound(current, error))
    let replyText = ''
    try {
      await current.segments
      current.controller.signal.throwIfAborted()
      if (round !== current) return
      if (!current.transcript) throw new Error('这次没有听清，请再说一次。')
      const reply = await streamReply(current.transcript, {
        ...settings, reasoningEffort: settings.getReasoningEffort(),
      }, current.id, current.controller.signal, async (event) => {
        if (round !== current) return
        if (event.type === 'text') {
          replyText += event.delta
          settings.result({ transcript: current.transcript, reply: replyText })
        } else if (event.type === 'audio') {
          update('speaking')
          await playback.enqueue(event.audio)
        }
      })
      await playback.finish()
      if (round === current) settings.result(reply)
    } catch (error) {
      failRound(current, error)
    } finally {
      if (!signal.aborted && current === round) {
        playbackEnded = performance.now()
        round = undefined
        update('listening')
      }
    }
  }

  async function detect() {
    checking = true
    try {
      while (queue.length && !signal.aborted) {
        const frame = queue.shift()!
        const muted = (phase === 'speaking' && !settings.interrupt) || performance.now() - playbackEnded < 240
        const { speech } = await getJson<{ speech: boolean }>(listenPath, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'X-Voice-Pet-Request': 'listen' },
          body: muted ? silence : frame,
          signal: AbortSignal.any([signal, AbortSignal.timeout(9500)]),
        })
        if (signal.aborted) return
        const playing = phase === 'speaking'
        if (muted || (playing && !settings.interrupt)) activity.clear()
        else activity.feed(frame, speech && (!playing || audible(frame)), playing ? 3 : 2)
      }
    } catch (error) {
      if (!signal.aborted) settings.disconnected(error)
    } finally {
      checking = false
    }
  }

  signal.addEventListener('abort', dispose, { once: true })
  try {
    stream = await navigator.mediaDevices.getUserMedia(microphoneOptions)
    signal.throwIfAborted()
    for (const track of stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (!signal.aborted) settings.disconnected(new Error('麦克风已断开。'))
      }, { once: true })
    }
    await Promise.all([context.audioWorklet.addModule(WORKLET_PATH), ready])
    signal.throwIfAborted()
    input = context.createMediaStreamSource(stream)
    mic = new AudioWorkletNode(context, 'dsh-voice-pet-microphone', { channelCount: 1, channelCountMode: 'explicit' })
    mic.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (queue.length >= maxQueuedFrames) {
        settings.disconnected(new Error('本机人声检测响应太慢，请重新开启连续对话。'))
        return
      }
      queue.push(data)
      if (!checking) void detect()
    }
    mic.addEventListener('processorerror', () => {
      if (!signal.aborted) settings.disconnected(new Error('实时录音模块已停止。'))
    })
    // Worklet 输出全为零，麦克风声音不会经由这条连接播出。
    input.connect(mic).connect(context.destination)
    started = true
    update('listening')
  } catch (error) {
    dispose()
    throw error
  }
}

function audible(pcm: ArrayBuffer): boolean {
  const samples = new Int16Array(pcm)
  let squared = 0
  for (const value of samples) squared += (value / 32768) ** 2
  return Math.sqrt(squared / samples.length) >= 0.012
}
