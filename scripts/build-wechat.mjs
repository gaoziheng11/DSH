import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const fx = join(process.env.SystemRoot || 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319')
const metadata = join(process.env.SystemRoot || 'C:/Windows', 'System32/WinMetadata')

export function buildWeChat(test = false) {
  if (process.platform !== 'win32') throw Error('Building the Windows WeChat bridge requires Windows x64.')
  mkdirSync(join(root, 'dist'), { recursive: true })
  const output = resolve(root, 'dist', test ? 'wechat-test.exe' : 'wechat-bridge.exe')
  const refs = [
    ...['System.Runtime', 'System.Runtime.WindowsRuntime', 'System.Runtime.InteropServices.WindowsRuntime',
      'System.Web.Extensions', 'System.Drawing', 'System.Core', 'System', 'WPF/UIAutomationClient',
      'WPF/UIAutomationTypes', 'WPF/WindowsBase'].map(name => join(fx, name + '.dll')),
    ...['Foundation', 'Media', 'Storage', 'Graphics', 'Globalization'].map(name => join(metadata, 'Windows.' + name + '.winmd')),
  ]
  execFileSync(join(fx, 'csc.exe'), [
    '/nologo', '/utf8output', '/codepage:65001', '/platform:x64', '/target:exe', '/optimize+', '/out:' + output,
    ...refs.map(file => '/reference:' + file),
    ...['windows/Screen.cs', 'windows/Conversation.cs', 'windows/Bridge.cs',
      test ? 'scripts/WeChatFixtures.cs' : 'windows/WeChatWindow.cs'].map(file => join(root, file)),
  ], { cwd: root, windowsHide: true, stdio: 'inherit' })
  return output
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const test = process.argv.includes('--test')
  const exe = buildWeChat(test)
  if (test) execFileSync(exe, ['--fixtures'], { windowsHide: true, stdio: 'inherit', timeout: 60000 })
}
