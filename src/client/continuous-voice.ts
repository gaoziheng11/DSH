import { LISTEN_PATH, VAD_FRAME_BYTES, WORKLET_PATH, type VoiceReply } from '../shared/contract'
import { getJson } from './panel-api'
import { microphoneOptions, playVoice } from './voice-audio'
import { VoiceActivity } from './voice-activity'
import { appendTranscript, cancelVoiceTurn, replyToText, transcribeSegment, type VoiceTurnOptions } from './voice-turn-api'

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
  submitted: boolean
  segments: Promise<string>
  pending: number
}

const silence = new ArrayBuffer(VAD_FRAME_BYTES)
// Cold GPU model loading can briefly stall audio traffic on Windows.
const maxQueuedFrames = 128

export async function startContinuousVoice(settings: Settings, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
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
    if (round.submitted) cancelVoiceTurn(round.id)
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

  const activity = new VoiceActivity({
    start() {
      cancelRound()
      round = {
        id: crypto.randomUUID(), controller: new AbortController(),
        submitted: false, pending: 0, segments: Promise.resolve(''),
      }
      update('recording')
    },
    segment(pcm) {
      const current = round
      if (!current) return
      if (current.pending >= 8) {
        failRound(current, new Error('语音识别未能跟上录音，请稍后再说。'))
        return
      }
      current.pending++
      current.segments = current.segments.then(async (previous) => appendTranscript(previous,
        await transcribeSegment(pcm, settings.speech.asr, current.controller.signal),
      )).finally(() => current.pending--)
      void current.segments.catch((error: unknown) => failRound(current, error))
    },
    end() {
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
    try {
      const transcript = await current.segments
      if (signal.aborted || current !== round) return
      if (!transcript) {
        settings.error(new Error('这次没有听清，请再说一次。'))
        return
      }
      current.submitted = true
      const reply = await replyToText(transcript, {
        ...settings, reasoningEffort: settings.getReasoningEffort(),
      }, current.id, current.controller.signal)
      current.submitted = false
      if (signal.aborted || current !== round) return
      settings.result(reply)
      if (reply.audio) {
        update('speaking')
        try {
          await playVoice(context, reply.audio, current.controller.signal)
        } finally {
          if (current === round) playbackEnded = performance.now()
        }
      }
    } catch (error) {
      failRound(current, error)
    } finally {
      if (!signal.aborted && current === round) {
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
