import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm, mkdir, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const temp = await mkdtemp(join(tmpdir(), 'dsh-workspace-ui-'))
const screenshots = resolve('dist', 'ui-preview')
const prior = process.env.DSH_VOICE_PET_AGENT_PATH
process.env.DSH_VOICE_PET_AGENT_PATH = join(temp, 'agent.json')
process.env.DSH_VOICE_PET_DATA_ROOT = join(temp, 'workspace')
const bundle = await build({ stdin: { contents: `
import React from 'react'; import { createRoot } from 'react-dom/client';
import { VoicePetPanel } from './src/client/VoicePetPanel'
createRoot(document.getElementById('app')).render(<VoicePetPanel />)
`, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife' })
const probe = resolve('dist', 'ui-probe-' + randomUUID() + '.mjs')
await build({ entryPoints: ['src/host/voice-routes.ts'], platform: 'node', format: 'esm', bundle: true, outfile: probe })
const { createVoiceRoutes } = await import(pathToFileURL(probe).href)
const sent = []
let inbox = []
let hidden = false, notify = [], restores = 0
const mockWeChat = async request => {
  if (request.action === 'restore') {
    restores++
    hidden = false
    return { mode: 'ocr', window: 'fixture', background: request.background, rows: inbox }
  }
  if (request.action === 'scan') return hidden ? { error: '模拟托盘' } : { mode: 'ocr', window: 'fixture', version: '4.x（模拟）', rows: inbox }
  assert.equal(request.action, 'send')
  sent.push(request)
  inbox = []
  return { submitted: true }
}
const secrets = new Map()
const credentials = {
  async describe(ref) { return { configured: secrets.has(ref), writable: true } },
  async resolve(ref) { return secrets.has(ref) ? { value: secrets.get(ref) } : undefined },
  async set(ref, value) { secrets.set(ref, value) },
  async unset(ref) { secrets.delete(ref) },
}
const scan = Promise.withResolvers()
const host = createVoiceRoutes({
    listProviders: () => [{ id: 'local-test' }], listModels: async () => [{ id: 'test' }],
    async *stream({system}) {
      const text = system.includes('任务规划员') ? JSON.stringify({ steps: [
        { member: '小研', input: '梳理实验记录，按样品整理缺陷深度和检测误差。', after: [] },
        { member: '小文', input: '根据实验要点撰写组会汇报，列出结论和下一步建议。', after: [1] },
      ] }) : system.startsWith('你是子代理小研') ? '实验记录概要' : system.startsWith('你是子代理小文') ? '组会报告摘要' : '可以，明天下午三点见。'
      if (text === '组会报告摘要') assert.match(system, /实验记录概要/)
      yield { type: 'text-delta', text }
      yield { type: 'finish', reason: { kind: 'completed' } }
    },
}, () => credentials, undefined, {}, mockWeChat, {
  listen(fn) { fn('ready'); return () => {} },
  async notifications(action) { return { access: 'allowed', rows: action === 'scan' ? notify : [] } },
}, {
  async qr() { return { qrcode: 'fake', qrcode_img_content: 'https://liteapp.weixin.qq.com/simulated' } },
  async status() { await scan.promise; return { status: 'confirmed', ilink_bot_id: 'test', ilink_user_id: 'dummy1234', bot_token: 'fake' } },
  async poll(_, __, ___, signal) { await once(signal, 'abort'); return {} },
})
const routes = new Map(host.routes.map(r => [r.path, r.handler]))
const server = createServer((req, res) => {
  if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end('<!doctype html><html><meta charset="utf-8"><title>Agent workspace test</title><body style="margin:0;background:#f3f5f7"><div id="app" style="height:100vh"></div><script src="/test.js"></script></body></html>'); return }
  if (req.url === '/test.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(bundle.outputFiles[0].contents); return }
  const handler = routes.get(req.url.split('?')[0])
  if (handler) void handler(req, res); else res.writeHead(404).end()
})
server.listen(0, '127.0.0.1'); await once(server, 'listening')
let browser
try {
  let executablePath = process.env.DSH_TEST_BROWSER
  if (!executablePath) {
    for (const candidate of ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe']) {
      if (await access(candidate).then(() => true, () => false)) { executablePath = candidate; break }
    }
  }
  if (!executablePath) throw new Error('Set DSH_TEST_BROWSER to a Chromium executable.')
  browser = await chromium.launch({ executablePath, headless: true })
  const page = await browser.newPage({ viewport: { width: 1180, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  const base = 'http://127.0.0.1:' + server.address().port
  await page.addInitScript(() => localStorage.setItem('dsh-voice-pet:speech-preferences', JSON.stringify({ tts: 'off', asr: 'off' })))
  await page.goto(base)
  page.setDefaultTimeout(9000)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '智能体与人格', exact: true }).click()
  await page.getByLabel('新智能体名称').fill('科研助手')
  await page.getByRole('button', { name: '创建智能体', exact: true }).click()
  await page.getByLabel('系统人格提示词').fill('你是科研伙伴，解释简洁，先给出依据。')
  await page.getByRole('button', { name: '保存智能体配置（保留会话）' }).click()
  await page.getByRole('button', { name: '知识库', exact: true }).click()
  await page.getByLabel('知识库名称').fill('研究计划')
  await page.getByRole('button', { name: '创建 / 关联目录' }).click()
  await page.getByLabel('选择知识库').selectOption({ label: '研究计划' })
  await page.locator('input[type=file]').setInputFiles({ name: '工作计划.md', mimeType: 'text/markdown', buffer: Buffer.from('下周最紧急：周一提交博士论文修改稿。') })
  await page.getByRole('link', { name: '工作计划.md', exact: true }).waitFor({ timeout: 15_000 })
  await page.getByText('已索引', { exact: true }).waitFor()
  await page.getByRole('button', { name: '会话记忆与画像', exact: true }).click()
  await page.getByLabel('手动添加一条固定记忆').fill('我是嵌入式初学者，请从基础概念解释。')
  await page.getByRole('button', { name: '添加固定记忆', exact: true }).click()
  await page.getByLabel('记忆内容').waitFor()
  assert.equal(await page.getByLabel('记忆内容').inputValue(), '我是嵌入式初学者，请从基础概念解释。')
  await page.getByLabel('切换智能体').selectOption({ label: '默认桌宠' })
  await page.getByText('暂无会话记忆。', { exact: true }).waitFor()
  await page.getByLabel('切换智能体').selectOption({ label: '科研助手' })
  await page.getByLabel('记忆内容').waitFor()
  await mkdir(screenshots, { recursive: true })
  const capture = file => page.screenshot({ path: join(screenshots, file + '.png'), fullPage: true })
  await capture('agent-workspace-desktop')
  await page.setViewportSize({ width: 560, height: 900 })
  await capture('agent-workspace-mobile')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2), false, 'Workspace must not overflow narrow layouts')
  await page.setViewportSize({ width: 1120, height: 860 })
  const button = name => page.getByRole('button', { name, exact: true })
  await button('关闭').click()
  await button('管理团队').click()
  await page.getByLabel('子代理名字').fill('小微')
  await page.getByLabel('子代理人格').fill('自然简洁，语气温和。')
  await button('添加子代理').click()
  await button('小微 · 微信回复').waitFor()
  await page.getByLabel('子代理名字').fill('小码')
  await page.getByLabel('工作类型').selectOption('code')
  await button('添加子代理').click()
  await button('小码 · 编程与验证').waitFor()
  for (const [name, kind] of [['小文', 'writing'], ['小研', 'custom']]) {
    await page.getByLabel('子代理名字').fill(name)
    await page.getByLabel('工作类型').selectOption(kind)
    await page.getByLabel('工作职责').fill(name === '小研' ? '分析实验数据，标明不确定性。' : '撰写组会报告和总结。')
    await page.getByLabel('专属记忆').fill('按样品编号分组。')
    await button('添加子代理').click()
    await page.getByText('已保存，可以说“让' + name + '过来”。').waitFor()
  }
  await button('小研 · 自定义工作').click()
  assert.equal(await page.getByLabel('专属记忆').inputValue(), '按样品编号分组。')
  await capture('team-settings')
  await button('关闭').click()
  await page.getByText('今天想一起做点什么？').waitFor()
  await capture('home')
  await button('团队任务').click()
  await button('机器人设置').click()
  await button('获取二维码').click()
  const qr = page.getByAltText('微信机器人配对二维码')
  await qr.waitFor()
  assert.match(await qr.getAttribute('src'), /^data:image\//)
  await capture('bot-pair')
  await page.setViewportSize({ width: 320, height: 720 })
  assert.ok(await page.locator('.dvp-vtab-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await capture('bot-narrow')
  await page.setViewportSize({ width: 1120, height: 860 })
  scan.resolve()
  await button('确认连接').click()
  const remote = page.getByLabel('允许远程派工')
  await remote.waitFor()
  assert.equal(await remote.isChecked(), false)
  await remote.click()
  await page.waitForSelector('.dvp-bot-toggle input:checked:enabled')
  await capture('bot-connected')
  await button('断开并清除本机绑定').click()
  await button('获取二维码').waitFor()
  assert.equal(secrets.size, 0)
  await button('关闭').click()
  assert.equal(await page.getByText('手动转入微信消息').count(), 0)
  await button('连接微信').click()
  await page.getByText(/本机窗口识别 · 0 个未读会话/).waitFor()
  inbox = [{ channel: 'ocr', window: 'fixture', from: '测试同事', avatar: 'blue', badge: '2', preview: '明天下午三点开会，可以吗？' }]
  await page.getByText('微信有新消息，测试同事发来的。').waitFor()
  await button('选择并查看 · 测试同事').waitFor()
  await capture('wechat-connected')
  await button('收起团队').click()
  const ask = async (q, answer) => {
    await page.getByLabel('输入消息').fill(q)
    await button('发送').click()
    await page.locator('.dvp-transcript .dvp-bubble[data-side=pet]').filter({ hasText: answer }).last().waitFor()
  }
  await ask('说了什么', '测试同事说')
  await ask('让子代理过来', '我是小微')
  await ask('回复微信，礼貌地答应他', '发前请你确认')
  await ask('回复得怎么样了', '草稿待确认')
  await button('1 项待确认').click()
  await button('确认发送给 测试同事').waitFor()
  await page.getByText('可以，明天下午三点见。', { exact: true }).waitFor()
  await capture('team-chat')
  await page.setViewportSize({ width: 440, height: 820 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2), false, 'Team overflow')
  await capture('team-narrow')
  assert.equal(sent.length, 0)
  await button('确认发送给 测试同事').click()
  await page.getByText('已提交给微信', { exact: true }).waitFor()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].target.from, '测试同事')
  assert.equal(sent[0].text, '可以，明天下午三点见。')
  await page.setViewportSize({ width: 1120, height: 860 })
  hidden = true
  await button('托盘提醒设置').click()
  await page.getByLabel('启用托盘提醒').check()
  await page.getByLabel('从 Windows 通知读取微信预览').check()
  await page.getByLabel('关闭桌宠面板后继续检查未读消息').check()
  await capture('tray-settings')
  await button('保存主代理设置').click()
  await page.getByText('主代理设置已保存。').waitFor()
  await button('关闭').click()
  await page.getByText('通知预览 · 已授权').waitFor()
  const from = '模拟联系人', text = '十点来讨论方案'
  notify = [{ id: '1', at: Date.now(), from, text }]
  inbox = [{ channel: 'ocr', window: 'fixture', from, avatar: 'green', badge: '1', preview: text }]
  await button('选择并查看 · 模拟联系人').waitFor({ timeout: 14000 })
  await capture('wechat-tray')
  await ask('谁发的', '是模拟联系人发来的')
  await ask('说了什么', '十点来讨论方案')
  await ask('让小微过来', '我是小微')
  await ask('就回他，十点见', '发前请你确认')
  await button('在后台核对微信会话').waitFor()
  assert.equal(await button('确认发送给 模拟联系人').count(), 0)
  assert.equal(restores, 0)
  await capture('tray-draft')
  await button('在后台核对微信会话').click()
  await button('确认发送给 模拟联系人').waitFor()
  assert.equal(sent.length, 1)
  assert.equal(restores, 1)
  await button('确认发送给 模拟联系人').click()
  await page.getByText('已提交给微信', { exact: true }).nth(1).waitFor()
  assert.equal(sent.length, 2)
  assert.equal(sent[1].text, '十点见')
  await button('断开微信').click()
  await button('连接微信').waitFor()
  assert.equal(await page.getByText('选择并查看 · 测试同事').count(), 0)
  await button('收起团队').click()
  await page.setViewportSize({ width: 1180, height: 900 })
  await button('团队协作').click()
  await page.getByLabel('输入消息').fill('整理红外热成像实验记录，准备组会汇报')
  await button('生成分工').click()
  await button('确认执行 2 步').waitFor()
  await page.getByLabel('第 2 步任务').fill('按样品分组撰写组会报告，列出结论和下一步建议。')
  await button('＋ 添加步骤').click()
  await button('移除第 3 步').click()
  await capture('plan')
  await button('收起团队').click()
  await button('1 项待确认').click()
  assert.match(await page.getByLabel('第 2 步任务').inputValue(), /按样品分组/)
  await button('确认执行 2 步').click()
  await page.getByText('完成 2 / 2 步').waitFor()
  await button('查看结果').last().click()
  await page.getByText('组会报告摘要').waitFor()
  await ask('团队进度', '已完成 2 步')
  await page.emulateMedia({ colorScheme: 'dark' })
  await capture('done-dark')
  for (const width of [900, 700, 440, 360, 320]) {
    await page.setViewportSize({ width, height: 700 })
    const overflow = await page.locator('.dvp-shell, .dvp-chat, .dvp-team, .dvp-team-body, .dvp-composer-area').evaluateAll(nodes =>
      nodes.filter(n => n.scrollWidth > n.clientWidth + 2).map(n => n.className))
    assert.deepEqual(overflow, [], 'Overflow at ' + width + 'px: ' + overflow.join(','))
  }
  assert.deepEqual(errors, [])
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log('Browser UI passed: profiles, knowledge, isolated notes, simulated WeChat, plan editing, handoff, review, result, dark and narrow layouts. Screenshots in dist/ui-preview/.')
} finally {
  await browser?.close(); host.dispose(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve))
  await rm(probe, { force: true })
  if (prior === undefined) delete process.env.DSH_VOICE_PET_AGENT_PATH; else process.env.DSH_VOICE_PET_AGENT_PATH = prior
  assert.equal(dirname(temp), resolve(tmpdir()))
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
