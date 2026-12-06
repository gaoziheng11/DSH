import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  MAX_PCM_BYTES, MODELS_PATH, SAMPLE_RATE, TURN_PATH,
  type ModelCatalog, type ModelOption, type VoiceReply,
} from '../shared/contract'
import { SpeechProcess } from './speech-process'

export interface LlmService {
  listProviders(): Array<{ id?: string; provider?: string; name?: string; label?: string }>
  listModels(provider: string): Promise<Array<{ id?: string; name?: string }>>
  stream(options: {
    provider: string
    model: string
    system: string
    messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
    maxTokens: number
    signal: AbortSignal
  }): AsyncIterable<{ type: string; text?: string; reason?: { kind?: string } }>
}

export type RouteHandler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>

const system = '你是中文语音桌宠。用自然口语简短回答用户，通常一到三句，尽量控制在八十字内。请只输出适合朗读的正文。'
const failure = {
  asr: '本机语音识别失败。请检查语音模型是否就绪，再试一次。',
  llm: 'DSH 模型暂未返回可用文本。请检查所选模型和 DSH 登录状态，再试一次。',
  tts: '回复已生成，本机语音合成失败。可以查看文字回复。',
}

export function createVoiceRoutes(llm: LlmService) {
  const speech = new SpeechProcess()
  const lifecycle = new AbortController()
  let busy = false

  const catalog: RouteHandler = async (request, response) => {
    if (!acceptLocal(request, response, 'GET')) return
    try {
      const providers = getProviders(llm)
      const requested = query(request).get('provider') || ''
      const provider = providers.find((entry) => entry.id === requested)
        ?? providers.find((entry) => entry.id === 'deepseek-account')
        ?? providers.find((entry) => entry.id === 'deepseek')
        ?? providers[0]
      const models = provider ? await llm.listModels(provider.id) : []
      const body: ModelCatalog = {
        provider: provider?.id ?? '',
        providers,
        models: models.flatMap((model) => {
          const id = model.id || model.name
          return id ? [{ id, name: model.name || id }] : []
        }),
        speechReady: speech.ready,
      }
      sendJson(response, 200, body)
    } catch {
      sendJson(response, 502, { error: '无法读取 DSH 模型列表。请检查模型配置或稍后重试。' })
    }
  }

  const turn: RouteHandler = async (request, response) => {
    if (!acceptLocal(request, response, 'POST')) return
    if (request.headers['x-voice-pet-request'] !== 'turn'
      || request.headers['content-type'] !== 'application/octet-stream') {
      sendJson(response, 415, { error: '请求的语音格式无效。' })
      return
    }

    if (busy) {
      sendJson(response, 409, { error: '已有一轮语音对话正在处理。' })
      return
    }

    const params = query(request)
    const provider = params.get('provider') || ''
    const model = params.get('model') || ''
    if (!model || model.length > 256 || !getProviders(llm).some((entry) => entry.id === provider)) {
      sendJson(response, 400, { error: '请选择 DSH 已配置的模型。' })
      return
    }
    if (!speech.ready) {
      sendJson(response, 503, { error: '本机语音模型尚未安装。请在工程目录执行 npm run setup:models。' })
      return
    }

    busy = true
    let stage: keyof typeof failure = 'asr'
    const client = new AbortController()
    const timeout = AbortSignal.timeout(90_000)
    const signal = AbortSignal.any([client.signal, timeout, lifecycle.signal])
    const result: VoiceReply = { transcript: '', reply: '' }
    const onClose = () => { if (!response.writableEnded) client.abort() }
    response.once('close', onClose)

    try {
      const pcm = await readPcm(request)
      signal.throwIfAborted()
      if (!pcm) {
        sendJson(response, 400, { error: '录音太短或超过 15 秒，请重新录音。' })
        return
      }

      result.transcript = await speech.run({ operation: 'asr', audio: pcm.toString('base64') }, signal)
      if (!result.transcript) {
        sendJson(response, 422, { error: '没听清楚，请靠近麦克风再说一次。' })
        return
      }

      stage = 'llm'
      result.reply = await generateReply(llm, provider, model, result.transcript, signal)
      stage = 'tts'
      const spoken = result.reply.replace(/[*_`#]/g, '').slice(0, 320)
      result.audio = await speech.run({ operation: 'tts', text: spoken }, signal)
      signal.throwIfAborted()
      sendJson(response, 200, result)
    } catch {
      if (client.signal.aborted || lifecycle.signal.aborted) return
      result.error = timeout.aborted ? '处理超时。请再试一次。' : failure[stage]
      sendJson(response, 200, result)
    } finally {
      response.off('close', onClose)
      busy = false
    }
  }

  return {
    routes: [{ path: MODELS_PATH, handler: catalog }, { path: TURN_PATH, handler: turn }],
    dispose() {
      lifecycle.abort()
      speech.stop()
    },
  }
}

function getProviders(llm: LlmService): ModelOption[] {
  return llm.listProviders().flatMap((provider) => {
    const id = provider.id || provider.provider
    return id ? [{ id, name: provider.name || provider.label || id }] : []
  })
}

async function generateReply(
  llm: LlmService, provider: string, model: string, transcript: string, signal: AbortSignal,
): Promise<string> {
  let reply = ''
  for await (const chunk of llm.stream({
    provider, model, system, messages: [{ role: 'user', content: [{ type: 'text', text: transcript }] }],
    maxTokens: 1400, signal,
  })) {
    signal.throwIfAborted()
    if (chunk.type === 'finish' && chunk.reason?.kind === 'error') throw new Error('Model call failed')
    if (chunk.type === 'text-delta' && chunk.text) reply += chunk.text
    if (reply.length > 6000) break
  }
  signal.throwIfAborted()
  if (!reply.trim()) throw new Error('Empty model answer')
  return reply.trim()
}

async function readPcm(request: IncomingMessage): Promise<Buffer | null> {
  if (Number(request.headers['content-length']) > MAX_PCM_BYTES) {
    request.resume()
    return null
  }
  const buffers: Buffer[] = []
  let length = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk)
    length += buffer.length
    if (length > MAX_PCM_BYTES) {
      request.resume()
      return null
    }
    buffers.push(buffer)
  }
  return length >= SAMPLE_RATE / 2 && length % 2 === 0 ? Buffer.concat(buffers, length) : null
}

function query(request: IncomingMessage): URLSearchParams {
  return new URL(request.url || '/', 'http://localhost').searchParams
}

function acceptLocal(request: IncomingMessage, response: ServerResponse, method: string): boolean {
  const address = request.socket.remoteAddress || ''
  const host = request.headers.host || ''
  const origin = request.headers.origin
  if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(address)
    || !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/i.test(host)
    || (origin && origin !== 'dsh-app://app' && origin !== 'http://' + host && origin !== 'https://' + host)
    || request.headers['sec-fetch-site'] === 'cross-site') {
    sendJson(response, 403, { error: '语音接口仅允许本机 DSH 使用。' })
    return false
  }
  if (request.method !== method) {
    response.setHeader('Allow', method)
    sendJson(response, 405, { error: '请求方法不受支持。' })
    return false
  }
  return true
}

function sendJson(response: ServerResponse, status: number, data: object): void {
  if (response.destroyed) return
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(data))
}
