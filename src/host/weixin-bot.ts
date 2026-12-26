import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { pending } from '../shared/team'
import type { BotView, BotPhase } from '../shared/weixin-bot'
import type { AgentWorkspace, LlmComplete } from './agent-workspace'
import { BotDialog, report, type BotConfig } from './bot-dialog'
import type { CredentialStore } from './deepseek-speech'
import { acceptLocal, query, readJson, sendJson, type RouteHandler } from './http'
import { apiOrigin, createIlink, initialOrigin, SessionExpired, type Account, type BotApi, type BotMessage } from './ilink'
import type { TeamJobs } from './team-jobs'

const key = 'DSH_VOICE_PET_ILINK_BOT'
const invalid = '微信绑定已失效，请断开后重新扫码。'
interface Binding extends BotConfig, Account {
  since: number
  cursor: string
  seen: string[]
  enabledAt?: number
}
interface Login {
  owner: string
  cancel: AbortController
  qr?: string
  code?: string
  account?: Account
}
const valid = (v: unknown, max = 512): v is string => typeof v === 'string' && !!v.trim() && v.length <= max
const masked = (user: string) => '••••' + user.split('@')[0].slice(-4)
const pause = (ms: number, signal: AbortSignal) => delay(ms, undefined, { signal, ref: false })

function extract(m: BotMessage, b: Binding) {
  if (!m || m.message_type !== 1 || m.message_state === 1 || m.group_id || m.delete_time_ms ||
    m.from_user_id !== b.user || (m.to_user_id && m.to_user_id !== b.bot) ||
    !valid(m.context_token, 16384) || !Array.isArray(m.item_list) ||
    !Number.isSafeInteger(m.create_time_ms) || m.create_time_ms! < b.since || m.create_time_ms! > Date.now() + 60000) return
  const id = m.message_id || m.client_id
  if (!valid(id, 128) || b.seen.includes(id)) return
  const text = m.item_list.map(item => item?.type === 1 ? item.text_item?.text : item?.type === 3 ? item.voice_item?.text : '')
    .filter(t => typeof t === 'string' && t.trim()).join('\n').trim()
  return { id, text, context: m.context_token, time: m.create_time_ms! }
}

export class WeixinBot {
  private binding?: Binding
  private login?: Login
  private runner?: AbortController
  private current: BotPhase = 'off'
  private error?: string
  private lastInbound?: number
  private lastOutbound?: number
  private writable = false
  private stopped = false
  private editing = false
  private writing = Promise.resolve()
  private ready: Promise<void>

  constructor(private workspace: AgentWorkspace, private jobs: TeamJobs, private complete: LlmComplete,
    private credentials: () => CredentialStore | undefined, private api: BotApi = createIlink()) {
    this.ready = this.restore().catch(() => { this.current = 'expired'; this.error = invalid })
  }

  private async restore() {
    await this.workspace.ready
    let store = this.credentials()
    // DSH can register credentials shortly after the web server.
    for (let i = 0; !store && !this.stopped && i < 4; i++) {
      await delay(500, undefined, { ref: false })
      store = this.credentials()
    }
    if (!store || this.stopped) return
    const status = await store.describe(key)
    this.writable = status.writable
    if (!status.configured) return
    const encoded = (await store.resolve(key))?.value
    if (!encoded || !this.writable) throw Error()
    const b: Binding = JSON.parse(Buffer.from(encoded, 'base64url').toString())
    if (![b.id, b.owner, b.user, b.bot, b.model, b.provider].every(s => valid(s)) || !valid(b.token, 16384)
      || !Number.isSafeInteger(b.since) || !Array.isArray(b.seen) || typeof b.cursor !== 'string') throw Error()
    b.origin = apiOrigin(b.origin)
    b.tasks = b.tasks === true && Number.isSafeInteger(b.enabledAt)
    this.binding = b
    this.sync()
  }

  // Order credential writes, including disconnect, so a late poll cannot restore a removed binding.
  private save(b?: Binding) {
    const value = b && Buffer.from(JSON.stringify(b)).toString('base64url')
    const write = this.writing.then(async () => {
      const store = this.credentials()
      if (!store) throw Error()
      if (value) await store.set(key, value)
      else await store.unset(key)
    })
    this.writing = write.catch(() => {})
    return write
  }

  private endLogin() {
    this.login?.cancel.abort()
    this.login = undefined
    this.current = 'off'
    this.error = undefined
  }

  sync() {
    if (this.stopped) return
    if (this.login && this.login.owner !== this.workspace.activeId) this.endLogin()
    const b = this.binding
    if (!b || this.current === 'expired') return
    if (b.owner !== this.workspace.activeId) {
      this.runner?.abort()
      this.runner = undefined
      this.current = 'paused'
    } else if (!this.runner && !this.editing) {
      this.runner = new AbortController()
      this.current = 'connected'
      void this.listen(b, this.runner.signal).catch(() => {})
    }
  }

  private view(): BotView {
    const phase = this.current, writable = this.writable
    if (phase === 'paused') return { phase, writable }
    const account = this.login?.account ?? this.binding
    return { phase, writable, qr: this.login?.qr, account: account && masked(account.user), error: this.error,
      model: this.binding?.model, tasks: this.binding?.tasks, lastInbound: this.lastInbound, lastOutbound: this.lastOutbound }
  }

  private async loginLoop(login: Login) {
    const { signal } = login.cancel
    try {
      const result = await this.api.qr(signal)
      signal.throwIfAborted()
      if (!valid(result.qrcode, 1024) || !valid(result.qrcode_img_content, 1024) ||
        !/^https:\/\/liteapp\.weixin\.qq\.com\/[!-~]+$/.test(result.qrcode_img_content)) throw Error()
      login.qr = result.qrcode_img_content
      let origin = initialOrigin
      let retries = 0
      while (!signal.aborted) {
        if (this.current === 'code' && !login.code) { await pause(250, signal); continue }
        const code = login.code || ''
        let status
        try {
          status = await this.api.status(origin, result.qrcode, code, signal)
          signal.throwIfAborted()
          retries = 0
          this.error = undefined
        } catch {
          if (++retries >= 5) throw Error()
          await pause(1500, signal)
          continue
        }
        login.code = undefined
        if (status.status === 'confirmed') {
          const { bot_token: token, ilink_bot_id: bot, ilink_user_id: user } = status
          if (!valid(token, 16384) || !valid(bot) || !valid(user)) throw Error()
          login.account = { token, bot, user, origin: apiOrigin(status.baseurl || origin) }
          login.qr = undefined
          this.current = 'confirm'
          return
        }
        if (status.status === 'need_verifycode') {
          this.current = 'code'
          login.qr = undefined
          if (code) this.error = '配对码不匹配，请核对手机上的数字。'
        } else if (status.status === 'scaned' || status.status === 'scaned_but_redirect') {
          if (status.redirect_host) origin = apiOrigin('https://' + status.redirect_host)
          this.current = 'scanned'
          login.qr = undefined
        } else if (status.status !== 'wait') {
          this.endLogin()
          this.error = status.status === 'binded_redirect' ? '微信提示已绑定，请先在手机上检查原连接。' :
            status.status === 'verify_code_blocked' ? '配对码尝试过多，请稍后重新扫码。' : '二维码已失效，请重新获取。'
          return
        }
        await pause(700, signal)
      }
    } catch {
      if (!signal.aborted) { this.endLogin(); this.error = '获取微信登录状态失败，请检查网络并重试。' }
    }
  }

  private async change(body: Record<string, unknown>) {
    const { action, provider, model } = body
    if (action === 'disconnect') {
      this.endLogin()
      this.runner?.abort()
      this.runner = undefined
      this.binding = undefined
      this.lastInbound = this.lastOutbound = undefined
      this.current = 'expired'
      await this.save()
      this.current = 'off'
      return
    }
    if (!this.writable || this.current === 'expired' || this.current === 'paused') return false
    if (action === 'tasks' && this.binding && typeof body.enabled === 'boolean') {
      this.runner?.abort()
      this.runner = undefined
      const next = { ...this.binding, tasks: body.enabled, enabledAt: body.enabled ? Date.now() : undefined }
      try { await this.save(next) } catch {
        this.current = 'expired'
        this.error = '无法保存派工设置。收发已暂停，请重试清除本机绑定，避免重启后恢复旧权限。'
        throw Error()
      }
      this.binding = next
      this.error = undefined
      return
    }
    if (this.binding) return false
    if (action === 'cancel') return this.endLogin()
    if (action === 'start') {
      this.endLogin()
      this.current = 'qr'
      const login = this.login = { owner: this.workspace.activeId, cancel: new AbortController() }
      const expiry = setTimeout(() => {
        if (login === this.login) { this.endLogin(); this.error = '本次配对已超时，请重新获取二维码。' }
      }, 300_000)
      expiry.unref()
      login.cancel.signal.addEventListener('abort', () => clearTimeout(expiry), { once: true })
      void this.loginLoop(login)
      return
    }
    const login = this.login
    if (!login || login.owner !== this.workspace.activeId) return false
    if (action === 'code' && this.current === 'code' && typeof body.code === 'string' && /^\d{1,12}$/.test(body.code)) {
      login.code = body.code
      this.error = undefined
      this.current = 'scanned'
      return
    }
    if (action !== 'connect' || !login.account || this.current !== 'confirm' || !valid(provider) || !valid(model)) return false
    const next: Binding = { ...login.account, id: randomUUID(), owner: login.owner, since: Date.now(),
      tasks: false, provider, model, cursor: '', seen: [] }
    await this.save(next)
    this.endLogin()
    this.binding = next
  }

  readonly route: RouteHandler = async (req, res) => {
    const write = req.method === 'POST'
    if (!acceptLocal(req, res, write ? 'POST' : 'GET')) return
    if (req.headers['x-voice-pet-request'] !== 'weixin-bot' || (write && req.headers['content-type'] !== 'application/json'))
      return sendJson(res, 415, { error: '请从 DSH 的微信机器人设置操作。' })
    await this.ready
    if (this.stopped || query(req).get('agentId') !== this.workspace.activeId) return sendJson(res, 409, { error: '主代理已切换，请刷新。' })
    if (write) {
      const data = await readJson(req, 8192)
      if (!data || typeof data !== 'object' || this.editing || this.stopped || query(req).get('agentId') !== this.workspace.activeId)
        return sendJson(res, 409, { error: '设置已变化，请刷新。' })
      this.editing = true
      try {
        if (await this.change(data as Record<string, unknown>) === false)
          return sendJson(res, 400, { error: '当前状态不支持此操作，请核对主代理、模型或配对码。' })
      } catch {
        return sendJson(res, 503, { error: 'DSH 凭据更新失败，请重试并核对连接状态。' })
      } finally { this.editing = false; this.sync() }
    }
    if (query(req).get('agentId') !== this.workspace.activeId) return sendJson(res, 409, { error: '主代理已切换，请刷新。' })
    sendJson(res, 200, this.view())
  }

  private active(b: Binding, signal: AbortSignal) {
    return !signal.aborted && !this.stopped && this.binding === b && this.workspace.activeId === b.owner
  }

  private expire() {
    this.runner?.abort()
    this.current = 'expired'
    this.error = invalid
  }

  private async respond(b: Binding, context: string, text: string, signal: AbortSignal) {
    if (!this.active(b, signal)) return
    const short = text.length > 1500 ? text.slice(0, 1500) + '\n…（已截取，任务全文请在电脑查看）' : text
    try {
      await this.api.send(b, context, short, signal)
      if (this.active(b, signal)) { this.lastOutbound = Date.now(); this.error = undefined }
    } catch (e) {
      if (!this.active(b, signal)) return
      if (e instanceof SessionExpired) this.expire()
      else this.error = '上次回复未能确认送达，未重发。可在微信询问“团队进度”。'
    }
  }

  private async watch(b: Binding, id: string, context: string, signal: AbortSignal) {
    let notified = false
    while (this.active(b, signal) && b.tasks) {
      const job = this.jobs.all.find(j => j.id === id && j.botBinding === b.id)
      if (!job) return
      if (!pending(job.status)) {
        if (job.status !== 'cancelled') await this.respond(b, context, report(job, true), signal)
        return
      }
      if (job.status === 'waiting' && !notified) await this.respond(b, context, report(job), signal)
      notified = job.status === 'waiting'
      await pause(1500, signal)
    }
  }

  private async listen(b: Binding, signal: AbortSignal) {
    const dialog = new BotDialog(this.workspace, this.jobs, this.complete)
    let failures = 0, timeout = 35000
    while (this.active(b, signal)) {
      try {
        const updates = await this.api.poll(b, b.cursor, timeout, signal)
        if (!this.active(b, signal)) return
        if (updates.longpolling_timeout_ms) timeout = Math.min(60000, Math.max(10000, updates.longpolling_timeout_ms))
        this.current = 'connected'
        for (const message of updates.msgs ?? []) {
          if (!this.active(b, signal)) return
          const incoming = extract(message, b)
          if (!incoming) continue
          // Write an idempotency receipt before any LLM or workspace action.
          const seen = [...b.seen.slice(-95), incoming.id]
          await this.save({ ...b, seen })
          b.seen = seen
          if (!this.active(b, signal)) return
          this.lastInbound = Date.now()
          let answer: { text: string; job?: string }
          try {
            const { text, time } = incoming
            const tasks = b.tasks && time >= (b.enabledAt ?? Infinity) && Date.now() - time < 600_000
            answer = !text ? { text: '请发文字，或用微信把语音转成文字后再发。' }
              : text.length > 4000 ? { text: '消息较长，请分成 4000 字以内的内容。' }
              : await dialog.answer(text, { id: b.id, owner: b.owner, provider: b.provider, model: b.model, tasks },
                AbortSignal.any([signal, AbortSignal.timeout(90000)]))
          } catch { answer = { text: '这次没有完成，请检查电脑上的 DSH 模型和任务状态。' } }
          await this.respond(b, incoming.context, answer.text, signal)
          if (answer.job) void this.watch(b, answer.job, incoming.context, signal).catch(() => {})
        }
        if (!this.active(b, signal)) return
        if (valid(updates.get_updates_buf, 65536) && updates.get_updates_buf !== b.cursor) {
          await this.save({ ...b, cursor: updates.get_updates_buf })
          b.cursor = updates.get_updates_buf
        }
        failures = 0
        if (!updates.msgs?.length) await pause(500, signal)
      } catch (e) {
        if (!this.active(b, signal)) return
        if (e instanceof SessionExpired) { this.expire(); return }
        this.current = 'retrying'
        await pause(Math.min(60000, 2000 * 2 ** Math.min(failures++, 5)), signal)
      }
    }
  }

  dispose() {
    this.stopped = true
    this.endLogin()
    this.runner?.abort()
  }
}
