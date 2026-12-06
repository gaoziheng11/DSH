export const PANEL_ID = 'dsh-voice-pet'
export const HEALTH_PATH = '/voice-pet/v1/health'
export const MODELS_PATH = '/voice-pet/v1/models'
export const TURN_PATH = '/voice-pet/v1/turn'
export const SAMPLE_RATE = 16_000
export const MAX_SECONDS = 15
export const MAX_PCM_BYTES = SAMPLE_RATE * MAX_SECONDS * 2

export interface HostHealth {
  plugin: typeof PANEL_ID
  status: 'ready'
}

export interface ModelOption {
  id: string
  name: string
}

export interface ModelCatalog {
  provider: string
  providers: ModelOption[]
  models: ModelOption[]
  speechReady: boolean
}

export interface VoiceReply {
  transcript: string
  reply: string
  audio?: string
  error?: string
}
