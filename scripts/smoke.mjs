import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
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
const turnPath = '/voice-pet/v1/turn?provider=smoke&model=smoke-model'
const speechCheck = process.argv.includes('--speech')
const reply = '你好，我已经听到了你的声音。'

await checkHost()
checkClient()
console.log('Smoke checks passed: Host routes, model catalog, disposal, client loader, sidebar, and panel rendering.')
if (speechCheck) console.log('Native speech passed: a Mandarin fixture was transcribed, sent to the LLM stub, and synthesized as WAV.')

async function checkHost() {
  assert.equal(host.name, manifest.name)
  assert.ok(host.inject.includes('webServer'))

  const routes = new Map()
  let dispose
  let modelCalls = 0
  host.apply({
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
    llm: {
      listProviders: () => [{ id: 'smoke', name: 'Smoke' }],
      listModels: async () => [{ id: 'smoke-model', name: 'Smoke model' }],
      async *stream({ messages, provider, model }) {
        modelCalls += 1
        assert.equal(provider, 'smoke')
        assert.equal(model, 'smoke-model')
        assert.equal(messages[0].role, 'user')
        assert.equal(messages[0].content[0].type, 'text')
        assert.ok(messages[0].content[0].text.length > 1)
        yield { type: 'text-delta', text: reply }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  assert.equal(routes.size, 3)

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

    dispose()
    assert.equal((await fetch(baseUrl + healthPath)).status, 404)
    assert.equal((await fetch(baseUrl + modelsPath)).status, 404)
  } finally {
    dispose?.()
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
  for (const label of ['语音桌宠', '开始录音', '结束并发送', '检查 Host', '检查麦克风', '播放测试音']) {
    assert.ok(view.includes(label), 'Missing panel label: ' + label)
  }
}
