import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const host = await import(new URL('../' + manifest.exports['.'], import.meta.url))
const clientCode = await readFile(new URL('../' + manifest.exports['./client'], import.meta.url), 'utf8')
const healthPath = '/voice-pet/v1/health'
const modelsPath = '/voice-pet/v1/models'
const agentPath = '/voice-pet/v1/agent'
const credentialPath = '/voice-pet/v1/credential'
const turnPath = '/voice-pet/v1/turn?provider=smoke&model=smoke-model'
const speechCheck = process.argv.includes('--speech')
const reply = '你好，我已经听到了你的声音。'

await checkHost()
checkClient()
console.log('Smoke checks passed: Host routes, model catalog, persona persistence, conversation resets, clock tool, client loader, sidebar, and panel rendering.')
if (speechCheck) console.log('Native speech passed: a Mandarin fixture was transcribed, sent to the LLM stub, and synthesized as WAV.')

async function checkHost() {
  assert.equal(host.name, manifest.name)
  assert.ok(host.inject.includes('webServer'))

  const routes = new Map()
  let dispose
  let modelCalls = 0
  let transcript = '这是一段测试。'
  let spoken = reply
  let expectNewConversation = false
  const persona = '你叫小墨，请称呼用户为队长。'
  const temp = await mkdtemp(join(tmpdir(), 'dsh-voice-pet-agent-smoke-'))
  const stateFile = join(temp, 'agent.json')
  const prior = process.env.DSH_VOICE_PET_AGENT_PATH
  process.env.DSH_VOICE_PET_AGENT_PATH = stateFile
  const values = new Map()
  const cloudCalls = []
  const nativeFetch = globalThis.fetch
  const mockKey = 'sk-voice-pet-smoke-test'
  const credentials = {
    async resolve(ref) { const value = values.get(ref); return value ? { value } : undefined },
    async describe(ref) { return { configured: values.has(ref), writable: true } },
    async set(ref, value) { values.set(ref, value) },
    async unset(ref) { values.delete(ref) },
  }
  const ctx = {
    effect(start) {
      dispose = start()
    },
    webServer: {
      register(options) {
        assert.equal(options.kind, 'exact')
        routes.set(options.path, options.handler)
        return () => { routes.delete(options.path) }
      },
    },
    get: (name) => name === 'credentials' ? credentials : undefined,
    llm: {
      listProviders: () => [{ id: 'smoke', name: 'Smoke' }],
      listModels: async () => [{ id: 'smoke-model', name: 'Smoke model' }],
      async *stream({ messages, provider, model, system, tools }) {
        modelCalls += 1
        assert.equal(provider, 'smoke')
        assert.equal(model, 'smoke-model')
        assert.equal(messages[0].role, 'user')
        assert.equal(messages[0].content[0].type, 'text')
        assert.ok(messages[0].content[0].text.length > 1)
        if (transcript === '几点了？') {
          assert.ok(system.includes(persona))
          assert.equal(messages[0].content[0].text, '这是一段测试。')
          assert.equal(messages[1].content[0].text, reply)
          if (tools) {
            assert.equal(tools[0].name, 'get_local_time')
            yield { type: 'block-end', index: 0, block: {
              type: 'tool-call', id: 'clock-test', name: 'get_local_time', arguments: '{}',
            } }
            yield { type: 'finish', reason: { kind: 'tool-calls' } }
            return
          }
          const tool = messages.at(-1)
          assert.equal(tool.role, 'tool')
          assert.equal(tool.toolCallId, 'clock-test')
          assert.match(tool.content[0].text, /\d{4}/)
          spoken = '队长，本机时间已查询。'
        }
        if (expectNewConversation) {
          assert.equal(messages.length, 1)
          assert.ok(system.includes(persona))
        }

        yield { type: 'text-delta', text: spoken }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  host.apply(ctx)
  assert.equal(routes.size, 5)
  globalThis.fetch = async (input, options) => {
    const url = new URL(input)
    if (url.origin !== 'https://api.deepseek.com') return await nativeFetch(input, options)
    cloudCalls.push(url.pathname)
    assert.equal(options.headers.Authorization, 'Bearer ' + mockKey)
    if (url.pathname.endsWith('/asr')) {
      const file = options.body.get('file')
      assert.equal(file.name, 'speech.wav')
      const wav = Buffer.from(await file.arrayBuffer())
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
      assert.equal(wav.readUInt32LE(24), 16000)
      return Response.json({ text: transcript })
    }
    assert.deepEqual(JSON.parse(options.body), { text: spoken, voice_id: 'tide', format: 'pcm', filter_markdown: true })
    return new Response(new Uint8Array(12000), { headers: { 'Content-Type': 'audio/pcm' } })
  }

  const server = createServer((request, response) => {
    const handler = routes.get(request.url.split('?')[0])
    if (handler) void handler(request, response)
    else response.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const baseUrl = 'http://127.0.0.1:' + server.address().port
    const health = await fetch(baseUrl + healthPath)
    assert.equal(health.status, 200)
    assert.equal(health.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await health.json(), { plugin: manifest.name, status: 'ready' })

    const wrongMethod = await fetch(baseUrl + healthPath, { method: 'POST' })
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.get('allow'), 'GET')

    const catalog = await fetch(baseUrl + modelsPath)
    assert.equal(catalog.status, 200)
    const options = await catalog.json()
    assert.equal(options.provider, 'smoke')
    assert.deepEqual(options.agent, { persona: '', turns: [] })
    assert.deepEqual(options.models, [{ id: 'smoke-model', name: 'Smoke model' }])

    const forbidden = await fetch(baseUrl + turnPath, {
      method: 'POST',
      headers: { Origin: 'https://example.org' },
    })
    assert.equal(forbidden.status, 403)
    assert.equal((await fetch(baseUrl + turnPath, { method: 'POST' })).status, 415)
    if (speechCheck) {
      assert.equal(options.speechReady, true)
      const headers = { 'Content-Type': 'application/octet-stream', 'X-Voice-Pet-Request': 'turn' }
      const silent = await fetch(baseUrl + turnPath, { method: 'POST', headers, body: Buffer.alloc(16000) })
      assert.equal(silent.status, 422)
      assert.equal(modelCalls, 0)
      const turn = await fetch(baseUrl + turnPath, {
        method: 'POST', headers, body: await samplePcm(),
      })
      assert.equal(turn.status, 200)
      const result = await turn.json()
      assert.equal(result.error, undefined, JSON.stringify(result))
      assert.match(result.transcript, /[\p{Script=Han}]/u)
      assert.equal(result.reply, reply)
      assert.equal(modelCalls, 1)
      const output = Buffer.from(result.audio, 'base64')
      assert.equal(output.toString('ascii', 0, 4), 'RIFF')
      assert.ok(output.length > 10_000)
    }

    const optionsBefore = await (await fetch(baseUrl + modelsPath)).json()
    assert.equal(optionsBefore.speech.credentialSource, 'none')
    const setupHeaders = { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'credential' }
    const audioHeaders = { 'Content-Type': 'application/octet-stream', 'X-Voice-Pet-Request': 'turn' }
    const cloudTurn = (query = '') => fetch(baseUrl + turnPath + '&asr=deepseek&tts=deepseek&cloudVoice=tide' + query, {
      method: 'POST', headers: audioHeaders, body: Buffer.alloc(16000),
    })
    assert.equal((await cloudTurn()).status, 422)
    const setup = await fetch(baseUrl + credentialPath, {
      method: 'POST', headers: setupHeaders, body: JSON.stringify({ apiKey: mockKey }),
    })
    assert.equal(setup.status, 200)
    const metadata = await setup.text()
    assert.equal(JSON.parse(metadata).credentialSource, 'plugin')
    assert.ok(!metadata.includes(mockKey))
    assert.equal((await cloudTurn('&localVoice=999')).status, 400)
    const agent = (data) => fetch(baseUrl + agentPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'agent' },
      body: JSON.stringify(data),
    })
    const saved = await agent({ action: 'save', persona })
    assert.deepEqual(await saved.json(), { persona, turns: [] })
    assert.deepEqual(JSON.parse(await readFile(stateFile, 'utf8')), { persona })
    const output = await cloudTurn()
    const cloud = await output.json()
    assert.equal(output.status, 200)
    assert.equal(cloud.transcript, '这是一段测试。')
    assert.equal(cloud.reply, reply)
    assert.equal(cloud.error, undefined)
    const wav = Buffer.from(cloud.audio, 'base64')
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.readUInt32LE(24), 24000)
    assert.deepEqual(cloudCalls, ['/v1/tools/asr', '/v1/tools/tts'])
    assert.equal(cloud.turns.length, 1)

    transcript = '几点了？'
    const clock = await (await cloudTurn()).json()
    assert.equal(clock.error, undefined)
    assert.equal(clock.usedClock, true)
    assert.equal(clock.turns.length, 2)
    assert.equal(clock.turns[1].reply, spoken)
    assert.deepEqual(await (await agent({ action: 'reset' })).json(), { persona, turns: [] })

    transcript = '开启新话题。'
    expectNewConversation = true
    const fresh = await (await cloudTurn()).json()
    assert.equal(fresh.error, undefined)
    assert.equal(fresh.turns.length, 1)
    const removed = await fetch(baseUrl + credentialPath, {
      method: 'POST', headers: setupHeaders, body: JSON.stringify({ action: 'remove' }),
    })
    assert.equal((await removed.json()).credentialSource, 'none')

    dispose()
    assert.equal((await fetch(baseUrl + healthPath)).status, 404)
    assert.equal((await fetch(baseUrl + modelsPath)).status, 404)
    host.apply(ctx)
    const restarted = await (await fetch(baseUrl + modelsPath)).json()
    assert.deepEqual(restarted.agent, { persona, turns: [] })
  } finally {
    globalThis.fetch = nativeFetch
    dispose?.()
    if (prior === undefined) delete process.env.DSH_VOICE_PET_AGENT_PATH
    else process.env.DSH_VOICE_PET_AGENT_PATH = prior
    await unlink(stateFile).catch(() => {})
    await rmdir(temp)
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

async function samplePcm() {
  const files = JSON.parse(await readFile(new URL('../src/host/model-files.json', import.meta.url), 'utf8'))
  const root = process.env.DSH_VOICE_PET_MODELS
    || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-voice-pet', 'models')
  const wave = await readFile(join(root, files.asr.folder, 'test_wavs', 'zh.wav'))
  assert.equal(wave.toString('ascii', 0, 4), 'RIFF')
  for (let cursor = 12; cursor + 8 <= wave.length;) {
    const tag = wave.toString('ascii', cursor, cursor + 4)
    const size = wave.readUInt32LE(cursor + 4)
    const data = cursor + 8
    if (tag === 'fmt ') {
      assert.equal(wave.readUInt16LE(data), 1) // PCM
      assert.equal(wave.readUInt16LE(data + 2), 1) // mono
      assert.equal(wave.readUInt32LE(data + 4), 16000)
      assert.equal(wave.readUInt16LE(data + 14), 16)
    }
    if (tag === 'data') return wave.subarray(data, data + Math.min(size, 16000 * 15 * 2))
    cursor = data + size + (size % 2)
  }
  throw new Error('No data chunk in the official Mandarin fixture.')
}

function checkClient() {
  let loaded
  runInNewContext(clientCode, {
    window: { __ModuleLoader__: { load(module) { loaded = module } } },
  }, { filename: 'dist/client.js' })

  assert.equal(loaded?.id, manifest.name)
  const client = loaded.factory((dependency) => {
    assert.equal(dependency, 'react')
    return React
  })
  assert.ok(client.inject.includes('slots') && client.inject.includes('layout'))

  const slots = new Map()
  let selected
  client.apply({
    slots: {
      inject(name, register) {
        assert.ok(name === 'main' || name === 'sidebar.panellist')
        return register()
      },
      register(slot, component) {
        slots.set(slot.name, { slot, component })
      },
    },
    layout: {
      selectPanel(id) {
        selected = id
      },
    },
  })

  const sidebar = slots.get('sidebar.panellist')
  const main = slots.get('main')
  assert.equal(sidebar.slot.label(), '语音桌宠')
  assert.equal(sidebar.slot.id, main.slot.key)
  const icon = sidebar.component(sidebar.slot.inject())
  assert.equal(typeof icon.props.onClick, 'function')
  icon.props.onClick()
  assert.equal(selected, manifest.name)

  const view = renderToStaticMarkup(React.createElement(main.component))
  for (const label of ['语音桌宠', '开始录音', '语音设置', '语音识别', '语音合成', '回复音色', '人格提示词', '开启新对话', '检查 Host', '检查麦克风', '播放测试音']) {
    assert.ok(view.includes(label), 'Missing panel label: ' + label)
  }
}
