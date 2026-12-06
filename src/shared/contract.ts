export const PANEL_ID = 'dsh-voice-pet'
export const HEALTH_PATH = '/voice-pet/v1/health'
export const MODELS_PATH = '/voice-pet/v1/models'
export const TURN_PATH = '/voice-pet/v1/turn'
export const CREDENTIAL_PATH = '/voice-pet/v1/credential'
export const SAMPLE_RATE = 16_000
export const MAX_SECONDS = 15
export const MAX_PCM_BYTES = SAMPLE_RATE * MAX_SECONDS * 2

export type SpeechEngine = 'local' | 'deepseek'
export type CloudVoice = 'stella' | 'tide'

export interface SpeechPreferences {
  asr: SpeechEngine
  tts: SpeechEngine
  localVoice: number
  cloudVoice: CloudVoice
}

export const defaultSpeech: SpeechPreferences = {
  asr: 'local', tts: 'local', localVoice: 48, cloudVoice: 'stella',
}

export function isSpeechEngine(value: unknown): value is SpeechEngine {
  return value === 'local' || value === 'deepseek'
}

export function isCloudVoice(value: unknown): value is CloudVoice {
  return value === 'stella' || value === 'tide'
}

export function isLocalVoice(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 3 && value <= 102
}

export interface HostHealth {
  plugin: typeof PANEL_ID
  status: 'ready'
}

export interface ModelOption {
  id: string
  name: string
}

export type CredentialSource = 'plugin' | 'dsh' | 'none'

export interface SpeechAvailability {
  localAsr: boolean
  localTts: boolean
  credentialSource: CredentialSource
  credentialWritable: boolean
}

export interface ModelCatalog {
  provider: string
  providers: ModelOption[]
  models: ModelOption[]
  speechReady: boolean
  speech: SpeechAvailability
}

export interface VoiceReply {
  transcript: string
  reply: string
  audio?: string
  error?: string
}
