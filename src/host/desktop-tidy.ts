import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath } from 'node:fs/promises'
import { join, parse, relative, resolve } from 'node:path'
import type { TidyMode, TidyPreview, TidyResult } from '../shared/desktop-tidy'
import { atomic, type AgentWorkspace } from './agent-workspace'
import { acceptLocal, readJson, sendJson, type RouteHandler } from './http'

type Entry = { name: string; directory: string; identity: string; size: number; modified: string; created: string }
type Plan = { owner: string; nonce: string; expires: number; mode: TidyMode; root: string; rootId: string; entries: Entry[] }
type Journal = { rootId: string; entries: Entry[] }
const limit = 256

function category(name: string) {
  let label = '其他应用'
  if (/\.url$/i.test(name)) label = '网页链接'
  else if (/code|studio|python|pycharm|git|node|matlab|cuda|conda|jupyter|terminal|终端|开发|编程/i.test(name)) label = '编程开发'
  else if (/office|wps|word|excel|powerpoint|pdf|zotero|endnote|origin|note|文档|笔记|论文|文献/i.test(name)) label = '办公学习'
  else if (/chrome|edge|firefox|browser|浏览器/i.test(name)) label = '浏览器'
  else if (/music|player|video|steam|game|哔哩|音乐|视频|游戏|影音/i.test(name)) label = '影音娱乐'
  return '快捷方式 · ' + label
}
function shortcut(name: unknown): name is string {
  return typeof name === 'string' && /^[^<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,240}\.(?:lnk|url)$/i.test(name)
    && !/^[. ]|^(?:con|aux|prn|nul|com\d|lpt\d)\s*\./i.test(name)
}

// Only fixed scripts run. All user path data is passed via stdin as inert JSON.
function windows(script: string, payload?: object): Promise<string> {
  if (process.platform !== 'win32') throw Error()
  return new Promise((ok, fail) => {
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
    const child = execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " + script],
    { windowsHide: true, timeout: 20000, encoding: 'utf8' }, (error, output) => error ? fail(error) : ok(output.trim()))
    child.stdin?.on('error', fail)
    child.stdin?.end(payload ? Buffer.from(JSON.stringify(payload)).toString('base64') : '')
  })
}

async function desktop() {
  // DesktopDirectory honors a redirected per-user desktop, including OneDrive.
  const path = await windows(
    "$mine=[Environment]::GetFolderPath('DesktopDirectory'); $shared=[Environment]::GetFolderPath('CommonDesktopDirectory'); " +
    "if (!$mine -or !$shared -or $mine -eq $shared -or $mine.StartsWith($shared + '\\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid desktop' }; [Console]::Write($mine)")
  if (!/^[a-z]:\\/i.test(path) || parse(path).root === path) throw Error()
  return path
}
async function stat(path: string) {
  try { return await lstat(path, { bigint: true }) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
}
async function directoryId(path: string) {
  const info = await stat(path)
  if (!info) return ''
  if (!info.isDirectory() || info.isSymbolicLink() || !info.ino || relative(path, await realpath(path))) throw Error()
  return [info.dev, info.ino, info.birthtimeNs].join('/')
}
const fileTime = (ns: bigint) => String(ns / 100n + 116444736000000000n)
async function inspect(root: string, name: string, mode: TidyMode): Promise<Entry | undefined> {
  const folder = join(root, category(name))
  const directory = await directoryId(folder)
  const group = mode === 'group'
  const source = join(group ? root : folder, name)
  const target = join(group ? folder : root, name)
  if (source.length >= 260 || target.length >= 260 || await stat(target)) return
  const info = await stat(source)
  if (!info?.isFile() || info.isSymbolicLink() || !info.ino || info.nlink !== 1n || info.size > 1024n * 1024n) return
  return { name, directory, identity: [info.dev, info.ino].join('/'), size: Number(info.size),
    modified: fileTime(info.mtimeNs), created: fileTime(info.birthtimeNs) }
}
function same(a: Entry, b?: Entry) {
  return b && a.identity === b.identity && a.size === b.size && a.created === b.created && a.modified === b.modified
    && a.directory === b.directory
}
async function journal(path: string, rootId: string): Promise<Entry[]> {
  const info = await stat(path)
  if (!info) return []
  if (!info.isFile() || info.size > 2_000_000n) throw Error()
  const data = JSON.parse(await readFile(path, 'utf8')) as Journal
  if (!Array.isArray(data.entries) || data.entries.length > 2048 || !data.entries.every(e => shortcut(e.name))) throw Error()
  return data.rootId === rootId ? data.entries : []
}

// .NET File.Move on Windows refuses existing destinations, including a name
// created between the final existence check and the move. Never invoke a shortcut.
const moveScript = [
  '$data = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))',
  'foreach ($item in $data.files) { try {',
  '  $source = [IO.FileInfo]::new($item.from)',
  '  $target = [IO.FileInfo]::new($item.to)',
  '  $unsafe = [IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::System -bor [IO.FileAttributes]::Hidden',
  '  if (!$source.Exists -or ($source.Attributes -band $unsafe) -or $source.Length -ne $item.size) { continue }',
  '  if (($source.Directory.Attributes -bor $target.Directory.Attributes) -band [IO.FileAttributes]::ReparsePoint) { continue }',
  '  if ($source.LastWriteTimeUtc.ToFileTimeUtc().ToString() -ne $item.modified -or $source.CreationTimeUtc.ToFileTimeUtc().ToString() -ne $item.created) { continue }',
  '  [IO.File]::Move($source.FullName, $target.FullName)',
  '  [Console]::WriteLine($item.index)',
  '} catch { continue } }',
].join('\n')

export function createTidyRoute(workspace: AgentWorkspace, locate = desktop): RouteHandler {
  let plan: Plan | undefined
  let busy = false
  return async (req, res) => {
    if (!acceptLocal(req, res, 'POST')) return
    if (req.headers['x-voice-pet-request'] !== 'desktop-tidy' || req.headers['content-type'] !== 'application/json')
      return sendJson(res, 415, { error: '请从桌面整理面板操作。' })
    const body = await readJson(req, 8192).catch(() => null) as Record<string, unknown> | null
    if (!body || (body.action !== 'preview' && body.action !== 'confirm'))
      return sendJson(res, 400, { error: '请先预览桌面整理方案。' })
    if (busy) return sendJson(res, 409, { error: '请等待本次桌面操作完成。' })
    busy = true
    try {
      await workspace.ready
      const owner = workspace.activeId
      if (body.agentId !== owner || !/^[a-z0-9-]{1,80}$/i.test(owner))
        return sendJson(res, 412, { error: '当前主代理已变更，请重新预览。' })
      const file = join(workspace.anchor, 'desktop-tidy-' + owner + '.json')
      const current = () => !res.destroyed && workspace.activeId === owner
      if (body.action === 'preview') {
        plan = undefined
        const mode = body.mode
        if (mode !== 'group' && mode !== 'restore') return sendJson(res, 400, { error: '整理方式无效。' })
        const root = resolve(await locate())
        const rootId = await directoryId(root)
        if (!rootId) throw Error()
        const entries: Entry[] = []
        const history = mode === 'restore' ? await journal(file, rootId) : []
        const names = mode === 'restore' ? history.map(e => e.name) : (await readdir(root)).filter(shortcut)
        for (const name of names) {
          if (entries.length >= limit || !current()) break
          const entry = await inspect(root, name, mode).catch(() => undefined)
          if (entry && (mode === 'group' || history.some(old => old.name === name && same(old, entry)))) entries.push(entry)
        }
        if (!current()) throw Error()
        entries.sort((a, b) => category(a.name).localeCompare(category(b.name), 'zh-CN') || a.name.localeCompare(b.name, 'zh-CN'))
        const nonce = randomUUID()
        if (entries.length) plan = { nonce, owner, root, rootId, mode, entries, expires: Date.now() + 180000 }
        const preview: TidyPreview = { nonce, mode, skipped: names.length - entries.length,
          items: entries.map(e => ({ name: e.name, folder: category(e.name) })) }
        return sendJson(res, 200, preview)
      }

      const selection = body.selection
      const active = plan
      if (!active || active.owner !== owner || body.nonce !== active.nonce || active.expires <= Date.now()
          || !Array.isArray(selection) || !selection.length || selection.length > limit || new Set(selection).size !== selection.length
          || selection.some(i => !Number.isInteger(i) || i < 0 || i >= active.entries.length))
        return sendJson(res, 409, { error: '预览已失效或选择有误，请重新预览。' })
      plan = undefined
      const { root, rootId, mode } = active
      if (resolve(await locate()) !== root || (await directoryId(root)) !== rootId || !current()) throw Error()
      const saved = new Map((await journal(file, rootId)).map(entry => [entry.name, entry]))
      const save = () => atomic(file, { rootId, entries: [...saved.values()] })
      const created = new Map<string, string>()
      const ready: Entry[] = []
      for (const index of selection) {
        const expected = { ...active.entries[index] }
        const folder = join(root, category(expected.name))
        if (!expected.directory) expected.directory = created.get(folder) ?? ''
        const actual = await inspect(root, expected.name, mode).catch(() => undefined)
        if (!actual || !same(expected, actual)) continue
        if (!expected.directory) {
          if (mode !== 'group' || !current() || await directoryId(root) !== rootId) throw Error()
          try { await mkdir(folder) } catch { continue }
          expected.directory = await directoryId(folder)
          if (!expected.directory) throw Error()
          created.set(folder, expected.directory)
        }
        ready.push(expected)
      }
      const group = mode === 'group'
      if (group && ready.length) {
        // Write ahead so a process exit never loses the ability to undo a completed move.
        for (const entry of ready) saved.set(entry.name, entry)
        if (saved.size > 2048) throw Error()
        await save()
      }
      if (await directoryId(root) !== rootId || !current()) throw Error()
      const files = ready.map(({ name, size, created, modified }, index) => {
        const plain = join(root, name), grouped = join(root, category(name), name)
        return { index, size, created, modified, from: group ? plain : grouped, to: group ? grouped : plain }
      })
      const output = files.length ? await windows(moveScript, { files }) : ''
      const moved = output.split(/\r?\n/).filter(n => /^\d+$/.test(n)).map(Number)
      if (!group && moved.length) {
        for (const index of moved) saved.delete(ready[index].name)
        await save()
      }
      const result: TidyResult = { mode, moved: moved.length, skipped: selection.length - moved.length }
      sendJson(res, 200, result)
    } catch {
      sendJson(res, 409, { error: '桌面位置或文件状态发生变化，或没有操作权限。请检查桌面后重新预览，已移动的项目可预览撤销。' })
    } finally { busy = false }
  }
}
