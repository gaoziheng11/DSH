import { SAMPLE_RATE, type CloudVoice, type CredentialSource } from '../shared/contract'
import { encodeWav } from './wave'

export const PLUGIN_KEY = 'DSH_VOICE_PET_DEEPSEEK_API_KEY'
const DSH_KEY = 'DEEPSEEK_API_KEY'
const origin = 'https://api.deepseek.com'
const CLOUD_SAMPLE_RATE = 24_000
const MAX_TTS_BYTES = CLOUD_SAMPLE_RATE * 2 * 90

export interface CredentialStore {
  resolve(ref: string): Promise<{ value: string } | undefined>
  describe(ref: string): Promise<{ configured: boolean; writable: boolean }>
  set(ref: string, value: string): Promise<void>
  unset(ref: string): Promise<void>
}

export async function credentialStatus(store: CredentialStore | undefined): Promise<{
  credentialSource: CredentialSource
  credentialWritable: boolean
}> {
  if (!store) return { credentialSource: 'none', credentialWritable: false }
  const [plugin, dsh] = await Promise.all([store.describe(PLUGIN_KEY), store.describe(DSH_KEY)])
  return {
    credentialSource: plugin.configured ? 'plugin' : dsh.configured ? 'dsh' : 'none',
    credentialWritable: plugin.writable,
  }
}

export async function resolveSpeechKey(store: CredentialStore | undefined): Promise<string | undefined> {
  if (!store) return undefined
  const dedicated = (await store.resolve(PLUGIN_KEY))?.value
  return dedicated || (await store.resolve(DSH_KEY))?.value
}

export class DeepSeekSpeechError extends Error {}

export async function transcribeDeepSeek(pcm: Buffer, key: string, signal: AbortSignal): Promise<string> {
  const audio = new Blob([new Uint8Array(encodeWav(pcm, SAMPLE_RATE))], { type: 'audio/wav' })
  const body = new FormData()
  body.set('file', audio, 'speech.wav')
  return await speechRequest('asr', key, signal, async (requestSignal) => {
    const response = await fetch(origin + '/v1/tools/asr', {
      method: 'POST', body, signal: requestSignal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
    })
    assertResponse(response, '识别')
    const payload: unknown = await response.json()
    if (!payload || typeof payload !== 'object' || !('text' in payload) || typeof payload.text !== 'string') {
      throw new DeepSeekSpeechError('DeepSeek 云端识别返回了无效的转写。')
    }
    return payload.text.trim()
  })
}

export async function synthesizeDeepSeek(text: string, voice: CloudVoice, key: string, signal: AbortSignal): Promise<string> {
  if (!text.trim()) throw new DeepSeekSpeechError('模型回复中没有可朗读的文本。')
  return await speechRequest('tts', key, signal, async (requestSignal) => {
    const response = await fetch(origin + '/v1/tools/tts', {
      method: 'POST', signal: requestSignal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
        Accept: 'application/octet-stream, audio/pcm, audio/x-pcm' },
      body: JSON.stringify({ text, voice_id: voice, format: 'pcm', filter_markdown: true }),
    })
    assertResponse(response, '合成')
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (contentType && !['audio/pcm', 'audio/x-pcm', 'application/octet-stream'].includes(contentType)) {
      await response.body?.cancel()
      throw new DeepSeekSpeechError('DeepSeek 云端合成返回了意外的音频格式。')
    }
    const pcm = await readAudio(response)
    return encodeWav(pcm, CLOUD_SAMPLE_RATE).toString('base64')
  })
}

async function speechRequest<T>(
  operation: 'asr' | 'tts', key: string, signal: AbortSignal, send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (!key) throw new DeepSeekSpeechError('请先配置 DeepSeek API Key。')
  const label = operation === 'asr' ? '识别' : '合成'
  const timeout = AbortSignal.timeout(operation === 'asr' ? 45_000 : 30_000)
  try {
    return await send(AbortSignal.any([signal, timeout]))
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof DeepSeekSpeechError) throw error
    throw new DeepSeekSpeechError(timeout.aborted
      ? 'DeepSeek 云端' + label + '超时，请再试一次。'
      : '无法完成 DeepSeek 云端' + label + '，请检查网络后重试。')
  }
}

function assertResponse(response: Response, label: string): void {
  if (response.ok) return
  void response.body?.cancel().catch(() => {})
  const status = response.status
  if (status === 401 || status === 403) {
    throw new DeepSeekSpeechError('DeepSeek API Key 无效或没有语音接口权限。')
  }
  if (status === 402) throw new DeepSeekSpeechError('DeepSeek API 余额不足。')
  if (status === 429) throw new DeepSeekSpeechError('DeepSeek 语音服务请求过多，请稍后重试。')
  throw new DeepSeekSpeechError('DeepSeek 云端' + label + '失败（HTTP ' + status + '）。')
}

async function readAudio(response: Response): Promise<Buffer> {
  if (!response.body) throw new DeepSeekSpeechError('DeepSeek 云端合成未返回音频。')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_TTS_BYTES) {
        await reader.cancel()
        throw new DeepSeekSpeechError('云端音频超出单轮播放上限。')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (!bytes || bytes % 2 !== 0) throw new DeepSeekSpeechError('DeepSeek 返回的音频为空或不完整。')
  return Buffer.concat(chunks, bytes)
}
