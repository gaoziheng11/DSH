// Test the shipped host in an isolated directory with only the synthetic window executable.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { buildWeChat } from './build-wechat.mjs'

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const file = resolve(manifest.name + '-' + manifest.version + '.tgz')
const tar = (...args) => execFileSync('tar.exe', args, { windowsHide: true, maxBuffer: 4 * 1024 * 1024 })
const paths = tar('-tf', file).toString().trim().split(/\r?\n/)
assert.ok(paths.includes('package/dist/wechat-bridge.exe'))
assert.ok(paths.includes('package/dist/notification-bridge.exe'))
assert.ok(paths.includes('package/dist/wechat-signal.exe'))
const pets = ['cat', 'penguin', 'deepseek']
assert.ok(paths.includes('package/dist/desktop-pet.exe'))
for (const id of pets) assert.ok(paths.includes('package/dist/desktop-pet-' + id + '.png'))
const { frames } = JSON.parse(await readFile('assets/xiaolan/manifest.json', 'utf8'))
const poses = Object.keys(frames)
assert.equal(poses.length, 24)
const spriteDir = 'assets/xiaolan/sprites'
for (const pose of poses) {
  assert.match(pose, /^[a-z-]+$/)
  assert.equal(frames[pose].file, 'sprites/' + pose + '.png')
}
// Only the runtime frames should ship, not their source atlases, gallery or prompts.
assert.deepEqual(paths.filter(p => p.startsWith('package/assets/xiaolan/') && !p.endsWith('/')).sort(),
  poses.map(pose => 'package/' + spriteDir + '/' + pose + '.png').sort())
assert.ok(paths.every(p => /^package\/[\w./-]+$/.test(p) && !p.includes('..') &&
  !/test\.exe|\.ps1$|node_modules|agent\.json|\/outputs\/|\/scripts\//.test(p)))
const content = name => tar('-xOf', file, 'package/' + name)
const sprites = new Map()
for (const name of paths.map(p => p.slice('package/'.length))) {
  if (name.endsWith('/')) continue
  const data = content(name)
  assert.ok(data.equals(await readFile(name)), 'Archive differs from the build: ' + name)
  if (name.startsWith(spriteDir + '/')) {
    assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', name)
    assert.equal(data.toString('ascii', 12, 16), 'IHDR', name)
    assert.equal(data.readUInt32BE(16), 512, name)
    assert.equal(data.readUInt32BE(20), 512, name)
    assert.equal(data[24], 8, name) // Bit depth
    assert.equal(data[25], 6, name) // RGBA
    sprites.set(name, data)
  }
}
const code = content('dist/host.js').toString()
assert.match(code, /ilinkai\.weixin\.qq\.com/)
assert.ok(paths.includes('package/assets/QRCODE-LICENSE'))
assert.match(code, /wechat-bridge/)
assert.match(code, /notification-bridge/)
assert.match(code, /wechat-signal\.exe/)
assert.doesNotMatch(code + content('dist/client.js').toString(), /manual-done|add-message|wechat\.ps1/)
const fixture = buildWeChat(true)
const temp = await mkdtemp(resolve('dist', 'pet-package-'))
const routes = new Map()
const server = createServer((req, res) => routes.get(req.url.split('?')[0])(req,res))
let dispose
try {
  const base = join(temp, 'dist')
  await mkdir(base)
  await writeFile(join(temp, 'package.json'), content('package.json'))
  await writeFile(join(base, 'host.js'), code)
  for (const id of pets) {
    const name = 'desktop-pet-' + id + '.png'
    await writeFile(join(base, name), content('dist/' + name))
  }
  await mkdir(join(temp, spriteDir), { recursive: true })
  for (const [name, image] of sprites) await writeFile(join(temp, name), image)
  // Never extract the live executable into this environment.
  await copyFile(fixture, join(base, 'wechat-bridge.exe'))
  process.env.DSH_HOME = temp
  process.env.DSH_VOICE_PET_AGENT_PATH = join(temp, 'agent.json')
  process.env.DSH_VOICE_PET_DATA_ROOT = join(temp, 'isolated-workspace')
  process.env.DSH_VOICE_PET_NO_AUTO_DISTILL = '1'
  const host = await import(pathToFileURL(join(base, 'host.js')).href)
  host.apply({
    effect(fn) { dispose = fn() },
    webServer: { register({ path, handler }) { routes.set(path, handler); return () => routes.delete(path) } },
    llm: { listProviders: () => [{ id: 'stub' }], listModels: async () => [{ id: 'mock' }],
      async *stream() { throw Error('No LLM expected for explicit dictation') } },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/voice-pet/v1/'
  const { agentId } = await (await fetch(url + 'models')).json()
  assert.ok(agentId)
  async function request(path, data) {
    const response = await fetch(url + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'X-Voice-Pet-Request': path.split('?')[0], 'Content-Type': 'application/json' },
      body: data ? JSON.stringify({ ...data, agentId }) : undefined, signal: AbortSignal.timeout(20_000),
    })
    const body = await response.text()
    assert.equal(response.status, 200, body)
    return JSON.parse(body)
  }
  const view = () => request('team?agentId=' + agentId)
  const desktop = await request('desktop-pet?agentId=' + agentId)
  assert.deepEqual(Object.keys(desktop.pets), pets)
  for (const id of pets) {
    assert.equal(desktop.pets[id].enabled, false)
    assert.equal(desktop.pets[id].running, false)
    const image = await fetch(url + 'desktop-pet?preview=1&petId=' + id)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.ok(Buffer.from(await image.arrayBuffer()).equals(content('dist/desktop-pet-' + id + '.png')))
  }
  const preview = url + 'desktop-pet?preview=1&petId=deepseek&pose='
  for (const pose of poses) {
    const image = await fetch(preview + pose)
    assert.equal(image.status, 200, pose)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff')
    const expected = sprites.get(spriteDir + '/' + pose + '.png')
    assert.ok(Buffer.from(await image.arrayBuffer()).equals(expected), 'Wrong packaged preview: ' + pose)
  }
  assert.equal((await fetch(preview + '..%2Fidle')).status, 400)
  assert.deepEqual(await request('desktop-pet?agentId=' + agentId), desktop)
  const bot = await request('weixin-bot?agentId=' + agentId)
  assert.equal(bot.phase, 'off')
  assert.equal(bot.writable, false)
  const say = async transcript => {
    const path = 'turn?' + new URLSearchParams({ agentId, provider: 'stub', model: 'mock', turnId: randomUUID(), asr: 'off', tts: 'off' })
    return (await request(path, { transcript })).reply
  }
  await request('workspace', { action: 'save-member', kind: 'wechat', name: '小微', duty: '负责微信',
    persona: '简明', localVoice: 61, cloudVoice: 'tide' })
  await request('workspace', { action: 'team-settings', wakeWord: '', wechat: true })
  let state = await view()
  for (let i = 0; i < 100 && !state.inbox.length; i++) { await delay(100); state = await view() }
  assert.match(state.connection, /offline.*本机窗口识别/)
  assert.equal(state.inbox[0].from, '测试同事')
  assert.equal(state.tray, false)
  assert.match((await request('team', { action: 'restore', background: true })).status, /放到其他窗口后面/)
  assert.match(await say('说了什么'), /明天下午三点开会/)
  assert.match(await say('让子代理过来'), /我是小微/)
  assert.match(await say('就回他，明天下午三点见'), /确认/)
  const [job] = (await view()).jobs
  assert.equal(job.status, 'review')
  assert.equal(job.review.draft, '明天下午三点见')
  await request('team', { action: 'send', jobId: job.id, ...job.review })
  assert.match(await say('回复得怎么样了'), /已提交给微信/)
  assert.equal((await view()).jobs[0].review, undefined)
  console.log('Package ' + manifest.version + ' passed: ' + paths.length + ' matching files, ' + poses.length + ' XiaoLan previews, packaged host, synthetic OCR, handoff, confirmation and progress. No external app or account.')
} finally {
  dispose?.()
  server.closeAllConnections()
  if (server.listening) await new Promise(ok => server.close(ok))
  assert.equal(dirname(temp), resolve('dist'))
  await rm(temp, { recursive: true, force: true, maxRetries: 4 })
}
