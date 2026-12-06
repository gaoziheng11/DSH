import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AGENT_PATH, CREDENTIAL_PATH, MAX_PCM_BYTES, MAX_PERSONA_CHARS, MODELS_PATH, SAMPLE_RATE, TURN_PATH,
  defaultSpeech, isCloudVoice, isLocalVoice, isSpeechEngine,
  type ModelCatalog, type ModelOption, type SpeechPreferences, type VoiceReply,
} from '../shared/contract'
import { SpeechProcess } from './speech-process'
import { createAgent, type LlmService } from './agent'
import {
  PLUGIN_KEY, DeepSeekSpeechError, credentialStatus, resolveSpeechKey,
  synthesizeDeepSeek, transcribeDeepSeek, type CredentialStore,
} from './deepseek-speech'

export type RouteHandler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>

const failure = {
  asr: '本机语音识别失败。请检查语音模型是否就绪，再试一次。',
  llm: 'DSH 模型暂未返回可用文本。请检查所选模型和 DSH 登录状态，再试一次。',
  tts: '回复已生成，本机语音合成失败。可以查看文字回复。',
}

export function createVoiceRoutes(llm: LlmService, credentials: () => CredentialStore | undefined) {
  const speech = new SpeechProcess()
  const agent = createAgent(llm)
  const lifecycle = new AbortController()
  let busy = false
  let settingAgent = false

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
      const localAsr = speech.available('asr')
      const localTts = speech.available('tts')
      const body: ModelCatalog = {
        provider: provider?.id ?? '',
        providers,
        models: models.flatMap((model) => {
          const id = model.id || model.name
          return id ? [{ id, name: model.name || id }] : []
        }),
        speechReady: localAsr && localTts,
        speech: { localAsr, localTts, ...await credentialStatus(credentials()) },
        agent: await agent.state(),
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

    if (busy || settingAgent) {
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
    const settings = parseSpeech(params)
    if (!settings) {
      sendJson(response, 400, { error: '语音引擎或音色配置无效。' })
      return
    }
    if ((settings.asr === 'local' && !speech.available('asr'))
      || (settings.tts === 'local' && !speech.available('tts'))) {
      sendJson(response, 503, { error: '所选本机语音模型尚未安装。请执行 npm run setup:models。' })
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
    const respond = () => {
      if (response.destroyed || client.signal.aborted || lifecycle.signal.aborted) return
      if (result.reply) {
        const { transcript, reply, usedClock } = result
        result.turns = agent.remember({ transcript, reply, usedClock })
      }
      sendJson(response, 200, result)
    }

    try {
      const pcm = await readPcm(request)
      signal.throwIfAborted()
      if (!pcm) {
        sendJson(response, 400, { error: '录音太短或超过 15 秒，请重新录音。' })
        return
      }

      const useCloud = settings.asr === 'deepseek' || settings.tts === 'deepseek'
      const key = useCloud ? await resolveSpeechKey(credentials()) : undefined
      signal.throwIfAborted()
      if (useCloud && !key) {
        sendJson(response, 422, { error: '请在语音设置中配置 DeepSeek API Key。' })
        return
      }

      result.transcript = settings.asr === 'deepseek' && key
        ? await transcribeDeepSeek(pcm, key, signal)
        : await speech.run({ operation: 'asr', audio: pcm.toString('base64') }, signal)
      if (!result.transcript) {
        sendJson(response, 422, { error: '没听清楚，请靠近麦克风再说一次。' })
        return
      }

      stage = 'llm'
      const answer = await agent.reply(provider, model, result.transcript, signal)
      result.reply = answer.reply
      result.usedClock = answer.usedClock
      stage = 'tts'
      const spoken = result.reply.replace(/[*_`#]/g, '').slice(0, 320)
      result.audio = settings.tts === 'deepseek' && key
        ? await synthesizeDeepSeek(result.reply.slice(0, 320), settings.cloudVoice, key, signal)
        : await speech.run({ operation: 'tts', text: spoken, voice: settings.localVoice }, signal)
      signal.throwIfAborted()
      respond()
    } catch (error) {
      if (client.signal.aborted || lifecycle.signal.aborted) return
      result.error = timeout.aborted ? '处理超时。请再试一次。'
        : error instanceof DeepSeekSpeechError ? error.message : failure[stage]
      respond()
    } finally {
      response.off('close', onClose)
      busy = false
    }
  }

  const updateAgent: RouteHandler = async (request, response) => {
    if (!acceptLocal(request, response, 'POST')) return
    if (request.headers['x-voice-pet-request'] !== 'agent'
      || request.headers['content-type'] !== 'application/json') {
      sendJson(response, 415, { error: 'Agent 设置请求格式无效。' })
      return
    }
    if (busy || settingAgent) {
      sendJson(response, 409, { error: '请在本轮处理结束后再修改人格或开启新对话。' })
      return
    }

    settingAgent = true
    try {
      const body = await readJson(request, MAX_PERSONA_CHARS * 6 + 200)
      if (!body || typeof body !== 'object' || !('action' in body)) {
        sendJson(response, 400, { error: 'Agent 设置格式无效。' })
        return
      }
      if (body.action === 'reset') agent.reset()
      else if (body.action === 'save' && 'persona' in body && typeof body.persona === 'string'
        && body.persona.length <= MAX_PERSONA_CHARS) {
        await agent.save(body.persona.trim())
      } else {
        sendJson(response, 400, { error: '人格提示词过长或操作无效。' })
        return
      }
      sendJson(response, 200, await agent.state())
    } catch {
      sendJson(response, 503, { error: '无法保存 Agent 设置，请重试。' })
    } finally {
      settingAgent = false
    }
  }

  const credential: RouteHandler = async (request, response) => {
    if (!acceptLocal(request, response, 'POST')) return
    if (request.headers['x-voice-pet-request'] !== 'credential'
      || request.headers['content-type'] !== 'application/json') {
      sendJson(response, 415, { error: '密钥配置请求格式无效。' })
      return
    }
    const store = credentials()
    if (!store) {
      sendJson(response, 503, { error: '当前 DSH 配置未提供凭据存储。' })
      return
    }

    try {
      const payload = await readJson(request, 4096)
      if (!payload || typeof payload !== 'object') {
        sendJson(response, 400, { error: '密钥配置格式无效。' })
        return
      }
      if ('action' in payload && payload.action === 'remove') {
        await store.unset(PLUGIN_KEY)
      } else {
        const apiKey = 'apiKey' in payload && typeof payload.apiKey === 'string' ? payload.apiKey.trim() : ''
        if (!/^[!-~]{8,512}$/.test(apiKey)) {
          sendJson(response, 400, { error: '请输入有效的 DeepSeek API Key。' })
          return
        }
        await store.set(PLUGIN_KEY, apiKey)
      }
      sendJson(response, 200, await credentialStatus(store))
    } catch {
      sendJson(response, 503, { error: '无法更新 DSH 凭据。请稍后重试。' })
    }
  }

  return {
    routes: [
      { path: MODELS_PATH, handler: catalog },
      { path: TURN_PATH, handler: turn },
      { path: CREDENTIAL_PATH, handler: credential },
      { path: AGENT_PATH, handler: updateAgent },
    ],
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

function parseSpeech(params: URLSearchParams): SpeechPreferences | undefined {
  const asr = params.get('asr') ?? defaultSpeech.asr
  const tts = params.get('tts') ?? defaultSpeech.tts
  const localVoice = Number(params.get('localVoice') ?? defaultSpeech.localVoice)
  const cloudVoice = params.get('cloudVoice') ?? defaultSpeech.cloudVoice
  if (!isSpeechEngine(asr) || !isSpeechEngine(tts) || !isLocalVoice(localVoice) || !isCloudVoice(cloudVoice)) {
    return undefined
  }
  return { asr, tts, localVoice, cloudVoice }
}

async function readJson(request: IncomingMessage, limit: number): Promise<unknown> {
  const body = await readBody(request, limit)
  if (!body) return undefined
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    return undefined
  }
}

async function readPcm(request: IncomingMessage): Promise<Buffer | null> {
  const body = await readBody(request, MAX_PCM_BYTES)
  return body && body.length >= SAMPLE_RATE / 2 && body.length % 2 === 0 ? body : null
}

async function readBody(request: IncomingMessage, limit: number): Promise<Buffer | null> {
  if (Number(request.headers['content-length']) > limit) {
    request.resume()
    return null
  }
  const buffers: Buffer[] = []
  let length = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk)
    length += buffer.length
    if (length > limit) {
      request.resume()
      return null
    }
    buffers.push(buffer)
  }
  return Buffer.concat(buffers, length)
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
