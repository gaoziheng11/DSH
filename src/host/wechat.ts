import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import type { Incoming } from '../shared/team'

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
  rows?: Row[]
  error?: string
  submitted?: boolean
  attempted?: boolean
}
export type WeChatAdapter = (request: { action: 'scan' } | { action: 'send'; target: Row; text: string },
  signal: AbortSignal) => Promise<WeChatReply>

// No shell, clipboard, temporary file or command-line argument carries the conversation.
export const windowsWeChat: WeChatAdapter = async (request, signal) => {
  if (process.platform !== 'win32') return { error: '需要 Windows 版微信。' }
  const exe = fileURLToPath(new URL('./wechat-bridge.exe', import.meta.url))
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile(exe, [], {
      windowsHide: true, signal, timeout: 15_000, maxBuffer: 512 * 1024, encoding: 'utf8',
    }, (error, output) => {
      if (error) return reject(error)
      try { resolve(JSON.parse(output)) } catch (cause) { reject(cause) }
    })
    child.stdin?.on('error', () => {}).end(JSON.stringify(request))
  })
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
    .match(/^(?:已置顶\s*)?(\d+\+?)\s*条未读\s+([\s\S]+)$/)
  if (!match) return
  const text = match[2].replace(/\s+(?:昨天\s*)?(?:上午|下午|晚上)?\s*\d{1,2}[:：]\d{2}$/, '').trim()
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
  private selected?: { id: string; until: number }
  messages: Incoming[] = []
  connection = '正在连接微信…'
  unread?: string
  constructor(private adapter: WeChatAdapter = windowsWeChat) {}

  private clear() {
    this.messages = []
    this.rows.clear()
    this.ids.clear()
    this.selected = this.unread = this.source = undefined
  }

  close() {
    this.controller.abort()
    this.clear()
    this.attempted.clear()
  }

  poll() {
    if (this.scanning) return this.scanning
    if (this.sending || this.nextScan > Date.now() || this.controller.signal.aborted) return
    this.scanning = this.scan().finally(() => {
      this.scanning = undefined
      this.nextScan = Date.now() + 4000
    })
    return this.scanning
  }

  private async scan() {
    try {
      const { rows, error, version, mode, window, missed } = await this.adapter({ action: 'scan' }, this.controller.signal)
      if (this.controller.signal.aborted) return
      if (!Array.isArray(rows) || !window || (mode !== 'ocr' && mode !== 'uia')) {
        this.clear()
        this.connection = error || '读不到微信会话，请展开聊天列表。'
        return
      }
      const source = JSON.stringify([window, mode])
      if (source !== this.source) this.clear()
      const ids = new Map<string, string>()
      const targets = new Map<string, Row>()
      const messages: Incoming[] = []
      let fresh: string | undefined
      // Use one snapshot. Reordering keeps IDs, changed or missing rows invalidate old approvals.
      for (const row of rows.slice(0, 20)) {
        if (row.channel !== mode || row.window !== window) continue
        const item = preview(row)
        if (!item || ids.has(item.key)) continue
        const old = this.ids.get(item.key)
        const id = old ?? randomUUID()
        ids.set(item.key, id)
        if (this.attempted.has(item.key)) continue
        if (!old && this.source) fresh ??= id
        targets.set(id, { ...row })
        messages.push({ id, from: row.from, text: item.text, channel: row.channel })
      }
      for (const key of this.attempted) if (!ids.has(key)) this.attempted.delete(key)
      this.rows = targets
      this.ids = ids
      this.messages = messages
      this.source = source
      this.unread = fresh ?? (this.unread && targets.has(this.unread) ? this.unread : undefined)
      this.connection = '已连接微信' + (version ? ' ' + version : '') + ' · ' +
        (mode === 'ocr' ? '本机窗口识别' : '无障碍控件') + ' · ' + messages.length + ' 个未读会话' +
        (missed ? '，另有 ' + missed + ' 个未能识别' : '')
    } catch {
      this.clear()
      this.connection = '微信连接失败，请检查窗口和系统权限。'
    }
  }

  get current() {
    // If a selection has disappeared, don't silently hand "reply to them" to someone else.
    if (this.selected && this.selected.until > Date.now())
      return this.messages.find(m => m.id === this.selected?.id)
    return this.messages.find(m => m.id === this.unread) ?? (this.messages.length === 1 ? this.messages[0] : undefined)
  }

  choose(id: string) {
    const message = this.messages.find(m => m.id === id)
    if (!message) throw new Error('消息已过期，请重新选择。')
    this.selected = { id, until: Date.now() + 180_000 }
    if (id === this.unread) this.unread = undefined
    return message
  }

  async send(id: string, text: string): Promise<WeChatReply> {
    if (this.sending) return { error: '微信正在提交另一项回复，本次未发送。' }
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
