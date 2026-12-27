import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

// The shell's real desktop is never queried. Every shortcut is a dummy text file.
const bundle = await build({ entryPoints: ['src/host/desktop-tidy.ts'], platform: 'node', format: 'esm', bundle: true, write: false })
const dist = resolve('dist')
await mkdir(dist, { recursive: true })
const testRoot = await mkdtemp(join(dist, 'tidy-test-'))
const probe = join(testRoot, 'probe.mjs')
const fake = join(testRoot, '模拟桌面')
const outside = join(testRoot, 'outside')
const anchor = join(testRoot, 'anchor')
const dev = join(fake, '快捷方式 · 编程开发')
const browser = join(fake, '快捷方式 · 浏览器')
const links = join(fake, '快捷方式 · 网页链接')
const office = join(fake, '快捷方式 · 办公学习')
const server = createServer()
try {
  await writeFile(probe, bundle.outputFiles[0].contents)
  const { createTidyRoute } = await import(pathToFileURL(probe))
  const workspace = { ready: Promise.resolve(), anchor, activeId: 'owner-a' }
  let lookups = 0
  const start = () => createTidyRoute(workspace, async () => { lookups++; return fake })
  let route = start()
  server.on('request', (req, res) => route(req, res))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/voice-pet/v1/desktop-tidy'
  async function send(body, expected = 200, headers = {}) {
    const res = await fetch(url, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'desktop-tidy', ...headers },
      body: JSON.stringify({ agentId: 'owner-a', ...body }) })
    const data = await res.text()
    if (expected) assert.equal(res.status, expected, data)
    assert.ok(!data.includes('tidy-test-') && !data.includes('private-content'))
    return { status: res.status, ...JSON.parse(data) }
  }
  const preview = (mode = 'group', agentId) => send({ action: 'preview', mode, ...(agentId && { agentId }) })
  const confirm = (plan, selection, expected) => send({ action: 'confirm', nonce: plan.nonce, selection }, expected)
  const names = plan => plan.items.map(item => item.name).sort()
  const indexes = (plan, ...picked) => picked.map(name => plan.items.findIndex(item => item.name === name))
  const content = async path => readFile(path, 'utf8')
  await send({ action: 'preview', mode: 'group' }, 403, { origin: 'https://example.org' })
  await send({ action: 'preview', mode: 'group' }, 415, { 'X-Voice-Pet-Request': 'other' })
  await send({ action: 'preview', mode: 'unknown' }, 400)
  await send({ action: 'confirm', nonce: 'unsolicited', selection: [0], path: outside }, 409)
  assert.equal(lookups, 0)

  await mkdir(fake)
  await mkdir(outside)
  await mkdir(office)
  await symlink(outside, browser, 'junction')
  const code = '编程 Python [a] & $x.lnk', git = "Git's.lnk", urlName = '资料.url'
  const unchanged = ['原始文稿.docx', '照片.png', 'project.exe', 'Chrome.lnk', 'Word.lnk', 'Player.LNK']
  for (const name of [...unchanged, code, git, urlName, 'Steam.lnk']) {
    await writeFile(join(fake, name), 'private-content ' + name)
  }
  await writeFile(join(office, 'Word.lnk'), 'existing')
  const initial = await readdir(fake)
  const first = await preview()
  assert.deepEqual(names(first), [code, git, urlName, 'Player.LNK', 'Steam.lnk'].sort())
  assert.equal(first.skipped, 2)
  assert.deepEqual(await readdir(fake), initial)
  await assert.rejects(readdir(anchor), { code: 'ENOENT' })
  await send({ action: 'preview', agentId: 'owner-b', mode: 'group' }, 412)
  for (const bad of [[-1], [0, 0], [], [1000], ['0'], [1.5]]) await confirm(first, bad, 409)
  await confirm({ nonce: 'bad' }, [0], 409)
  const next = await preview()
  await confirm(first, [0], 409)
  workspace.activeId = 'owner-b'
  await confirm(next, [0], 412)
  await send({ action: 'confirm', agentId: 'owner-b', nonce: next.nonce, selection: [0] }, 409)
  workspace.activeId = 'owner-a'
  const plan = await preview()
  await writeFile(join(fake, 'Steam.lnk'), 'modified after preview')
  const selected = indexes(plan, code, git, urlName, 'Steam.lnk')
  const results = await Promise.all([confirm(plan, selected, 0), confirm(plan, selected, 0)])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  assert.deepEqual(results.find(r => r.status === 200), { status: 200, mode: 'group', moved: 3, skipped: 1 })
  await confirm(plan, selected, 409)
  for (const [folder, name] of [[dev, code], [dev, git], [links, urlName]]) {
    assert.equal(await content(join(folder, name)), 'private-content ' + name)
    await assert.rejects(content(join(fake, name)), { code: 'ENOENT' })
  }
  for (const name of unchanged) assert.equal(await content(join(fake, name)), 'private-content ' + name)
  assert.equal(await content(join(office, 'Word.lnk')), 'existing')
  assert.equal(await content(join(fake, 'Steam.lnk')), 'modified after preview')
  assert.deepEqual(await readdir(outside), [])

  route = start()
  workspace.activeId = 'owner-b'
  assert.deepEqual(names(await preview('restore', 'owner-b')), [])
  workspace.activeId = 'owner-a'
  await writeFile(join(fake, git), 'do not overwrite')
  const restore = await preview('restore')
  assert.deepEqual(names(restore), [code, urlName].sort())
  assert.equal(restore.skipped, 1)
  await writeFile(join(fake, code), 'late conflict')
  assert.deepEqual(await confirm(restore, [0, 1]), { status: 200, mode: 'restore', moved: 1, skipped: 1 })
  assert.equal(await content(join(fake, code)), 'late conflict')
  assert.equal(await content(join(fake, git)), 'do not overwrite')
  assert.equal(await content(join(fake, urlName)), 'private-content ' + urlName)
  await rename(join(fake, git), join(fake, 'unrelated.txt'))
  await rename(join(fake, code), join(fake, 'unrelated2.txt'))
  const remaining = await preview('restore')
  assert.deepEqual(names(remaining), [code, git].sort())
  assert.equal((await confirm(remaining, [0, 1])).moved, 2)
  assert.deepEqual(names(await preview('restore')), [])
  assert.deepEqual(await readdir(dev), [])
  assert.deepEqual(await readdir(links), [])
  const replaced = await preview()
  await rename(join(fake, git), join(fake, 'old'))
  await writeFile(join(fake, git), 'replaced')
  assert.equal((await confirm(replaced, indexes(replaced, git))).moved, 0)
  assert.equal(await content(join(fake, git)), 'replaced')
  console.log('Desktop tidy passed: opt-in preview, selection, grouping, replay, isolation, changes, junction, conflicts and persistent undo.')
} finally {
  server.close()
  assert.equal(dirname(testRoot), dist)
  assert.match(basename(testRoot), /^tidy-test-[A-Za-z0-9]+$/)
  await unlink(browser).catch(error => { if (error.code !== 'ENOENT') throw error })
  await rm(testRoot, { recursive: true, force: true })
}
