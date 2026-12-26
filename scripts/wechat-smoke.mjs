import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { buildWeChat } from './build-wechat.mjs'

// Only this mock executable is reachable. It links the real OCR and JSON code but no Win32 window code.
const fixture = buildWeChat(true)
execFileSync(fixture, ['--fixtures'], { windowsHide: true, stdio: 'inherit', timeout: 60_000 })
const temp = await mkdtemp(join(tmpdir(), 'pet-offline-微信 '))
try {
  const probe = join(temp, 'inbox.mjs')
  await copyFile(fixture, join(temp, 'wechat-bridge.exe'))
  await build({ entryPoints: ['src/host/wechat.ts'], outfile: probe, platform: 'node', format: 'esm', bundle: true })
  const { WeChatInbox, windowsWeChat } = await import(pathToFileURL(probe).href)
  const signal = AbortSignal.timeout(30_000)
  const scan = await windowsWeChat({ action: 'scan' }, signal)
  assert.equal(scan.version, 'offline')
  assert.equal(scan.window, 'local-fixture')
  assert.equal(scan.mode, 'ocr')
  assert.equal(scan.rows.length, 1)
  const [target] = scan.rows
  assert.equal(target.preview, '明天下午三点开会')
  assert.equal(target.from, '测试同事')
  assert.ok(target.avatar && target.badge && !target.point && !target.bounds)
  const text = '明天下午三点见'
  for (const request of [
    { target: { ...target, window: 'changed' }, text },
    { target: { ...target, avatar: 'changed' }, text },
    { target: { ...target, badge: 'changed' }, text },
    { target: { ...target, preview: 'changed' }, text },
    { target: { ...target, from: '测' }, text },
    { target: { ...target, channel: 'uia' }, text },
    { target, text: '包含\n换行' },
    { target, text: '长'.repeat(241) },
    { target, text: '表情😀' },
  ]) {
    const result = await windowsWeChat({ action: 'send', ...request }, signal)
    assert.equal(result.attempted, false)
    assert.ok(result.error && !result.submitted)
  }
  const inbox = new WeChatInbox()
  await inbox.poll()
  assert.match(inbox.connection, /offline.*本机窗口识别/)
  assert.equal(inbox.unread, undefined)
  const id = inbox.messages[0].id
  assert.equal(inbox.choose(id).text, target.preview)
  assert.equal((await inbox.send(id, text)).submitted, true)
  assert.ok((await inbox.send(id, text)).error)
  inbox.close()
  console.log('WeChat offline IPC passed: Node → fixture process → OCR, UTF-8 JSON, changed targets, invalid drafts and single submission.')
} finally {
  assert.equal(dirname(temp), resolve(tmpdir()))
  await rm(temp, { recursive: true, force: true, maxRetries: 3 })
}
