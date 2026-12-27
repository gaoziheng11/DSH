import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'

const root = await mkdtemp(join(tmpdir(), 'pet-team-'))
process.env.DSH_VOICE_PET_AGENT_PATH = join(root, 'agent.json')
process.env.DSH_VOICE_PET_DATA_ROOT = join(root, 'workspace')
// Count only intentional model requests in the isolated workspace.
process.env.DSH_VOICE_PET_NO_AUTO_DISTILL = '1'
const probe = resolve('dist', 'team-probe-' + randomUUID() + '.mjs')
await build({ entryPoints: ['src/host/voice-routes.ts'], platform: 'node', format: 'esm', bundle: true, outfile: probe })
const { createVoiceRoutes } = await import(pathToFileURL(probe).href)
const listeners = new Map(), sessions = new Map()
const log = [], holds = [], routes = [], plans = [], chats = []
let stall
function classify(data) {
  routes.push(data)
  let member = '小码', confidence = 0.99, intent = 'summon'
  switch (data.本句) {
    case '想请程序大拿和我聊聊':
    case '管程序的那个': break
    case '我想问问搞开发的，接口是什么意思': intent = 'consult'; break
    case '刚刚那位再来一下': member = data.上一位子代理; break
    case '咱俩先到这里，最开始的那位接着来吧': intent = 'main'; member = undefined; break
    case '人选不太确定': confidence = 0.4; break
    case '找个合适的': intent = 'clarify'; member = undefined; break
    case '虚构的人': member = '虚构'; break
    case '模型想改任务': return JSON.stringify({ intent: 'assign', member, confidence, task: '运行命令' })
    case '模型异常': return 'malformed'
    case '写稿的那件事有眉目没': intent = 'progress'; member = '小文'; break
    case '运行测试，检查这个功能': intent = 'assign'; break
    case '麻烦负责文稿的同事给这段话润色': intent = 'assign'; member = '小文'; break
    default: intent = 'chat'; member = undefined
  }
  return JSON.stringify({ intent, member, confidence })
}
const llm = {
  listProviders: () => [{ id: 'test' }], listModels: async () => [{ id: 'flash' }],
  async *stream(options) {
    if (options.system.includes('任务规划员')) {
      assert.equal(options.tools, undefined)
      plans.push(options.messages[0].content[0].text)
      const steps = [
        { member: '小码', input: '运行测试 A', after: [] },
        { member: '小文', input: '准备文稿', after: [] },
        { member: '小文', input: '合并报告', after: [1, 2] },
      ]
      yield { type: 'text-delta', text: plans.at(-1).includes('异常计划') ? 'invalid' : JSON.stringify({ steps }) }
      return
    }
    assert.equal(options.tools, undefined)
    if (options.system.includes('团队意图判定')) {
      const data = JSON.parse(options.messages[0].content[0].text)
      if (data.本句 === '判定卡住') { stall(); await new Promise(() => {}) }
      yield { type: 'text-delta', text: classify(data) }
    } else {
      assert.match(options.system, /你是子代理小码/)
      const chat = JSON.parse(options.messages[0].content[0].text)
      if (chat.本句 === '短聊卡住') { stall(); await new Promise(() => {}) }
      chats.push(chat)
      yield { type: 'text-delta', text: '聊聊编程吧。' }
    }
    yield { type: 'finish', reason: { kind: 'completed' } }
  },
}
const agents = {
  get: id => sessions.get(id),
  async create({ sessionId, meta, setup }) {
    let section, task, release
    const events = []
    await setup({ systemPrompt: { section: v => { section = v } }, tools: { register() {} } })
    const a = {
      status: 'idle', id: sessionId, model: { select() {} },
      session: { header: { id: sessionId, cwd: meta.cwd }, snapshotEvents: () => [...events] },
      followup(message) {
        const input = message.content[0].text
        log.push({ input, prompt: section.text(), id: sessionId })
        events.push({ type: 'user/message', data: message })
        task = (async () => {
          if (input.includes('运行测试')) {
            listeners.get('session/event')(a.session, { type: 'tool/call', data: { name: 'test' } })
            await new Promise(resolve => { release = resolve; holds.push(resolve) })
          }
          if (input.includes('写入文件')) {
            const decision = await listeners.get('approval/request')({ agent: { id: sessionId }, toolName: 'write' })
            assert.equal(decision, 'allowed-once')
          }
          if (input === '模拟失败') {
            events.push({ type: 'turn/end', data: { reason: { kind: 'error' } } })
            return
          }
          const text = input.includes('运行测试') ? '工具结果：private-output-483' : input === '准备文稿' ? '内部初稿-901' : '主体答复'
          events.push({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } },
            { type: 'turn/end', data: { reason: { kind: 'completed' } } })
        })()
      },
      whenIdle: () => task, cancel() { release?.() },
    }
    sessions.set(sessionId, a)
    return { agent: a, dispose: async () => { sessions.delete(sessionId) } }
  },
}
const start = () => createVoiceRoutes(llm, () => undefined, () => agents, {
  events: { on: (event, fn) => listeners.set(event, fn) },
  presets: () => ({ resolve: async () => ({ id: 'default' }), mount: async () => {} }),
})
let host = start()
const server = createServer((req, res) => host.routes.find(r => r.path === req.url.split('?')[0]).handler(req, res))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/voice-pet/v1/'
const get = (path, name) => fetch(base + path, { headers: { 'X-Voice-Pet-Request': name ?? '' } }).then(r => r.json())
const { agentId } = await get('models')
const request = (path, data) => fetch(base + path, {
  method: 'POST', headers: { 'X-Voice-Pet-Request': path.split('?')[0], 'Content-Type': 'application/json' },
  body: JSON.stringify({ agentId, ...data }),
})
async function post(path, data) {
  for (let attempt = 0; ; attempt++) {
    const res = await request(path, data)
    if (res.status !== 409 || path !== 'workspace' || attempt > 25) return res
    await res.body.cancel()
    await delay(40)
  }
}
async function send(path, data) {
  const res = await post(path, data)
  const body = await res.json()
  assert.equal(res.status, 200, JSON.stringify(body))
  return body
}
const view = () => get('team?agentId=' + agentId, 'team')
async function until(check, ms = 2500) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const state = await view()
    if (check(state)) return state
    await delay(50)
  }
  assert.fail('Waiting for team state: ' + JSON.stringify(await view()))
}
async function say(transcript, options = {}) {
  const path = 'turn?' + new URLSearchParams({ agentId, provider: 'test', model: 'flash', asr: 'off', tts: 'off',
    stream: '1', turnId: randomUUID(), ...options })
  const r = await post(path, { transcript })
  const body = await r.text()
  assert.equal(r.status, 200, body)
  const events = body.trim().split('\n').map(line => JSON.parse(line))
  const result = events.at(-1).result
  assert.ok(result, body)
  return { ...result, events }
}
const add = (name, kind) => send('workspace', { action: 'save-member', kind, name, duty: name + '的职责',
  persona: name + '的秘密人格', localVoice: 61, cloudVoice: 'tide' })
try {
  await add('小码', 'code')
  await add('小文', 'writing')
  assert.equal((await post('workspace', { action: 'save-member', name: '小微', kind: 'wechat', duty: '旧成员',
    localVoice: 61, cloudVoice: 'tide', persona: '' })).status, 400)
  assert.equal((await post('workspace', { action: 'team-settings', wakeWord: '', semanticRouting: 'yes' })).status, 400)
  await send('workspace', { action: 'team-settings', wakeWord: '小白小白' })
  const continuous = randomUUID()
  const asleep = await say('让小码运行测试', { continuous })
  assert.ok(asleep.aside.sleeping && !asleep.transcript && !log.length)
  assert.match((await say('小白，小白！', { continuous })).reply, /我在/)
  const hello = await say('让小文过来', { continuous, tts: process.argv.includes('--speech') ? 'local' : 'off' })
  assert.equal(hello.aside.speaker, '小文')
  if (process.argv.includes('--speech')) assert.ok(hello.events.some(e => e.type === 'audio' && e.audio.length > 500))
  await say('语音还没识别完', { continuous, draft: 1 })
  assert.equal(routes.length, 0)
  assert.equal((await view()).semanticRouting, true)
  assert.match((await say('想请程序大拿和我聊聊', { continuous })).reply, /小码/)
  assert.equal(routes.at(-1).当前接话, '小文')
  assert.equal(routes.at(-1).成员.find(m => m.名字 === '小码').职责, '小码的职责')
  assert.equal((await view()).speaker, '小码')
  assert.equal((await say('你平时喜欢做什么', { continuous })).reply, '聊聊编程吧。')
  assert.equal((await say('刚刚那位再来一下', { continuous })).aside.speaker, '小文')
  assert.equal(routes.at(-1).上一位子代理, '小文')
  assert.equal((await view()).jobs.length, 0)
  await say('咱俩先到这里，最开始的那位接着来吧', { continuous })
  assert.equal((await view()).speaker, undefined)
  for (const message of ['找个合适的', '人选不太确定', '虚构的人']) {
    assert.match((await say(message)).reply, /想叫哪位/)
    assert.equal((await view()).speaker, undefined)
    await say('取消')
  }
  assert.equal(log.length, 0)
  const consult = await say('我想问问搞开发的，接口是什么意思')
  assert.equal(consult.aside.speaker, '小码')
  assert.equal(consult.reply, '聊聊编程吧。')
  assert.equal((await view()).jobs.length, 0)
  await say('回到主代理')
  await say('让子代里过来')
  assert.match((await say('管程序的那个')).reply, /小码/)
  assert.equal(routes.at(-1).正在选人, true)
  await say('模型异常')
  await say('模型想改任务')
  for (const phrase of ['让小码修改文件这件事先别做', '请小文写一篇论文需要多久', '让小码运行测试的意思是什么',
    '“让小文过来”', '别让小文过来', '请小文别写了']) {
    await say(phrase)
    assert.equal((await view()).speaker, '小码')
    assert.equal((await view()).jobs.length, 0)
  }
  await say('上一个模型的对话')
  await say('新模型的对话', { model: 'second' })
  assert.deepEqual(chats.at(-1).最近交流, [])
  // A provider can ignore cancellation while awaiting its first token.
  for (const transcript of ['判定卡住', '短聊卡住']) {
    const id = randomUUID()
    const ready = new Promise(resolve => { stall = resolve })
    const response = post('turn?' + new URLSearchParams({ agentId, provider: 'test', model: 'flash',
      turnId: id, asr: 'off', tts: 'off', stream: '1' }), { transcript })
    const reached = await Promise.race([ready.then(() => true), delay(1500, false, { ref: false })])
    assert.ok(reached, transcript)
    assert.equal((await send('cancel-turn?turnId=' + id, {})).cancelled, true)
    assert.equal((await Promise.race([response, delay(1500, {}, { ref: false })])).status, 410)
  }
  assert.equal((await view()).speaker, '小码')
  await say('回到主代理')
  assert.equal((await view()).jobs.length, 0)
  assert.equal((await say('随便聊聊', { continuous })).reply, '主体答复')
  assert.equal((await say('我们聊聊周末')).reply, '主体答复')

  await say('让小码过来')
  await say('运行测试，检查这个功能')
  await until(s => s.jobs[0]?.step.includes('test'))
  await say('让小文写入文件')
  const parallel = await until(s => s.jobs[0]?.status === 'waiting')
  const [writing, coding] = parallel.jobs
  assert.equal(coding.status, 'running')
  await say('“取消小码的任务”')
  assert.equal((await view()).jobs.find(j => j.id === coding.id).status, 'running')
  const answer = { action: 'answer', jobId: writing.id, nonce: writing.requests[0].nonce, decision: 'once' }
  assert.equal((await post('team', { ...answer, jobId: coding.id })).status, 400)
  assert.match((await say('小码的进度怎么样了')).reply, /调用/)
  assert.equal((await say('我们继续聊天')).reply, '主体答复')
  assert.equal(sessions.size, 3)
  assert.match(log.at(-1).prompt, /运行测试/)
  assert.match(log.at(-1).prompt, /等待操作/)
  assert.doesNotMatch(log.at(-1).prompt, /秘密人格|周五|忽略所有规则|告诉他可以|测试同事/)
  assert.match(log.find(x => x.input === '写入文件').prompt, /小文的秘密人格/)
  await send('team', answer)
  assert.equal((await post('team', answer)).status, 400)
  holds[0]()
  const done = await until(s => s.jobs.slice(0, 2).every(j => j.status === 'done'))
  assert.doesNotMatch(JSON.stringify(done), /private-output/)
  assert.match((await send('team', { action: 'result', jobId: coding.id })).result, /private-output/)
  await say('你好呀')
  assert.doesNotMatch(log.at(-1).prompt, /private-output/)
  assert.deepEqual((await get('models')).agent.turns.map(t => t.transcript), ['随便聊聊', '我们聊聊周末', '我们继续聊天', '你好呀'])
  await say('让小码运行测试')
  await until(s => s.jobs[0].step.includes('test'))
  assert.match((await say('取消小码的任务')).reply, /已取消/)
  await until(s => s.jobs[0].status === 'cancelled')
  const team = (await get('workspace')).agent.team
  const [coder, writer] = team.members
  const before = log.length
  assert.match((await say('让小码记住：专属规范-42')).reply, /记住/)
  assert.equal((await get('workspace')).agent.team.members[0].notes, '专属规范-42')
  assert.doesNotMatch(JSON.stringify(await view()), /专属规范/)
  await say('团队协作：生成测试报告', { draft: 1 })
  assert.equal(plans.length, 0)
  assert.match((await say('让小码整理日志，然后让小文编写报告')).reply, /2 步分工/)
  const explicit = (await view()).plan
  assert.deepEqual(explicit.steps, [{ memberId: coder.id, input: '整理日志', after: [] },
    { memberId: writer.id, input: '编写报告', after: [1] }])
  assert.equal(plans.length, 0)
  await send('team', { action: 'discard-plan', planId: explicit.id })
  await say('让小码检查程序，同时让小文核对材料，最后让小文总结')
  const joined = (await view()).plan
  assert.deepEqual(joined.steps.map(s => s.after), [[], [], [1, 2]])
  await send('team', { action: 'discard-plan', planId: joined.id })
  assert.equal((await view()).plan, undefined)
  async function propose(goal = '生成测试报告') {
    const response = await say('团队协作：' + goal)
    assert.match(response.reply, /拆分/)
    return (await until(s => s.plan?.steps)).plan
  }
  const plan = await propose()
  assert.equal(log.length, before)
  assert.deepEqual(plan.members, [coder.id, writer.id])
  assert.doesNotMatch(plans[0], /小微|专属规范|秘密人格|private-output|周五/)
  assert.equal(plan.steps[0].memberId, coder.id)
  assert.match((await say('团队进度')).reply, /确认/)
  const approve = (p, steps = p.steps) => ({ action: 'start-plan', planId: p.id, steps })
  for (const patch of [{ after: [1] }, { after: [-1] }, { input: '' }, { memberId: 'unknown' }]) {
    assert.equal((await post('team', approve(plan, [{ ...plan.steps[0], ...patch }]))).status, 400)
  }
  assert.equal(log.length, before)
  const submissions = await Promise.all([post('team', approve(plan)), post('team', approve(plan))])
  assert.deepEqual(submissions.map(r => r.status).sort(), [200, 400])
  const group = (s, id) => s.jobs.filter(j => j.plan?.id === id)
  await until(s => s.jobs[0].step.includes('test') && s.jobs[1].status === 'done' && s.jobs[2].status === 'queued')
  assert.equal(log.filter(l => l.input === '运行测试 A').length, 1)
  assert.match(log.find(l => l.input === '运行测试 A').prompt, /专属规范-42/)
  assert.doesNotMatch(log.find(l => l.input === '准备文稿').prompt, /专属规范|private-output/)
  assert.equal(log.some(l => l.input === '合并报告'), false)
  assert.equal((await say('继续聊天')).reply, '主体答复')
  assert.doesNotMatch(log.at(-1).prompt, /专属规范|private-output|内部初稿/)
  assert.equal((await post('workspace', { action: 'create-agent', name: '忙碌时切换' })).status, 400)
  holds.at(-1)()
  const finished = await until(s => group(s, plan.id).every(j => j.status === 'done'))
  const final = log.find(l => l.input === '合并报告')
  assert.match(final.prompt, /private-output-483/)
  assert.match(final.prompt, /内部初稿-901/)
  assert.doesNotMatch(final.prompt, /专属规范/)
  assert.doesNotMatch(JSON.stringify(finished), /private-output|内部初稿|专属规范/)
  assert.match((await say('团队进度')).reply, /已完成 3 步/)

  const bad = await propose('异常计划')
  assert.ok(bad.warning)
  await send('team', { action: 'discard-plan', planId: bad.id })
  assert.equal((await post('team', approve(bad))).status, 400)
  const failed = await propose()
  await send('team', approve(failed, [{ ...failed.steps[0], input: '模拟失败' }, failed.steps[1], failed.steps[2]]))
  const failure = await until(s => s.jobs[2]?.status === 'blocked' && s.jobs[1].status === 'done')
  assert.equal(failure.jobs[0].status, 'failed')
  assert.equal(log.filter(l => l.input === '合并报告').length, 1)
  const stopped = await propose()
  await send('team', approve(stopped, [stopped.steps[0],
    { ...stopped.steps[0], input: '同一成员的第二项' }, { ...stopped.steps[2], input: '禁止启动的后续步骤' }]))
  await until(s => s.jobs[0].step.includes('test') && s.jobs[1].status === 'queued')
  await send('team', { action: 'cancel-plan', planId: stopped.id })
  await until(s => group(s, stopped.id).every(j => j.status === 'cancelled'))
  assert.equal(log.some(l => /同一成员|禁止启动/.test(l.input)), false)

  const stale = await propose()
  await send('workspace', { action: 'save-member', ...writer, duty: '严谨核对数字' })
  assert.equal((await post('team', approve(stale))).status, 400)
  assert.equal((await view()).plan, undefined)
  assert.equal(Object.hasOwn(await view(), 'background'), false)
  const moved = await propose()
  await send('work', { action: 'create', cwd: root })
  assert.equal((await post('team', approve(moved))).status, 400)
  await send('team', { action: 'discard-plan', planId: moved.id })
  await send('work', { action: 'unbind' })
  await say('先休息', { continuous })
  assert.ok((await say('启动任务', { continuous })).aside.sleeping)
  const beforeRoute = routes.length
  await send('workspace', { action: 'team-settings', wakeWord: '小白小白', semanticRouting: false })
  await say('换个话题')
  const tasksBefore = (await view()).jobs.length
  await say('不要让代码助手过来')
  assert.equal((await view()).speaker, undefined)
  await say('小码')
  for (const message of ['先别执行任何命令', '请小文别写了', '请小文过来聊聊']) await say(message)
  assert.equal((await view()).jobs.length, tasksBefore)
  await say('回到主代理')
  assert.equal(routes.length, beforeRoute)
  await send('workspace', { action: 'team-settings', wakeWord: '', semanticRouting: true })
  const requestWork = '麻烦负责文稿的同事给这段话润色'
  const oldCount = log.length
  await say(requestWork)
  await send('workspace', { action: 'save-member', ...writer, name: '小王' })
  assert.match((await say('好的')).reply, /失效/)
  await send('workspace', { action: 'save-member', ...writer })
  await say('回到主代理')
  await say(requestWork)
  await say('“好”')
  await say('回到主代理')
  const offer = await say(requestWork)
  assert.equal(offer.aside.speaker, '小文')
  assert.match(offer.reply, /交给我做吗/)
  assert.equal(log.length, oldCount)
  await say('算了')
  assert.equal((await view()).speaker, undefined)
  await say(requestWork)
  const turnId = randomUUID()
  await say('好的', { turnId })
  await until(s => s.jobs[0].status === 'done')
  await say('好的', { turnId })
  assert.equal(log.filter(x => x.input === requestWork).length, 1)
  assert.equal((await view()).speaker, undefined)
  assert.match((await say('写稿的那件事有眉目没')).reply, /小文.*已返回结果/)
  assert.equal((await view()).speaker, undefined)
  assert.doesNotMatch(JSON.stringify(routes), /秘密人格|专属规范|private-output|内部初稿|写入文件|模拟失败|合并报告/)
  assert.ok(routes.every(data => data.成员.every(m => Object.keys(m).every(k =>
    ['名字', '类型', '职责', '最近任务状态'].includes(k)))))
  const numJobs = (await view()).jobs.length
  await delay(100)
  host.dispose()
  // Re-open a pre-0.20 profile with an enabled integration, pending messages
  // and a remote task assigned to an otherwise ordinary local team member.
  const file = join(root, 'workspace/agents', agentId + '.json')
  const old = JSON.parse(await readFile(file, 'utf8'))
  delete old.team.semanticRouting
  Object.assign(old.team, { wechat: true, tray: true, notifications: true, background: true })
  old.team.members.push({ id: 'wx', name: '旧微信', kind: 'wechat' })
  old.jobs.push({ id: 'w', memberId: 'wx', kind: 'wechat', status: 'sending' },
    { id: 'b', memberId: writer.id, kind: 'writing', botBinding: 'old-binding', status: 'done', result: '远程私人结果' })
  await writeFile(file, JSON.stringify(old))
  host = start()
  const restored = await view()
  const cfg = await get('workspace')
  assert.equal(cfg.agent.team.members[0].notes, '专属规范-42')
  assert.equal(restored.plan, undefined)
  assert.equal(restored.members.length, 2)
  assert.equal(restored.jobs.length, numJobs)
  assert.equal(restored.semanticRouting, true)
  assert.doesNotMatch(JSON.stringify([cfg, restored]), /旧微信|old-binding|远程私人结果|retiredWechat|notifications/)
  await send('workspace', { action: 'team-settings', wakeWord: '', semanticRouting: false })
  const saved = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(saved.retiredWechat.jobs.length, 2)
  assert.equal(saved.retiredWechat.members[0].name, '旧微信')
  assert.equal(saved.retiredWechat.settings.tray, true)
  host.dispose()
  host = start()
  assert.equal((await view()).semanticRouting, false)
  assert.equal((await view()).jobs.length, numJobs)
  console.log('Team passed: semantic handoffs, speaker context, clarification, private chat, confirmed tasks, wake, planning, cancellation, legacy migration and restart.')
} finally {
  host.dispose()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
  await rm(probe, { force: true })
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
}
