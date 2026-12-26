export const BOT_PATH = '/voice-pet/v1/weixin-bot'
export type BotPhase = 'off' | 'qr' | 'scanned' | 'code' | 'confirm' | 'connected' | 'retrying' | 'expired' | 'paused'
export interface BotView {
  phase: BotPhase
  writable: boolean
  qr?: string
  model?: string
  account?: string
  lastInbound?: number
  lastOutbound?: number
  tasks?: boolean
  error?: string
}
