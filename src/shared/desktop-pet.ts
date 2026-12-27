import { frames } from '../../assets/xiaolan/manifest.json'

export const XIAOLAN_POSES: Record<string, string> = Object.fromEntries(
  Object.entries(frames).map(([id, frame]) => [id, frame.label]),
)

export const PET_PATH = '/voice-pet/v1/desktop-pet'
export const PET_IDS = ['cat', 'penguin', 'deepseek'] as const
export type PetId = typeof PET_IDS[number]
export const PET_NAMES: Record<PetId, string> = { cat: '耄耋', penguin: '咕咕嘎嘎', deepseek: '小澜' }

export interface PetOverview {
  selected: PetId
  pets: Record<PetId, PetView>
}

export interface PetView {
  enabled: boolean
  running: boolean
  size: number
  topmost: boolean
  calm: boolean
  reminders: boolean
  sleeping: boolean
  focusSeconds: number
  model: string
  error?: string
}
