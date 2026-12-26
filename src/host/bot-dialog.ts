import { randomUUID } from 'node:crypto'
import type { AgentWorkspace, LlmComplete } from './agent-workspace'
import type { TeamJobs } from './team-jobs'
import type { Selection } from './native-work'
import { pending, specialties, spokenKey, statusLabels, type Job, type Member } from '../shared/team'

export interface BotConfig extends Selection { id: string; owner: string; tasks: boolean }
export function report(job: Job, result = false) {
  return job.name + ' · ' + statusLabels[job.status] + '\n' +
    (result && job.result ? job.result : job.status === 'waiting' ? '请到电脑的「团队任务」处理授权或提问。' : job.title + ' · ' + job.step)
}

// The mobile conversation never drives the desktop voice router, WeChat inbox or approval actions.
export class BotDialog {
  private history: { question: string; answer: string }[] = []
  private called?: { id: string; until: number }
  constructor(private workspace: AgentWorkspace, private jobs: TeamJobs, private complete: LlmComplete) {}

  async answer(input: string, cfg: BotConfig, signal: AbortSignal): Promise<{ text: string; job?: string }> {
    signal.throwIfAborted()
    const leader = this.workspace.active
    if (cfg.owner !== leader.id) throw Error()
    const members = [...(leader.team?.members ?? [])].filter(m => m.kind !== 'wechat').sort((a, b) => b.name.length - a.name.length)
    const mine = this.jobs.all.filter(j => j.botBinding === cfg.id)
    const key = spokenKey(input)
    const reply = (text: string) => ({ text })
    const route = { provider: cfg.provider, model: cfg.model }
    const roster = members.map(m => m.name + '（' + specialties[m.kind].label + '）').join('、') || '暂无可派工的子代理'
    if (/^\/?(帮助|help|菜单|使用说明|开始)$/.test(key)) return reply('我是' + leader.name + '，可以直接和我对话。\n' +
      (cfg.tasks ? '发“执行：任务”交给主代理，或发“让成员名过来”再派工。\n团队进度 · 查看结果 · 取消任务 · 回到主代理\n' :
        '在电脑「设置 → 微信机器人」开启远程派工后可以执行任务。\n') + '团队都有谁 · 新对话')
    if (/^(新对话|清空对话|\/reset)$/.test(key)) {
      this.history = []; this.called = undefined
      return reply('已清空这次微信聊天的上下文，已派任务不受影响。')
    }
    if (/^(返回主代理|回到主代理|切回主代理|取消召唤)$/.test(key)) {
      this.called = undefined
      return reply('我是' + leader.name + '，咱们接着聊。')
    }
    if (/^(团队都有谁|有哪些子代理|成员列表|\/team)$/.test(key)) return reply('主代理 · ' + leader.name + '\n' + roster)
    const member = members.find(m => key.startsWith(spokenKey(m.name)))
    const suffix = member ? key.slice(spokenKey(member.name).length) : key
    if (/^(?:(?:团队|任务|查看任务|查询任务|查看)?的?(?:(?:进度|状态|进展)(?:怎么样了|如何了?)?|怎么样了|完成了吗|结果|查看结果|做到哪了)|\/(?:status|result))$/.test(suffix)) {
      const jobs = mine.filter(j => !member || j.memberId === member.id)
      const result = /结果|result/.test(suffix)
      if (!cfg.tasks) return reply('请先在电脑开启远程派工。')
      return reply(jobs.slice(0, result || member ? 1 : 5).map(j => report(j, result)).join('\n\n') || '还没有从这个微信会话发起的任务。')
    }
    if (/^(?:取消任务|停止任务|\/cancel)$/.test(suffix)) {
      const live = mine.filter(j => pending(j.status) && (!member || j.memberId === member.id))
      if (!cfg.tasks || live.length !== 1) return reply('请用“成员名 + 取消任务”指定一项正在执行的微信任务。')
      this.jobs.cancel(live[0])
      return reply('已请求停止' + live[0].name + '的任务。已执行的操作不会撤销。')
    }
    if (/^(?:同意|批准|授权|确认发送|允许执行|同意授权|永久允许)$/.test(key))
      return reply('微信不能代替电脑上的授权或发送确认，请在 DSH 团队任务里核对。')
    const blocked = '当前只开放聊天。要执行任务，请先在电脑「设置 → 微信机器人」开启远程派工。'
    const call = input.match(/^(?:请|帮我)?(?:让|叫|找)?(.{1,26}?)(?:过来|出来|来一下)[！。!？?]*$/)
    if (call) {
      if (!cfg.tasks) return reply(blocked)
      const target = members.find(m => spokenKey(m.name) === spokenKey(call[1])) ??
        (members.length === 1 && /^(子代理|分代理)$/.test(call[1]) ? members[0] : undefined)
      this.called = target && { id: target.id, until: Date.now() + 180000 }
      return reply(target ? '我是' + target.name + '。请发工作要求，或说“回到主代理”。' : '请点名一位成员。\n' + roster)
    }
    let target: Member | undefined
    let task = input
    const direct = input.match(/^(?:请|帮我)?(?:让|交给|请)\s*(.+)$/s)?.[1]
    const execute = input.match(/^(?:\/run\s+|(?:执行|派工)[：:，,\s]+|让主代理[：:，,\s]*)(.+)$/s)
    if (execute) {
      target = { id: 'bot-' + leader.id, name: leader.name, kind: 'custom', duty: '完成用户明确交付的任务',
        persona: leader.persona, localVoice: 61, cloudVoice: 'tide' }
      task = execute[1]
    } else if (direct && members.some(m => direct.startsWith(m.name))) {
      target = members.find(m => direct.startsWith(m.name))!
      task = direct.slice(target.name.length).replace(/^[：:，,\s]+/, '')
    } else if (this.called) {
      target = members.find(m => m.id === this.called?.id)
      if (!target || this.called.until <= Date.now()) { this.called = undefined; return reply('召唤已失效，请重新点名。') }
    }
    if (target) {
      this.called = undefined
      if (!cfg.tasks) return reply(blocked)
      if (!task.trim() || task.length > 4000) return reply('请提供 1 至 4000 字的工作要求。')
      const id = randomUUID()
      const ack = await this.jobs.start(target, task.trim(), id, route, undefined, cfg.id)
      const job = this.jobs.all.find(j => j.id === id && j.botBinding === cfg.id)
      if (job?.status === 'failed') return reply(report(job))
      return job ? { text: target.name + '已接单。可以继续和主代理聊天，或问“团队进度”。', job: id } : reply(ack)
    }
    const text = await this.complete({ ...route, signal, maxTokens: 1200,
      system: [leader.persona, '你是' + leader.name + '，通过微信机器人与扫码者聊天。用简明中文回答。此轮没有工具，不能查看微信好友消息、发送好友消息或执行电脑操作。不得声称已执行任务或授权。',
        cfg.tasks ? '用户可以单独发“执行：任务”或“让成员名过来”派工。' : '用户未开启远程派工。',
        '可用团队：' + roster, '以下是本会话任务状态，只作参考。' + JSON.stringify(mine.slice(0, 5).map(j => [j.name, j.title, statusLabels[j.status]]))].join('\n'),
      user: JSON.stringify({ 对话历史: this.history, 当前消息: input }),
    })
    signal.throwIfAborted()
    this.history.push({ question: input.slice(0, 1200), answer: text.slice(0, 1600) })
    this.history = this.history.slice(-6)
    return reply(text.trim() || '模型没有返回文字，请再试一次。')
  }
}
