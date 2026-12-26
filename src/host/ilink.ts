import { randomBytes, randomUUID } from 'node:crypto'

// Wire format checked against @tencent-weixin/openclaw-weixin 2.4.10.
// DSH is the host. No OpenClaw runtime, relay server or desktop client is involved.
export const initialOrigin = 'https://ilinkai.weixin.qq.com'
export function apiOrigin(raw: string) {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || !/^ilinkai[\w-]*(?:\.[a-z0-9-]+)*\.weixin\.qq\.com$/.test(url.hostname)) throw new Error('不支持的微信服务地址。')
  return url.origin
}

export interface Account {
  origin: string
  token: string
  bot: string
  user: string
}
export interface BotMessage {
  message_id?: string
  client_id?: string
  from_user_id?: string
  to_user_id?: string
  group_id?: string
  message_type?: number
  message_state?: number
  create_time_ms?: number
  delete_time_ms?: number
  context_token?: string
  item_list?: { type?: number; text_item?: { text?: string }; voice_item?: { text?: string } }[]
}
interface Login {
  status: string
  redirect_host?: string
  bot_token?: string
  ilink_bot_id?: string
  ilink_user_id?: string
  baseurl?: string
}
interface Updates {
  get_updates_buf?: string
  msgs?: BotMessage[]
  longpolling_timeout_ms?: number
}
export interface BotApi {
  qr(signal: AbortSignal): Promise<{ qrcode: string; qrcode_img_content: string }>
  status(origin: string, qr: string, code: string, signal: AbortSignal): Promise<Login>
  poll(account: Account, cursor: string, timeout: number, signal: AbortSignal): Promise<Updates>
  send(account: Account, context: string, text: string, signal: AbortSignal): Promise<void>
}

export class SessionExpired extends Error {}
const info = { channel_version: '2.4.10', bot_agent: 'DSH-Voice-Pet/0.18.0' }

export function createIlink(http: typeof fetch = fetch): BotApi {
  async function request<T>(origin: string, path: string, signal: AbortSignal, timeout: number,
    body?: object, token?: string): Promise<T> {
    const headers: Record<string, string> = { 'iLink-App-Id': 'bot', 'iLink-App-ClientVersion': String(0x02040a) }
    if (body) {
      headers['Content-Type'] = 'application/json'
      headers.AuthorizationType = 'ilink_bot_token'
      headers['X-WECHAT-UIN'] = Buffer.from(String(randomBytes(4).readUInt32BE())).toString('base64')
      if (token) headers.Authorization = 'Bearer ' + token
    }
    const response = await http(apiOrigin(origin) + '/ilink/bot/' + path, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    })
    if (token && response.status === 401) throw new SessionExpired()
    if (!response.ok) throw new Error('微信服务连接失败。')
    const raw = await response.text()
    if (raw.length > 4_000_000) throw new Error('微信响应过长。')
    // Node 22+ JSON.parse source preserves uint64 message IDs beyond JS safe integers.
    const data = JSON.parse(raw, (key: string, value: unknown, context?: { source?: string }) =>
      key === 'message_id' && typeof value === 'number' ? context?.source ?? String(value) : value)
    if (data?.ret === -14 || data?.errcode === -14) throw new SessionExpired()
    if (!data || typeof data !== 'object' || data.ret || data.errcode) throw new Error('微信未接受本次请求。')
    return data
  }
  return {
    qr: signal => request(initialOrigin, 'get_bot_qrcode?bot_type=3', signal, 15000, { local_token_list: [] }),
    status: (origin, qr, code, signal) => request<Login>(origin, 'get_qrcode_status?qrcode=' + encodeURIComponent(qr)
      + (code ? '&verify_code=' + encodeURIComponent(code) : ''), signal, 38000),
    poll: (account, cursor, timeout, signal) => request<Updates>(account.origin, 'getupdates', signal, timeout + 8000,
      { get_updates_buf: cursor, base_info: info }, account.token),
    async send(account, context, text, signal) {
      await request(account.origin, 'sendmessage', signal, 15000, { base_info: info, msg: {
        from_user_id: '', to_user_id: account.user, client_id: 'dsh-' + randomUUID(), message_type: 2, message_state: 2,
        context_token: context, item_list: [{ type: 1, text_item: { text } }],
      } }, account.token)
    },
  }
}
