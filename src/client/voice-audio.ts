import { SAMPLE_RATE } from '../shared/contract'

export const microphoneOptions: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
}

export interface VoiceAudio {
  finish(): Promise<ArrayBuffer>
  play(wav: string): Promise<void>
  dispose(): void
}

export async function startVoiceAudio(signal: AbortSignal): Promise<VoiceAudio> {
  signal.throwIfAborted()
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('当前 DSH 页面不支持录音。')
  }

  const context = new AudioContext()
  // 在用户点击的这一刻解锁输出，稍后的模型回复可以直接播放。
  const audioReady = context.resume()
  void audioReady.catch(() => {})
  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  let disposed = false

  function releaseInput(): void {
    stream?.getTracks().forEach((track) => track.stop())
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    signal.removeEventListener('abort', dispose)
    if (recorder?.state === 'recording') recorder.stop()
    releaseInput()
    void context.close().catch(() => {})
  }

  signal.addEventListener('abort', dispose, { once: true })

  try {
    stream = await navigator.mediaDevices.getUserMedia(microphoneOptions)
    signal.throwIfAborted()
    recorder = new MediaRecorder(stream)
    const recording = recorder
    const chunks: Blob[] = []
    recording.ondataavailable = ({ data }) => {
      if (data.size) chunks.push(data)
    }
    const captured = new Promise<Blob>((resolve, reject) => {
      recording.onstop = () => resolve(new Blob(chunks, { type: recording.mimeType }))
      recording.onerror = () => reject(new Error('录音设备报告错误。'))
    })
    void captured.catch(() => {})
    recording.start()

    return {
      async finish() {
        if (recording.state === 'recording') recording.stop()
        releaseInput()
        const audio = await captured
        signal.throwIfAborted()
        if (!audio.size) throw new Error('未录到声音，请重新录音。')
        const decoded = await context.decodeAudioData(await audio.arrayBuffer())
        return toPcm(decoded, signal)
      },
      async play(wav) {
        await audioReady
        await playVoice(context, wav, signal)
      },
      dispose,
    }
  } catch (error) {
    releaseInput()
    dispose()
    throw error
  }
}

export async function playVoice(context: AudioContext, wav: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const bytes = Uint8Array.from(atob(wav), (char) => char.charCodeAt(0))
  const buffer = await context.decodeAudioData(bytes.buffer)
  return playBuffer(context, buffer, signal)
}

async function playBuffer(context: AudioContext, buffer: AudioBuffer, signal: AbortSignal, when?: number): Promise<void> {
  signal.throwIfAborted()
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)

  await new Promise<void>((resolve, reject) => {
    function release() {
      signal.removeEventListener('abort', cancel)
      source.onended = null
      source.disconnect()
    }
    function cancel() {
      release()
      source.stop()
      reject(signal.reason)
    }
    source.onended = () => {
      release()
      resolve()
    }
    try {
      source.start(when)
      signal.addEventListener('abort', cancel, { once: true })
    } catch (error) {
      release()
      reject(error)
    }
  })
}

/** Decode ahead and schedule adjacent phrases on the audio clock to avoid decode gaps. */
export class StreamingPlayback {
  private until = 0
  private pending: Promise<void>[] = []
  constructor(
    private readonly context: AudioContext,
    private readonly signal: AbortSignal,
    private readonly onError: (error: unknown) => void,
  ) {}

  async enqueue(wav: string) {
    this.signal.throwIfAborted()
    const bytes = Uint8Array.from(atob(wav), (char) => char.charCodeAt(0))
    const buffer = await this.context.decodeAudioData(bytes.buffer)
    this.signal.throwIfAborted()
    const when = Math.max(this.context.currentTime, this.until)
    this.until = when + buffer.duration
    const playing = playBuffer(this.context, buffer, this.signal, when)
    void playing.catch(this.onError)
    this.pending.push(playing)
    if (this.pending.length >= 3) await this.pending.shift()
  }

  async finish() { await Promise.all(this.pending) }
}

async function toPcm(audio: AudioBuffer, signal: AbortSignal): Promise<ArrayBuffer> {
  const frames = Math.ceil(audio.duration * SAMPLE_RATE)
  if (frames < SAMPLE_RATE / 4) throw new Error('录音不到四分之一秒，请重新录音。')

  const renderer = new OfflineAudioContext(1, frames, SAMPLE_RATE)
  const source = renderer.createBufferSource()
  source.buffer = audio
  source.connect(renderer.destination)
  source.start()
  const waveform = (await renderer.startRendering()).getChannelData(0)
  signal.throwIfAborted()

  const buffer = new ArrayBuffer(waveform.length * 2)
  const pcm = new DataView(buffer)
  waveform.forEach((sample, index) => {
    pcm.setInt16(index * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true)
  })
  return buffer
}
