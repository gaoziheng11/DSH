import { randomUUID } from 'node:crypto'
import type { Incoming, TeamView } from '../shared/team'
import { bridge, previewTTL, TrayMonitor, type TrayServices } from './wechat-tray'

type Channel = 'ocr' | 'uia'
interface Row {
  from: string
  channel: Channel
  window: string
  label?: string
  preview?: string
  avatar?: string
  badge?: string
}
export interface WeChatReply {
  mode?: Channel
  version?: string
  window?: string
  missed?: number
  background?: boolean
  minimized?: boolean
  rows?: Row[]
  error?: string
  submitted?: boolean
  attempted?: boolean
}
type Scan = { action: 'scan'; minimized?: boolean } | { action: 'restore'; window?: string; background?: boolean }
export type WeChatAdapter = (request: Scan | { action: 'send'; target: Row; text: string },
  signal: AbortSignal) => Promise<WeChatReply>

// No shell, clipboard, temporary file or command-line argument carries the conversation.
export const windowsWeChat: WeChatAdapter = async (request, signal) => {
  if (process.platform !== 'win32') return { error: '需要 Windows 版微信。' }
  return bridge<WeChatReply>('wechat-bridge', request, signal)
}

// The preview remains untrusted content. A number in the contact name isn't a badge.
export function preview(row: Row) {
  if (!row.from?.trim() || row.from.length > 100 || !row.window) return
  if (row.channel === 'ocr') {
    if (!row.preview?.trim() || !row.avatar || !row.badge) return
    return { text: row.preview.trim().slice(0, 2000),
      key: JSON.stringify([row.window, row.channel, row.from, row.avatar, row.badge, row.preview]) }
  }
  const label = row.label?.trim()
  if (row.channel !== 'uia' || !label?.startsWith(row.from)) return
  const match = label.slice(row.from.length).trim()
    .match(/^(?:已置顶\s*)?(?:[1-9]\d*\+?\s*条未读\s+|\[[1-9]\d*\+?条\][ \t]*\r?\n\s*)([\s\S]+)$/)
  if (!match) return
  const text = match[1].replace(/\s+(?:昨天\s*)?(?:上午|下午|晚上)?\s*\d{1,2}[:：]\d{2}$/, '').trim()
  if (text) return { text: text.slice(0, 2000), key: JSON.stringify([row.window, row.channel, row.from, label]) }
}

export class WeChatInbox {
  private controller = new AbortController()
  private scanning?: Promise<void>
  private nextScan = 0
  private source?: string
  private rows = new Map<string, Row>()
  private ids = new Map<string, string>()
  private attempted = new Set<string>()
  private sending = false
  private restoring = false
  private window?: string
  get lastWindow() { return this.window }
  private initialized = false
  private counts = new Map<string, number>()
  readonly tray?: TrayMonitor
  mode: TeamView['source'] = 'waiting'
  private selected?: { id: string; until: number }
  messages: Incoming[] = []
  connection = '正在连接微信…'
  unread?: string
  constructor(private adapter: WeChatAdapter = windowsWeChat, options?: { tray?: boolean; notifications?: boolean; lastWindow?: string }, services?: TrayServices) {
    this.window = options?.lastWindow
    if (options?.tray) this.tray = new TrayMonitor(!!options.notifications, this.controller.signal, services)
  }

  private clear() {
    this.messages = []
    this.rows.clear()
    this.ids.clear()
    this.unread = this.source = undefined
    this.mode = 'waiting'
    this.counts.clear()
  }

  close() {
    this.controller.abort()
    this.tray?.close()
    this.selected = undefined
    this.clear()
    this.attempted.clear()
  }

  poll() {
    this.tray?.touch()
    if (this.scanning) return this.scanning
    if (this.sending || this.restoring || this.nextScan > Date.now() || this.controller.signal.aborted) return
    this.scanning = this.scan().finally(() => {
      this.scanning = undefined
      this.nextScan = Date.now() + 4000
    })
    return this.scanning
  }

  private async scan() {
    const request: Scan = this.tray ? { action: 'scan', minimized: true } : { action: 'scan' }
    const signal = this.controller.signal
    let result: WeChatReply
    try { result = await this.adapter(request, signal) }
    catch { result = { error: '微信连接失败，请检查窗口和系统权限。' } }
    if (signal.aborted) return
    if (!this.applyWindow(result)) {
      const previous = this.unread
      const fallback = await this.tray?.scan()
      if (signal.aborted) return
      this.clear()
      this.connection = result.error || '读不到微信会话，请展开聊天列表。'
      if (fallback) {
        this.messages = fallback.messages
        this.unread = fallback.fresh ?? (this.messages.some(m => m.id === previous) ? previous : undefined)
        if (this.messages.length) {
          this.mode = 'notifications'
          this.connection = 'Windows 通知 · ' + this.messages.length + ' 个近期预览，尚未核对未读状态'
        } else if (result.minimized) {
          this.mode = 'minimized'
          this.connection = '已连接微信 · 最小化只读 · 暂无未读预览'
        } else if (this.tray?.state === 'ready' || this.tray?.access === 'allowed') {
          this.connection = '微信列表不可读，正在等待提醒。' + (/登录/.test(this.connection) ? this.connection : '')
        }
      }
    }
    this.initialized = true
  }

  private applyWindow({ rows, version, mode, window, missed, minimized }: WeChatReply) {
    if (!Array.isArray(rows) || !window || (mode !== 'ocr' && mode !== 'uia')
      || (minimized && (!this.tray || mode !== 'uia'))) return false
    const source = JSON.stringify([window, mode, !!minimized])
    const same = this.source === source
    const previous = this.messages
    const ids = new Map<string, string>()
    const targets = new Map<string, Row>()
    const messages: Incoming[] = []
    const counts = new Map<string, number>()
    let fresh: string | undefined
    for (const row of rows.slice(0, 20)) {
      if (row.channel !== mode || row.window !== window) continue
      counts.set(row.from, (counts.get(row.from) ?? 0) + 1)
      const item = preview(row)
      if (!item || ids.has(item.key)) continue
      const old = same ? this.ids.get(item.key) : undefined
      const id = old ?? randomUUID()
      ids.set(item.key, id)
      if (this.attempted.has(item.key)) continue
      const known = previous.some(m => m.from === row.from && m.text === item.text)
      if (!old && (same || (this.initialized && this.window === window && minimized && !known))) fresh ??= id
      if (!minimized) targets.set(id, { ...row })
      messages.push(minimized
        ? { id, from: row.from, text: item.text, channel: 'notification', expires: Date.now() + previewTTL, window }
        : { id, from: row.from, text: item.text, channel: row.channel })
    }
    this.window = window
    if (minimized && !messages.length && this.tray?.enabled) return false
    for (const key of this.attempted) if (!ids.has(key) && !minimized) this.attempted.delete(key)
    this.counts = counts
    this.rows = targets
    this.ids = ids
    this.messages = messages
    this.source = source
    this.mode = minimized ? 'minimized' : 'window'
    this.unread = fresh ?? (messages.some(m => m.id === this.unread) ? this.unread : undefined)
    this.tray?.windowRead()
    if (fresh) this.tray?.markPreview()
    this.connection = '已连接微信' + (version ? ' ' + version : '') + ' · ' +
      (minimized ? '最小化只读' : mode === 'ocr' ? '本机窗口识别' : '无障碍控件') + ' · ' + messages.length + ' 个未读会话' +
      (missed ? '，另有 ' + missed + ' 个未能识别' : '')
    return true
  }

  // Only an explicit user action may change the window state. Never restore inside poll().
  async restore(background: boolean) {
    if (this.restoring || this.sending) throw new Error('微信正在操作，请稍等。')
    this.restoring = true
    try {
      await this.scanning
      const signal = this.controller.signal
      signal.throwIfAborted()
      const result = await this.adapter({ action: 'restore', window: this.window, background }, signal)
        .catch(() => ({ error: '微信窗口未能展开，请检查微信。' } as WeChatReply))
      signal.throwIfAborted()
      if (result.error || result.minimized || (background && !result.background)
          || (this.window && this.window !== result.window) || !this.applyWindow(result))
        throw new Error(result.error || '无法核对微信窗口，请手动展开后重试。')
      this.tray?.clearHint()
      this.initialized = true
      return (background ? '已将微信放到其他窗口后面。' : '') + this.connection
    } finally {
      this.restoring = false
      this.nextScan = Date.now() + 4000
    }
  }

  async verify(original: Incoming) {
    if (original.channel !== 'notification' || !original.expires || original.expires <= Date.now())
      throw new Error('预览已过期，请重新选择会话。')
    await this.restore(true)
    const match = this.messages.find(m => m.from === original.from && m.text === original.text)
    if (original.expires <= Date.now() || !match || !this.rows.has(match.id) || this.counts.get(match.from) !== 1
      || (original.window && original.window !== this.window) || /(?:…|\.{3})\s*$/.test(original.text)
      || /(?:…|\.{3})\s*$/.test(original.from) || original.text.length >= 2000)
      throw new Error('未找到唯一且完整匹配的未读预览，未发送。请取消草稿，重新选择会话。')
    return match
  }

  get current() {
    // If a selection has disappeared, don't silently hand "reply to them" to someone else.
    if (this.tray?.hint) return
    if (this.selected && this.selected.until > Date.now())
      return this.messages.find(m => m.id === this.selected?.id)
    return this.messages.find(m => m.id === this.unread) ?? (this.messages.length === 1 ? this.messages[0] : undefined)
  }

  choose(id: string) {
    const message = this.messages.find(m => m.id === id)
    if (!message || (message.expires && message.expires <= Date.now())) throw new Error('消息已过期，请重新选择。')
    this.tray?.clearHint()
    this.selected = { id, until: Date.now() + 180_000 }
    if (id === this.unread) this.unread = undefined
    return message
  }

  async send(id: string, text: string): Promise<WeChatReply> {
    if (this.sending || this.restoring) return { error: '微信正在操作，本次未发送。' }
    this.sending = true
    try {
      await this.scanning
      const row = this.rows.get(id)
      if (!row || this.controller.signal.aborted) return { error: '原会话或未读预览已变化，未发送。请重新选择。' }
      const key = preview(row)!.key
      this.rows.delete(id)
      this.messages = this.messages.filter(m => m.id !== id)
      if (this.selected?.id === id) this.selected = undefined
      if (this.unread === id) this.unread = undefined
      this.attempted.add(key)
      const result = await this.adapter({ action: 'send', target: row, text }, this.controller.signal)
      if (result.submitted === true) return { submitted: true }
      if (result.attempted === false) {
        this.attempted.delete(key)
        return { error: result.error || '未通过微信界面核对，未发送。' }
      }
      return { attempted: true, error: result.error || '微信提交结果未知，请核对，勿重复发送。' }
    } catch {
      return { attempted: true, error: '微信连接中断，发送状态未知。请直接核对，勿重复发送。' }
    } finally {
      this.sending = false
      this.nextScan = 0
    }
  }
}
