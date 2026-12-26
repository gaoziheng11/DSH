import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import type { Incoming, NotificationAccess, TeamView } from '../shared/team'

// Conversation text stays on the private pipes, never in the command line or a file.
export function bridge<T>(name: string, request: object, signal: AbortSignal, timeout = 15_000): Promise<T> {
  const exe = fileURLToPath(new URL('./' + name + '.exe', import.meta.url))
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile(exe, [], {
      windowsHide: true, signal, timeout, maxBuffer: 512 * 1024, encoding: 'utf8',
    }, (error, output) => {
      if (error) return reject(error)
      try { resolve(JSON.parse(output)) } catch (cause) { reject(cause) }
    })
    child.stdin?.on('error', () => {}).end(JSON.stringify(request))
  })
}

interface Notification {
  id: string
  at: number
  from: string
  text: string
}
type Result = { access: NotificationAccess; rows?: Notification[]; error?: string }
type Signal = 'ready' | 'flash' | 'unavailable'
export interface TrayServices {
  notifications(action: 'status' | 'scan' | 'authorize', signal: AbortSignal, since?: number): Promise<Result>
  listen(onSignal: (event: Signal) => void): () => void
}

const windowsTray: TrayServices = {
  notifications: (action, signal, since) => bridge<Result>('notification-bridge', { action, since }, signal, action === 'authorize' ? 65_000 : 8000),
  listen(onSignal) {
    const child = spawn(fileURLToPath(new URL('./wechat-signal.exe', import.meta.url)), [], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    })
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      child.stdin.end()
      if (child.exitCode === null) setTimeout(() => { if (child.exitCode === null) child.kill() }, 1500).unref()
    }
    const fail = () => {
      if (!stopped) { stop(); onSignal('unavailable') }
    }
    const timer = setTimeout(fail, 8000).unref()
    child.stdin.on('error', fail)
    child.once('error', fail)
    child.once('exit', fail)
    createInterface({ input: child.stdout }).on('line', line => {
      if (stopped) return
      if (line === 'ready') { clearTimeout(timer); onSignal('ready') }
      if (line === 'flash') onSignal('flash')
      if (line === 'unavailable') fail()
    })
    return stop
  },
}

export const previewTTL = 5 * 60_000
export class TrayMonitor {
  private since = Date.now()
  private seen = new Map<string, { id: string; expires: number }>()
  private stop?: () => void
  private idle?: NodeJS.Timeout
  private retry = 0
  private lastFlash = 0
  private lastPreview = 0
  private lastStatus = 0
  private authorizing = false
  private paused = false
  private pending?: { id: string; until: number }
  state?: TeamView['signal']
  access?: NotificationAccess

  constructor(readonly enabled: boolean, private abort: AbortSignal, private services: TrayServices = windowsTray) {}

  get hint() {
    return this.pending && this.pending.until > Date.now() ? this.pending.id : undefined
  }
  private flash() {
    const now = Date.now()
    if (now - this.lastFlash > 15_000 && now - this.lastPreview > 10_000 && !this.hint)
      this.pending = { id: randomUUID(), until: now + previewTTL }
    this.lastFlash = now
  }
  clearHint() { this.pending = undefined }
  markPreview() { this.lastPreview = Date.now(); this.clearHint() }

  // The host heartbeat keeps this lease while the panel is closed only when background is enabled.
  touch() {
    if (this.abort.aborted) return
    if (this.paused) { this.since = Date.now(); this.paused = false }
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.close(), 18_000).unref()
    if (!this.stop && Date.now() >= this.retry) {
      this.state = 'starting'
      try {
        this.stop = this.services.listen(event => {
          if (this.abort.aborted) return
          if (event === 'flash') return this.flash()
          this.state = event
          if (event === 'unavailable') { this.stop = undefined; this.retry = Date.now() + 60_000 }
        })
      } catch { this.state = 'unavailable'; this.retry = Date.now() + 60_000 }
    }
  }

  close() {
    this.paused = true
    clearTimeout(this.idle)
    this.stop?.()
    this.stop = this.state = undefined
    this.seen.clear()
    this.clearHint()
    this.since = Date.now()
  }

  async authorize() {
    if (!this.enabled || this.authorizing) throw new Error('请先启用通知预览，或等待当前授权结束。')
    this.authorizing = true
    try {
      const result = await this.services.notifications('authorize', this.abort)
      this.abort.throwIfAborted()
      this.access = result.access
      if (this.access !== 'allowed') throw new Error(result.error || '没有获得 Windows 通知权限，可继续使用闪烁提醒。')
    } finally { this.authorizing = false }
  }

  windowRead() {
    // Never replay notifications that were created while the regular list was readable.
    this.since = Date.now()
    this.seen.clear()
    if (!this.enabled || this.authorizing || this.since - this.lastStatus < 60_000) return
    this.lastStatus = this.since
    void this.services.notifications('status', this.abort).then(result => {
      if (!this.abort.aborted && !this.authorizing) this.access = result.access
    }).catch(() => { this.access = 'unavailable' })
  }

  async scan() {
    const messages: Incoming[] = []
    let fresh: string | undefined
    if (!this.enabled || this.authorizing) return { messages, fresh }
    let result: Result
    try { result = await this.services.notifications('scan', this.abort, Math.max(this.since, Date.now() - previewTTL)) }
    catch { result = { access: 'unavailable' } }
    if (this.abort.aborted) return { messages, fresh }
    this.access = result.access
    if (result.access !== 'allowed' || !Array.isArray(result.rows)) return { messages, fresh }
    const now = Date.now()
    for (const [key, value] of this.seen) if (value.expires <= now) this.seen.delete(key)
    const names = new Set<string>()
    for (const row of result.rows.slice(0, 20).sort((a, b) => b.at - a.at)) {
      if (!row.id || !Number.isSafeInteger(row.at) || row.at <= this.since || row.at > now + 2000 || now - row.at >= previewTTL) continue
      const key = JSON.stringify([row.id, row.at, row.from, row.text])
      const old = this.seen.get(key)
      const entry = old ?? { id: randomUUID(), expires: row.at + previewTTL }
      if (!old) {
        this.seen.set(key, entry)
        if (this.seen.size > 256) this.seen.delete(this.seen.keys().next().value!)
      }
      if (!row.from?.trim() || !row.text?.trim() || row.from.length > 100 || row.text.length > 2000
        || /^(微信|WeChat|Weixin)$/i.test(row.from)) {
        if (!old) this.flash()
        continue
      }
      if (names.has(row.from)) continue
      names.add(row.from)
      if (!old) fresh ??= entry.id
      messages.push({ ...entry, from: row.from, text: row.text, channel: 'notification' })
    }
    if (fresh) this.markPreview()
    return { messages, fresh }
  }
}
