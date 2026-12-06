export const PANEL_ID = 'dsh-voice-pet'
export const HEALTH_PATH = '/voice-pet/v1/health'

export interface HostHealth {
  plugin: typeof PANEL_ID
  status: 'ready'
}
