// Entirely synthetic. No real window, Windows notification API, network, or LLM is used.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const probe = resolve('dist', 'tray-probe-' + randomUUID() + '.mjs')
await build({ stdin: { contents: "export { Team } from './src/host/team'; export * from './src/host/wechat'",
  resolveDir: process.cwd() }, platform: 'node', format: 'esm', bundle: true, outfile: probe })
const { Team, WeChatInbox, preview } = await import(pathToFileURL(probe).href)
let now = Date.now()
const real = Date.now
Date.now = () => now
const from = '通知同事', text = '测试预览-6349', key = 'window-123'
const contact = (name = from, body = text) => ({ channel: 'uia', window: key, from: name, label: name + '\n已置顶\n[4条] \n' + body + '\n19:44\n' })
const toast = (id, name = from, body = text, at = now) => ({ at, id, from: name, text: body })
let rows = [], notices = [toast('history')], access = 'denied', hidden = true, minimized = false
let emit, closed = 0, allowRestore = true
const operations = [], windows = [], sent = []
const services = {
  async notifications(action) {
    operations.push(action)
    if (action === 'authorize') access = 'allowed'
    return { access, rows: action === 'scan' ? notices : undefined }
  },
  listen(callback) { emit = callback; emit('ready'); return () => { closed++; emit = undefined } },
}
async function wechat(request) {
  windows.push(request)
  if (request.action === 'send') { sent.push(request); return { submitted: true } }
  if (request.action === 'restore') {
    if (!allowRestore) return { error: '模拟窗口已变化' }
    hidden = minimized = false
  }
  if (hidden || (minimized && !request.minimized)) return { error: '模拟不可读' }
  return { mode: 'uia', window: key, rows, minimized, background: request.background }
}
const leader = { name: '主代理', id: 'one', team: { wechat: true,
  members: [{ id: 'wx', kind: 'wechat', name: '小微', persona: '', duty: '回复微信' }] } }
const workspace = { active: leader, activeId: leader.id, async save() {} }
const team = new Team(workspace, {}, () => { throw Error('No model expected') }, wechat, services)
const say = async input => (await team.handle(input, randomUUID(), {})).reply
const tick = async (ms = 5000) => {
  now += ms
  team.sync()
  await team.inbox.poll()
  return team.view()
}
const action = data => team.jobs.action(data, team.inbox)
try {
  assert.equal(preview(contact()).text, text)
  assert.equal(preview({ ...contact(), label: from + ' [4条] 免打扰' }), undefined)
  await tick()
  assert.equal(emit, undefined)
  assert.deepEqual(operations, [])
  assert.deepEqual(windows[0], { action: 'scan' })
  leader.team.tray = true
  const trayOnly = await tick()
  assert.equal(trayOnly.signal, 'ready')
  assert.equal(windows.at(-1).minimized, true)
  emit('flash')
  const first = team.view().notice
  assert.match(first.text, /可能有新消息/)
  emit('flash')
  assert.equal(team.view().notice.id, first.id)
  assert.match(await say('谁发的'), /暂时看不到/)
  assert.deepEqual(operations, [])
  leader.team.notifications = true
  const denied = await tick()
  assert.equal(closed, 1)
  assert.equal(denied.access, 'denied')
  assert.equal(denied.inbox.length, 0)
  assert.equal(operations.includes('authorize'), false)
  await team.inbox.tray.authorize()
  assert.equal((await tick()).inbox.length, 0, 'Do not replay historical notifications')
  notices.push(toast('hidden', '微信', ''))
  assert.ok((await tick()).hint)
  assert.match(await say('说了什么'), /暂时看不到/)
  assert.equal(team.inbox.current, undefined)
  notices.push(toast('current'))
  const appeared = await tick()
  assert.match(appeared.notice.text, /通知同事/)
  assert.equal(appeared.source, 'notifications')
  assert.equal(appeared.hint, undefined)
  assert.equal(appeared.inbox.length, 1)
  assert.ok(!JSON.stringify(appeared).includes(text))
  assert.equal((await tick()).inbox[0].id, appeared.inbox[0].id)
  assert.equal(await say('谁发的'), '是通知同事发来的。')
  assert.equal(await say('说了什么'), from + '说，' + text)
  assert.equal((await tick()).notice, undefined, 'No duplicate announcement')
  await tick(16000)
  emit('flash')
  assert.match(await say('回复他，好的'), /只有提醒/)
  assert.equal(team.inbox.current, undefined)
  assert.ok(!team.view().jobs.length)
  team.inbox.choose(appeared.inbox[0].id)
  await say('让子代理过来')
  await say('就回他，测试回信-231')
  const job = team.view().jobs[0]
  assert.equal(job.review.needsCheck, true)
  assert.doesNotMatch(JSON.stringify(leader) + team.jobs.briefing(), /通知同事|测试预览|测试回信/)
  const early = { action: 'send', jobId: job.id, ...job.review }
  await assert.rejects(action(early), /不能直接发送/)
  assert.ok((await team.inbox.send(appeared.inbox[0].id, '禁止直接发送')).error)
  assert.ok(windows.every(w => w.action === 'scan'), 'Never restore automatically')
  const check = { action: 'verify', jobId: job.id, nonce: job.review.nonce }
  allowRestore = false
  await assert.rejects(action(check), /窗口已变化/)
  allowRestore = true
  rows = [contact(), contact()]
  await assert.rejects(action(check), /唯一/)
  assert.equal(team.inbox.current, undefined, 'Selection cannot silently switch sources')
  rows = [contact(from, '新预览')]
  await assert.rejects(action(check), /唯一/)
  rows = [contact()]
  await action(check)
  const reviewed = team.view().jobs[0].review
  assert.equal(reviewed.needsCheck, false)
  assert.notEqual(reviewed.nonce, job.review.nonce)
  assert.equal(windows.at(-1).background, true)
  await assert.rejects(action(early), /失效/)
  assert.equal(sent.length, 0)
  const final = { action: 'send', jobId: job.id, ...reviewed }
  await action(final)
  await assert.rejects(action(final), /失效/)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].target, rows[0])

  rows = []
  await tick()
  minimized = true
  rows = [contact('最小化同事', '换个时间')]
  const mini = await tick()
  assert.equal(mini.source, 'minimized')
  assert.equal(mini.notice.text.includes('最小化同事'), true)
  assert.match(await say('说了什么'), /换个时间/)
  await say('让小微过来')
  await say('就回他，好的')
  const pending = team.view().jobs[0]
  assert.ok(pending.review.needsCheck)
  await tick(310000)
  assert.equal(team.view().jobs[0].review, undefined)
  await assert.rejects(action({ action: 'verify', jobId: pending.id, nonce: pending.review.nonce }), /失效/)
  assert.match(await say('后台查看微信'), /放到其他窗口后面/)
  assert.equal(windows.at(-1).window, key)
  assert.equal(windows.at(-1).background, true)
  hidden = true
  notices = [toast('second', '另一位同事', '另一条预览', now + 1)]
  assert.equal((await tick()).inbox[0].from, '另一位同事')
  workspace.active = { ...leader, id: 'two', jobs: [] }
  workspace.activeId = 'two'
  assert.deepEqual((await tick()).inbox, [])
  assert.equal(closed, 2)
  assert.equal((await tick()).notice, undefined)
  workspace.active.team = { ...leader.team, wechat: false }
  assert.equal(team.view().tray, false)
  assert.equal(emit, undefined)
  assert.equal(sent.length, 1)
  const noTray = new WeChatInbox(wechat)
  await noTray.poll()
  noTray.close()
  console.log('Tray tests passed: opt-in, shell hints, permission, history, identity, private drafts, verified restore, nonce rotation, expiry and isolation.')
} finally {
  Date.now = real
  team.dispose()
  await rm(probe, { force: true })
}
