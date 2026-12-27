export const TIDY_PATH = '/voice-pet/v1/desktop-tidy'
export type TidyMode = 'group' | 'restore'
export interface TidyPreview {
  mode: TidyMode
  nonce: string
  items: { name: string; folder: string }[]
  skipped: number
}
export interface TidyResult {
  mode: TidyMode
  moved: number
  skipped: number
}
