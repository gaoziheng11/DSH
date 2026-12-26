import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const fx = join(process.env.SystemRoot || 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319')

export function buildSignal(test = false) {
  if (process.platform !== 'win32') throw Error('Building the WeChat signal listener requires Windows x64.')
  mkdirSync(join(root, 'dist'), { recursive: true })
  const output = join(root, 'dist', test ? 'wechat-signal-test.exe' : 'wechat-signal.exe')
  execFileSync(join(fx, 'csc.exe'), [
    '/nologo', '/utf8output', '/codepage:65001', '/platform:x64', '/target:exe', '/optimize+', '/out:' + output,
    '/reference:' + join(fx, 'System.Windows.Forms.dll'),
    join(root, 'windows/WeChatSignal.cs'),
    ...(test ? ['/main:PetWechat.SignalFixtures', join(root, 'scripts/SignalFixtures.cs')] : []),
  ], { cwd: root, windowsHide: true, stdio: 'inherit' })
  return output
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const test = process.argv.includes('--test')
  const exe = buildSignal(test)
  if (test) execFileSync(exe, [], { windowsHide: true, stdio: 'inherit', timeout: 10000 })
}
