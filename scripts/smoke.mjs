import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const host = await import(new URL('../' + manifest.exports['.'], import.meta.url))
const clientCode = await readFile(new URL('../' + manifest.exports['./client'], import.meta.url), 'utf8')
const healthPath = '/voice-pet/v1/health'

await checkHost()
checkClient()
console.log('Smoke checks passed: Host route, disposal, client loader, sidebar, and panel rendering.')

async function checkHost() {
  assert.equal(host.name, manifest.name)
  assert.ok(host.inject.includes('webServer'))

  let route
  let dispose
  host.apply({
    effect(start) {
      dispose = start()
    },
    webServer: {
      register(options) {
        route = options
        return () => { route = undefined }
      },
    },
  })
  assert.equal(route.kind, 'exact')
  assert.equal(route.path, healthPath)

  const server = createServer((request, response) => {
    if (route?.path === request.url) route.handler(request, response)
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

    dispose()
    assert.equal((await fetch(baseUrl + healthPath)).status, 404)
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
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
  for (const label of ['语音桌宠', '检查 Host', '检查麦克风', '播放测试音']) {
    assert.ok(view.includes(label), 'Missing panel label: ' + label)
  }
}
