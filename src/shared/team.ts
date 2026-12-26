import type { CloudVoice, Interaction } from './contract'

export const TEAM_PATH = '/voice-pet/v1/team'

export const specialties = {
  wechat: { label: '微信回复', duty: '结合来信和我的要求拟一条自然、简短的回复。' },
  web: { label: '网页检索', duty: '打开网页检索信息，核对来源和日期，附上可访问的链接。' },
  code: { label: '编程与验证', duty: '检查项目后编写代码，运行相关测试，报告修改内容、验证结果和未通过项。' },
  writing: { label: '文稿', duty: '根据受众撰写、校订文稿，核实引用，交付可编辑文件并给出路径。' },
  slides: { label: 'PPT', duty: '梳理演示结构，生成可编辑的 PPTX 文件并检查页数和内容，给出文件路径。' },
  custom: { label: '自定义工作', duty: '' },
}
export type Specialty = keyof typeof specialties
export interface Member {
  id: string
  name: string
  kind: Specialty
  duty: string
  persona: string
  notes?: string
  recallLast?: boolean
  localVoice: number
  cloudVoice: CloudVoice
}
export interface TeamConfig {
  members: Member[]
  wakeWord: string
  wechat: boolean
  background?: boolean
  tray?: boolean
  notifications?: boolean
}

export const MAX_STEPS = 6
export const MAX_NOTES = 2400
export interface PlanStep {
  memberId: string
  input: string
  /** One-based indices of earlier steps whose output this member may read. */
  after: number[]
}
export interface PlanView {
  id: string
  goal: string
  cwd: string
  model: string
  members: string[]
  steps?: PlanStep[]
  warning?: string
}

export const statusLabels = {
  queued: '排队中', blocked: '前序未完成',
  running: '执行中', waiting: '等待操作', review: '草稿待确认', sending: '正在提交微信',
  submitted: '已提交给微信', done: '已返回结果', failed: '未完成', cancelled: '已取消', interrupted: '已中断',
  uncertain: '发送状态待核实',
}
export type JobStatus = keyof typeof statusLabels
export function pending(status: JobStatus) {
  return ['queued', 'running', 'waiting', 'review', 'sending'].includes(status)
}
export interface Job {
  id: string
  botBinding?: string
  memberId: string
  name: string
  kind: Specialty
  title: string
  status: JobStatus
  step: string
  created: number
  updated: number
  plan?: { id: string; index: number; total: number; after: number[] }
  project?: string
  result?: string
}
export interface Incoming {
  id: string
  from: string
  text: string
  channel: 'uia' | 'ocr' | 'notification'
  /** A preview is never a send target. */
  expires?: number
  window?: string
}
export type NotificationAccess = 'allowed' | 'denied' | 'unspecified' | 'unavailable'
export interface JobView extends Omit<Job, 'result' | 'project'> {
  requests?: Interaction[]
  review?: { from: string; original: string; draft: string; nonce: string; needsCheck?: boolean }
}
export interface TeamView {
  owner: string
  leader: string
  speaker?: string
  members: Pick<Member, 'id' | 'name' | 'kind'>[]
  jobs: JobView[]
  plan?: PlanView
  background?: boolean
  wakeWord: string
  wechat: boolean
  connection?: string
  tray?: boolean
  notifications?: boolean
  access?: NotificationAccess
  signal?: 'starting' | 'ready' | 'unavailable'
  source?: 'window' | 'minimized' | 'notifications' | 'waiting'
  hint?: string
  inbox: Pick<Incoming, 'id' | 'from'>[]
  notice?: { id: string; text: string }
  error?: string
}
export const spokenKey = (text: string) => text.toLowerCase().replace(/[\s，。！？、：,.!?:“”"'‘’]/gu, '')
