import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'

const root = await mkdtemp(join(tmpdir(), 'dsh-bot-'))
process.env.DSH_VOICE_PET_AGENT_PATH = join(root, 'agent.json')
process.env.DSH_VOICE_PET_DATA_ROOT = join(root, 'workspace')
process.env.DSH_VOICE_PET_NO_AUTO_DISTILL = '1'
const probe = resolve('dist', 'bot-probe-' + randomUUID() + '.mjs')
await build({ stdin: { contents: "export * from './src/host/voice-routes'; export * from './src/host/ilink'", resolveDir: process.cwd() },
  platform: 'node', format: 'esm', bundle: true, outfile: probe })
const { createVoiceRoutes, createIlink, initialOrigin, SessionExpired, apiOrigin } = await import(pathToFileURL(probe).href)
const account = { origin: initialOrigin, bot: 'fake-bot@im.bot', user: 'scanner-only-9281@im.wechat', token: 'fake-secret-1' }
const signal = new AbortController().signal
const requests = []
const protocol = createIlink(async (url, options) => {
  requests.push({ url, ...options })
  return new Response(url.endsWith('getupdates') ? '{"ret":0,"msgs":[{"message_id":18446744073709551615}]}' : '{"ret":0}')
})
await protocol.qr(signal)
await protocol.status(initialOrigin, 'q&1', '0246', signal)
const response = await protocol.poll(account, 'previous', 30000, signal)
await protocol.send(account, 'context', 'hello', signal)
assert.equal(response.msgs[0].message_id, '18446744073709551615')
assert.equal(requests[0].method, 'POST')
assert.equal(requests[0].headers.Authorization, undefined)
assert.match(requests[1].url, /get_qrcode_status\?qrcode=q%261&verify_code=0246$/)
assert.equal(requests[2].headers.Authorization, 'Bearer ' + account.token)
assert.equal(JSON.parse(requests[2].body).get_updates_buf, 'previous')
assert.equal(JSON.parse(requests[3].body).msg.to_user_id, account.user)
assert.equal(JSON.parse(requests[3].body).msg.context_token, 'context')
assert.ok(requests.every(x => x.redirect === 'error'))
for (const bad of ['http://ilinkai.weixin.qq.com', 'https://ilinkai.weixin.qq.com.invalid', 'https://localhost', 'https://ilinkai.weixin.qq.com/a'])
  assert.throws(() => apiOrigin(bad))
await assert.rejects(createIlink(async () => new Response('{"errcode":-14}')).poll(account, '', 1000, signal), SessionExpired)

const values = new Map(), sent = [], models = [], polls = [], batches = [], codes = []
let login = 'code', simulateFailure = false, cursor = 0, storeFail = false
const credentials = {
  async describe(ref) { return { configured: values.has(ref), writable: true } },
  async resolve(ref) { return values.has(ref) ? { value: values.get(ref) } : undefined },
  async set(ref, value) { if (storeFail) throw Error('storage error'); values.set(ref, value) },
  async unset(ref) { values.delete(ref) },
}
const api = {
  async qr() { return { qrcode: 'login-private', qrcode_img_content: 'https://liteapp.weixin.qq.com/fixture' } },
  async status(origin, qr, code) {
    codes.push([origin, qr, code])
    if (login === 'code' && !code) return { status: 'need_verifycode' }
    if (login === 'redirect') { login = 'ok'; return { status: 'scaned_but_redirect', redirect_host: 'ilinkai2.weixin.qq.com' } }
    if (login === 'invalid') return { status: 'scaned_but_redirect', redirect_host: 'attacker.invalid' }
    return { status: 'confirmed', ilink_bot_id: account.bot, ilink_user_id: account.user, bot_token: account.token }
  },
  async poll(b, buf, timeout, signal) {
    polls.push({ buf, signal })
    while (!batches.length) await delay(12, undefined, { signal })
    const batch = batches.shift()
    if (batch instanceof Error) throw batch
    return { get_updates_buf: 'cursor-' + (++cursor), msgs: batch }
  },
  async send(b, context, text) {
    sent.push({ to: b.user, context, text })
    if (simulateFailure) throw Error('sensitive send failure')
  },
}
const llm = {
  listProviders: () => [{ id: 'test' }], listModels: async () => [{ id: 'demo' }],
  async *stream(options) {
    models.push(options)
    const text = options.messages[0].content[0].text
    if (text === '长任务') await delay(6000, undefined, { signal: options.signal })
    if (text === '慢任务') await delay(500, undefined, { signal: options.signal })
    yield { type: 'text-delta', text: /^你是[主子]代理/.test(options.system) ? '工作结果 ' + text : '主代理回复' }
  },
}
let native, approved
const events = new Map()
const start = () => createVoiceRoutes(llm, () => credentials, () => native,
  { events: { on(name, handler) { events.set(name, handler) } } }, undefined, undefined, api)
let host = start()
const server = createServer((req, res) => host.routes.find(r => r.path === req.url.split('?')[0]).handler(req, res))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/voice-pet/v1/'
let { agentId } = await (await fetch(base + 'models')).json()
const path = () => 'weixin-bot?agentId=' + agentId
const route = { provider: 'test', model: 'demo' }
async function request(url, data, status = 200) {
  const res = await fetch(base + url, {
    method: data ? 'POST' : 'GET', headers: { 'X-Voice-Pet-Request': url.split('?')[0], 'Content-Type': 'application/json' },
    body: data ? JSON.stringify({ agentId, ...data }) : undefined,
  })
  const text = await res.text()
  assert.equal(res.status, status, text)
  assert.doesNotMatch(text, /fake-secret|scanner-only|login-private|context-private|sensitive send failure/)
  return JSON.parse(text)
}
const state = () => request(path())
const change = (action, data, status) => request(path(), { action, ...data }, status)
const team = () => request('team?agentId=' + agentId)
const wait = async (test, ms = 4500) => {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) { if (await test()) return; await delay(25) }
  assert.fail('Timed out: ' + test + ', state=' + JSON.stringify(await state()) + ', replies=' + JSON.stringify(sent.slice(-3)))
}
const phase = value => wait(async () => (await state()).phase === value)
const msg = (text, extra = {}) => ({
  from_user_id: account.user, to_user_id: account.bot, message_type: 1, message_state: 2, create_time_ms: Date.now(),
  context_token: 'context-private-' + randomUUID(), message_id: randomUUID(), item_list: [{ type: 1, text_item: { text } }], ...extra,
})
async function ask(text, extra = {}) {
  const m = msg(text, extra)
  batches.push([m])
  await wait(() => sent.some(s => s.context === m.context_token))
  return sent.find(s => s.context === m.context_token).text
}
try {
  assert.equal((await state()).phase, 'off')
  assert.equal(polls.length, 0)
  assert.equal((await fetch(base + path())).status, 415)
  assert.equal((await fetch(base + path(), { headers: { 'X-Voice-Pet-Request': 'weixin-bot', Origin: 'https://example.org' } })).status, 403)
  await request('weixin-bot?agentId=wrong', undefined, 409)
  await change('connect', route, 400)
  await request('workspace', { action: 'save-member', name: '小文', kind: 'writing', duty: '撰写', persona: '简洁', localVoice: 61, cloudVoice: 'tide' })
  await change('start')
  await phase('code')
  await change('code', { code: 'bad' }, 400)
  await change('code', { code: '0246' })
  await phase('confirm')
  assert.equal(codes.at(-1)[2], '0246')
  assert.equal(values.size, 0)
  assert.equal(polls.length, 0)
  assert.equal((await change('connect', route)).tasks, false)
  assert.equal(values.size, 1)
  const good = msg('你好')
  batches.push([msg('旧消息', { create_time_ms: 10 }), msg('群', { group_id: 'group' }), msg('其他账号', { from_user_id: 'unknown' }),
    msg('错误收件人', { to_user_id: 'someone-else' }), msg('撤回', { delete_time_ms: 10 }), msg('空', { context_token: '' }),
    msg('未完成', { message_state: 1 }), msg('回声', { message_type: 2 }), good, good])
  await wait(() => sent.length && polls.at(-1).buf === 'cursor-1')
  assert.deepEqual(sent, [{ to: account.user, context: good.context_token, text: '主代理回复' }])
  assert.equal(models.length, 1)
  assert.equal(models[0].tools, undefined)
  assert.match(await ask('下一条'), /主代理回复/)
  assert.match(models.at(-1).messages[0].content[0].text, /你好/)
  assert.match(await ask('执行：写稿'), /只开放聊天/)
  assert.match(await ask('让小文过来'), /只开放聊天/)
  assert.match(await ask('', { item_list: [{ type: 3, voice_item: { text: '团队都有谁' } }] }), /小文/)
  assert.match(await ask('同意授权'), /电脑/)
  assert.equal((await team()).jobs.length, 0)
  const old = msg('执行：延迟到达')
  await delay(15)
  await change('tasks', { enabled: true })
  assert.match(await ask('执行：延迟到达', old), /只开放聊天/)
  assert.match(await ask('让小文过来'), /我是小文/)
  const work = msg('慢任务')
  batches.push([work, work])
  await wait(() => sent.some(s => s.context === work.context_token))
  assert.match(await ask('团队进度'), /小文 · 执行中/)
  assert.match(await ask('聊点别的'), /主代理回复/)
  await wait(() => sent.some(s => s.context === work.context_token && /工作结果 慢任务/.test(s.text)))
  assert.match(await ask('小文结果'), /工作结果 慢任务/)
  assert.equal((await team()).jobs.length, 1)
  assert.equal(models.filter(o => o.messages[0].content[0].text === '慢任务').length, 1)
  assert.doesNotMatch(JSON.stringify(models), /fake-secret|context-private|scanner-only/)
  assert.match(await ask('让小文长任务'), /接单/)
  assert.match(await ask('小文取消任务'), /已请求停止/)
  assert.match(await ask('执行：列提纲'), /接单/)
  await wait(() => sent.some(s => /工作结果 列提纲/.test(s.text)))
  assert.match(await ask('查看结果'), /列提纲/)
  simulateFailure = true
  await ask('失败不要重发')
  await wait(async () => !!(await state()).error)
  simulateFailure = false
  const count = sent.length
  const before = polls.at(-1)
  host.dispose()
  assert.ok(before.signal.aborted)
  host = start()
  await phase('connected')
  assert.equal((await state()).tasks, true)
  assert.ok(polls.at(-1).buf)
  const n = polls.length
  batches.push([work, good])
  await wait(() => polls.length > n)
  assert.equal(sent.length, count)
  assert.match(await ask('查看结果'), /列提纲/)
  const owner = agentId
  await request('workspace', { action: 'create-agent', name: '测试切换' })
  agentId = (await (await fetch(base + 'models')).json()).agentId
  assert.notEqual(agentId, owner)
  assert.deepEqual(await state(), { phase: 'paused', writable: true })
  assert.ok(polls.at(-1).signal.aborted)
  await request('workspace', { action: 'switch-agent', id: owner })
  agentId = owner
  await phase('connected')
  await change('tasks', { enabled: false })
  assert.match(await ask('查看结果'), /开启远程派工/)
  batches.push(new SessionExpired())
  await phase('expired')
  await change('disconnect')
  assert.equal(values.size, 0)
  login = 'invalid'
  await change('start')
  await phase('off')
  assert.ok((await state()).error)
  login = 'redirect'
  await change('start')
  await phase('confirm')
  assert.equal(codes.at(-1)[0], 'https://ilinkai2.weixin.qq.com')
  await change('connect', route)
  await change('tasks', { enabled: true })
  assert.match(await ask('查看结果'), /还没有/)
  native = {
    async create({ sessionId, meta }) {
      const log = []
      let done
      const agent = {
        id: sessionId, status: 'idle', session: { header: { id: sessionId, cwd: meta.cwd }, snapshotEvents: () => log.slice() },
        model: { select() {} }, cancel() {}, whenIdle: () => done,
        followup(data) {
          log.push({ type: 'user/message', data })
          done = (async () => {
            approved = await events.get('approval/request')({ agent, toolName: 'write' })
            log.push({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '模拟原生任务完成' }] } } },
              { type: 'turn/end', data: { reason: { kind: 'completed' } } })
          })()
        },
      }
      return { agent, async dispose() {} }
    },
  }
  assert.match(await ask('让小文写入文件'), /接单/)
  await wait(() => sent.some(s => s.text.includes('电脑的「团队任务」')))
  assert.match(await ask('小文的进度怎么样了'), /等待操作/)
  assert.match(await ask('批准'), /不能代替/)
  assert.equal(approved, undefined)
  const [job] = (await team()).jobs
  await request('team', { action: 'answer', jobId: job.id, nonce: job.requests[0].nonce, decision: 'once' })
  await wait(() => sent.some(s => s.text.includes('模拟原生任务完成')))
  assert.equal(approved, 'allowed-once')
  storeFail = true
  const prior = models.length
  batches.push([msg('执行：写入失败')])
  await phase('retrying')
  assert.equal(models.length, prior)
  storeFail = false
  await change('disconnect')
  assert.equal(values.size, 0)
  assert.equal((await state()).phase, 'off')
  const file = await readFile(join(root, 'workspace', 'agents', owner + '.json'), 'utf8')
  assert.doesNotMatch(file, /fake-secret|scanner-only|context-private|失败不要重发/)
  console.log('Bot passed: iLink wire format, QR and paired codes, private scope, consent, duplicate updates, async jobs, cancellation, restart, owner isolation, expiry and failed storage. All accounts simulated.')
} finally {
  host.dispose()
  server.closeAllConnections()
  await new Promise(ok => server.close(ok))
  await rm(probe, { force: true })
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
