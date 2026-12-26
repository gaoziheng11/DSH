import { randomUUID } from 'node:crypto'
import type { AgentWorkspace, LlmComplete } from './agent-workspace'
import type { NativeWork, Selection } from './native-work'
import { acceptLocal, query, readJson, sendJson, type RouteHandler } from './http'
import { MAX_NOTES, pending, specialties, spokenKey, type JobStatus, type Member, type TeamView } from '../shared/team'
import { describeJob, describePlan, TeamJobs } from './team-jobs'
import { namedSteps, TeamPlanner } from './team-planner'
import { WeChatInbox, type WeChatAdapter } from './wechat'
import type { TrayServices } from './wechat-tray'

interface LocalAnswer {
  reply: string
  speaker: string
  member?: Member
  sleeping?: boolean
}
type Announce = (text: string, data: Record<string, unknown>) => Promise<string>

const nicknames: Record<string, RegExp> = {
  wechat: /微信|回消息|回复消息/, web: /检索|网页|上网|搜索/, code: /编程|程序|代码|开发/,
  slides: /幻灯片|演示文稿|ppt/, writing: /文稿|写作|写文章/,
}
const generic = /^(?:子代[理里]|子智能体|分代理|子助手|小助手)$/
const toMain = /^(?:请|帮我)?(?:回到|返回|切回|换回|回去找|叫回|让)?(?:主代[理里]|总代[理里]|主助手|主智能体)(?:回来|过来|唤醒|在吗|接着聊|继续聊天)?$/
const readMessage = /^(?:读一下|读读|念一下|念念|读出|播报|看看|看一下|告诉我)?(?:他|她|对方|微信|消息|来信|刚才|新|最新|这条|的|里)*(?:说了?什么|说的什么|发了?什么|说啥了?|啥内容|什么内容|写了?什么|内容|微信消息|微信来信|有新消息吗|有消息吗)(?:呢|啊|呀|吗)?$/

export class Team {
  readonly jobs: TeamJobs
  private owner = ''
  private enabled = false
  private inbox: WeChatInbox
  private talking?: string
  private choosing = false
  private awakeSession?: string
  private lastWakeWord = ''
  private target?: string
  private announced = new Set<string>()
  private planner: TeamPlanner
  private background: ReturnType<typeof setInterval>
  private lastWeChat = 0
  private recent = new Set<string>()

  constructor(private workspace: AgentWorkspace, work: NativeWork, complete: LlmComplete, private adapter?: WeChatAdapter, private tray?: TrayServices) {
    this.inbox = new WeChatInbox(adapter)
    this.jobs = new TeamJobs(workspace, work, complete)
    this.planner = new TeamPlanner(workspace, work, complete, this.jobs)
    // The host outlives the panel. Previous installations stay panel-only until opted in.
    this.background = setInterval(() => {
      if (!this.workspace.active?.team?.background || !this.leader.team?.wechat) return
      this.sync()
      const inbox = this.inbox
      void inbox.poll()?.then(() => {
        if (this.inbox === inbox && this.owner === this.workspace.activeId) this.jobs.expireReviews(inbox.messages)
      })
    }, 6500)
    this.background.unref()
  }

  private get leader() { return this.workspace.active }
  private get members() { return this.leader.team?.members ?? [] }
  private get speaker() { return this.members.find(m => m.id === this.talking) }
  private get wakeWord() { return this.leader.team?.wakeWord ?? '' }

  sync() {
    const enabled = !!this.leader.team?.wechat
    const tray = enabled && !!this.leader.team?.tray
    const notifications = tray && !!this.leader.team?.notifications
    if (this.owner !== this.leader.id || enabled !== this.enabled || tray !== !!this.inbox.tray
        || notifications !== !!this.inbox.tray?.enabled) {
      if (this.owner !== this.leader.id) {
        this.planner.clear()
        this.jobs.notice = undefined
        this.announced.clear()
      }
      const lastWindow = enabled && this.owner === this.leader.id ? this.inbox.lastWindow : undefined
      this.inbox.close()
      this.inbox = new WeChatInbox(this.adapter, { tray, notifications, lastWindow }, this.tray)
      this.owner = this.leader.id
      this.enabled = enabled
      this.reset()
      this.lastWeChat = 0
    }
    if (this.lastWakeWord !== this.wakeWord) {
      this.awakeSession = undefined
      this.lastWakeWord = this.wakeWord
    }
    if (!this.speaker) this.talking = undefined
    this.jobs.expireReviews(this.inbox.messages)
  }

  reset() {
    this.talking = this.target = this.awakeSession = undefined
    this.choosing = false
  }

  view(): TeamView {
    this.sync()
    if (this.enabled) void this.inbox.poll()
    const unread = this.inbox.messages.find(m => m.id === this.inbox.unread)
    const plan = this.planner.view
    const ready = plan?.steps ? { id: 'plan-' + plan.id, text: plan.warning ? '需要你在团队任务里手动分工。'
      : '已拟好 ' + plan.steps.length + ' 步分工，请在团队任务里核对。' } : undefined
    const tray = this.inbox.tray
    const hint = tray?.hint
    const wechat = hint ? { id: hint, text: '微信可能有新消息，暂时看不到预览。' }
      : unread ? { id: unread.id, text: '微信有新消息，' + unread.from + '发来的。' } : undefined
    const waiting = this.jobs.all.find(j => j.status === 'waiting')
    const prompt = waiting && { id: waiting.id + '-' + waiting.updated, text: waiting.name + '需要你在团队任务里操作。' }
    const notice = [wechat, prompt, ready, this.jobs.notice].find(item => item && !this.announced.has(item.id))
    return {
      owner: this.owner, leader: this.leader.name, speaker: this.speaker?.name, wakeWord: this.wakeWord,
      members: this.members.map(({ id, name, kind }) => ({ id, name, kind })),
      jobs: this.jobs.view(), wechat: this.enabled,
      plan, background: !!this.leader.team?.background,
      connection: this.enabled ? this.inbox.connection : undefined,
      tray: !!tray, notifications: !!tray?.enabled, signal: tray?.state, access: tray?.access, hint,
      source: this.enabled ? this.inbox.mode : undefined,
      inbox: this.inbox.messages.map(({ id, from }) => ({ id, from })),
      notice: this.speaker ? undefined : notice ?? wechat,
      error: this.workspace.error || undefined,
    }
  }

  private select(key: string): Member | undefined {
    const exact = this.members.find(m => spokenKey(m.name) === key)
    if (exact) return exact
    if (generic.test(key)) {
      if (this.inbox.current && (this.inbox.unread || Date.now() - this.lastWeChat < 180000)) {
        const wx = this.members.filter(m => m.kind === 'wechat')
        if (wx.length === 1) return wx[0]
      }
      return this.members.length === 1 ? this.members[0] : undefined
    }
    const matches = this.members.filter(m => nicknames[m.kind]?.test(key))
    return matches.length === 1 ? matches[0] : undefined
  }

  private answer(reply: string, member?: Member): LocalAnswer {
    return { reply, speaker: member?.name ?? this.leader.name, member }
  }

  private summon(key: string) {
    const member = this.select(key)
    if (!member) {
      this.choosing = !!this.members.length
      return this.answer(this.choosing ? '想叫哪位？' + this.members.map(m => m.name).join('、') + '。'
        : '请先在设置里的代理团队添加子代理。')
    }
    this.choosing = false
    this.talking = member.id
    this.target = member.kind === 'wechat' ? this.inbox.current?.id : undefined
    const job = this.jobs.all.find(j => j.memberId === member.id && pending(j.status))
    return this.answer('我是' + member.name + '。' + (job ? describeJob(job) : '我在，请说。'), member)
  }

  private read(id?: string) {
    if (!id) return this.answer(this.enabled ? this.inbox.connection : '请在团队任务里点击连接微信。', this.speaker)
    const msg = this.inbox.choose(id)
    this.lastWeChat = Date.now()
    if (this.speaker?.kind === 'wechat') this.target = msg.id
    return this.answer(msg.from + '说，' + msg.text, this.speaker)
  }

  private async restore(background: boolean) {
    if (!this.enabled) throw new Error('请先连接微信。')
    const inbox = this.inbox
    const status = await inbox.restore(background)
    if (inbox !== this.inbox || this.owner !== this.workspace.activeId) throw new Error('主代理已切换，请重新选择。')
    this.jobs.expireReviews(inbox.messages)
    return status
  }

  private async assign(member: Member, input: string, id: string, route: Selection) {
    const msg = member.kind === 'wechat' ? this.inbox.messages.find(m => m.id === this.target) : undefined
    const note = member.kind !== 'wechat' && input.match(/^(?:请)?记住[：:，,\s]*(.+)$/s)?.[1].trim()
    let reply: string
    if (note) {
      const notes = [member.notes, note].filter(Boolean).join('\n')
      if (member.notes?.split('\n').includes(note)) reply = '这条已经记过了。'
      else if (notes.length > MAX_NOTES) reply = '专属记忆已满，请在管理团队里整理。'
      else {
        try {
          await this.workspace.command({ action: 'save-member', ...member, notes })
          reply = '我记住了，可以在管理团队里修改。'
        } catch { reply = '暂时无法保存，请等手头任务结束后再试。' }
      }
    } else reply = await this.jobs.start(member, input, id, route, msg)
    this.talking = this.target = undefined
    this.choosing = false
    return this.answer(reply, member)
  }

  async handle(text: string, id: string, route: Selection, continuous?: string): Promise<LocalAnswer | undefined> {
    this.sync()
    const key = spokenKey(text)
    if (id && (this.recent.has(id) || this.jobs.all.some(j => j.id === id || j.plan?.id === id))) return this.answer('这条消息已经处理过了。')
    const reply = await this.route(text, key, id || randomUUID(), route, continuous)
    if (reply && id) {
      this.recent.add(id)
      if (this.recent.size > 256) this.recent.delete(this.recent.values().next().value!)
    }
    return reply
  }

  private async route(text: string, key: string, id: string, route: Selection, continuous?: string): Promise<LocalAnswer | undefined> {
    if (this.wakeWord ? key === spokenKey(this.wakeWord) : /^(唤醒主代理|主代理唤醒)$/.test(key)) {
      this.reset()
      this.awakeSession = continuous
      return this.answer('我在。')
    }
    if (continuous && this.wakeWord) {
      if (this.awakeSession !== continuous) return { ...this.answer(''), sleeping: true }
      if (/^(?:先休息吧?|进入待机|先待机|休眠吧?)$/.test(key)) {
        this.reset()
        return { ...this.answer('好的，需要时叫我。'), sleeping: true }
      }
    }
    if (toMain.test(key) || ((this.speaker || this.choosing) && /^(?:回去吧|退下吧|没事了|不用了|取消|算了)$/.test(key))) {
      this.choosing = false
      this.talking = this.target = undefined
      return this.answer('我在，咱们接着聊。')
    }
    if (/^(?:现在)?(?:有哪些子代理|叫谁来|团队都有谁|子代理都有谁|有哪些分代理)$/.test(key)) {
      return this.answer(this.members.map(m => m.name + '负责' + (m.kind === 'custom' ? m.duty.slice(0, 30) : specialties[m.kind].label)).join('。')
        || '还没有子代理，可以在设置里添加。')
    }
    if (/^(?:查看|查询|汇报|看看)?(?:团队|协作|分工)(?:任务)?(?:的)?(?:进度|进展|状态|怎么样了|到哪了)(?:如何|怎么样了?)?$/.test(key)) {
      const draft = this.planner.view
      if (draft) return this.answer(draft.warning ?? (draft.steps ? '分工已拟好，正在等你确认，还没执行。' : '正在拆分任务。'))
      const plan = this.jobs.all.find(j => j.plan && pending(j.status))?.plan ?? this.jobs.all.find(j => j.plan)?.plan
      if (plan) return this.answer(describePlan(this.jobs.all.filter(j => j.plan?.id === plan.id)))
      return this.answer(this.jobs.all.slice(0, 4).map(describeJob).join('') || '还没有协作任务。')
    }
    const plan = text.trim().match(/^(?:请|帮我|请帮我)?(?:团队协作|团队分工|让团队协作|安排团队协作|让团队一起|分工完成|\/plan\b)[：:，,\s]*([\s\S]*)$/i)
    const goal = plan?.[1].trim() ?? text.trim()
    const steps = namedSteps(goal, this.members)
    if (plan || steps) {
      this.talking = this.target = undefined
      this.choosing = false
      this.jobs.notice = undefined
      return this.answer(await this.planner.propose(goal, id, route, steps))
    }
    if (/^(?:请|帮我)?(?:连接微信|微信(?:连上了?吗|连接了吗|连接状态|连着吗|连接得怎么样了?|有没有新?消息|有多少条?未读消息))(?:呢|啊)?$/.test(key)) {
      if (this.enabled) await this.inbox.poll()
      return this.answer(this.enabled ? this.inbox.connection : '请在团队任务里点击连接微信。', this.speaker)
    }
    if (/^(?:请|帮我|请帮我)?(?:(?:展开|打开|还原)微信(?:核对|查看|消息)?|(?:把|将)?微信放(?:到|在)后台(?:监听|检查)?|(?:在)?后台(?:核对|查看|检查|打开)微信(?:消息)?)$/.test(key)) {
      try { return this.answer(await this.restore(key.includes('后台')), this.speaker) }
      catch (error) { return this.answer(error instanceof Error ? error.message : '微信窗口暂不可用。', this.speaker) }
    }
    if (/^(?:确认发送|发送吧?|发吧|直接发|发出去)$/.test(key) &&
      (this.enabled || this.speaker?.kind === 'wechat' || this.jobs.all.some(j => j.status === 'review')))
      return this.answer('请在团队面板核对收件人和草稿，点击确认发送。', this.speaker)
    const named = [...this.members].sort((a, b) => b.name.length - a.name.length).find(m => key.includes(spokenKey(m.name)))
    const progress = /(?:进度|进展|到哪了|到哪一步了?|怎么样了?|如何了?|咋样了?|做好了?吗|好了吗|完成了?吗|结束了?吗|发出去了吗|发送了?吗|回复了?吗|回了?吗|在忙什么|在做什么|在干什么|安排了什么|什么任务|任务状态|汇报工作)(?:呢|啊|呀|了没)?$/.test(key)
    const cancel = /^(?:请|帮我)?(?:取消|停止|终止|撤销).{0,24}(?:任务|工作|回复|派工)$/.test(key)
    if ((progress || cancel) && key.length <= 52 && (this.jobs.all.length || named || /子代理|任务|微信|回复/.test(key))) {
      const member = named ?? this.speaker
      const matches = this.jobs.all.filter(j => member ? j.memberId === member.id
        : /微信|回复|发出去|发送|回了吗/.test(key) ? j.kind === 'wechat' : true)
      if (cancel) {
        const canCancel = matches.filter(j => pending(j.status) && j.status !== 'sending')
        if (canCancel.length !== 1) return this.answer(canCancel.length ? '有多项任务，请在团队任务里选择要取消的步骤。' : '没有可取消的任务。')
        this.jobs.cancel(canCancel[0])
        return this.answer('已取消' + canCancel[0].name + '的任务，已执行的操作不会撤销。')
      }
      const rank = (s: JobStatus) => s === 'queued' ? 1 : pending(s) ? 0 : 2
      matches.sort((a, b) => rank(a.status) - rank(b.status) || b.updated - a.updated)
      const jobs = member || /微信|回复|发出去|发送|回了吗/.test(key) ? matches.slice(0, 1) :
        matches.filter((j, i) => matches.findIndex(x => x.memberId === j.memberId) === i).slice(0, 5)
      return this.answer(jobs.map(describeJob).join('') || '没有查到相关任务。', this.speaker)
    }

    const who = /^(?:刚才|刚刚|微信|消息|这条|是)*谁(?:给我)?发(?:来)?的?(?:微信|消息)?(?:呢|啊|呀)?$/.test(key)
    if ((this.enabled || /微信/.test(key)) && (who || readMessage.test(key) || /^(?:微信|他|她|对方)?(?:刚才)?说了什么(?:呢|啊)?$/.test(key))) {
      if (this.enabled) await this.inbox.poll()
      if (this.inbox.tray?.hint)
        return this.answer('只收到了微信提醒，暂时看不到是谁或具体内容。可以说“后台查看微信”。', this.speaker)
      const id = this.inbox.unread ?? this.inbox.current?.id
      if (!id && this.inbox.messages.length) return this.answer('请在团队任务里选择要看的微信消息。', this.speaker)
      if (who && id) {
        const msg = this.inbox.choose(id)
        this.lastWeChat = Date.now()
        if (this.speaker?.kind === 'wechat') this.target = msg.id
        return this.answer('是' + msg.from + '发来的。', this.speaker)
      }
      return this.read(id)
    }
    const senders = this.inbox.messages.filter(m => spokenKey(m.from) && key === spokenKey(m.from) + '说了什么')
    if (senders.length > 1) return this.answer('有同名联系人，请在微信里核对。', this.speaker)
    if (senders.length) return this.read(senders[0].id)

    const call = key.match(/^(?:请|帮我|麻烦你)?(?:把|让|请|叫|召唤|切换到|转到|换成|喊)?(.{1,26}?)(?:过来|来一下|出来|接听|上来|叫过来|叫来|接管|在吗|过来一下)(?:吧|一下)?$/)
    if (call && (this.select(call[1]) || generic.test(call[1]) || /代理|助手|智能体/.test(call[1]) || /^(请|帮我)?(让|叫|喊|召唤)/.test(key)))
      return this.summon(call[1])
    if (this.choosing || this.members.some(m => spokenKey(m.name) === key) || generic.test(key)) return this.summon(key)
    if (/^(请|帮我)?(叫|找|召唤|切换到|换成|转到)/.test(key) && named) return this.summon(spokenKey(named.name))

    // A one-sentence handoff must start with an explicit routing verb and the full name.
    for (const member of [...this.members].sort((a, b) => b.name.length - a.name.length)) {
      const match = text.trim().match(/^(?:请|帮我)?(?:让|交给|请)\s*(.*)$/s)
      if (!match?.[1].startsWith(member.name)) continue
      const input = match[1].slice(member.name.length).replace(/^[，,：:\s]*(?:帮我|去|来)?[，,：:\s]*/, '')
      if (!input) return this.summon(spokenKey(member.name))
      this.summon(spokenKey(member.name))
      return this.assign(member, input, id, route)
    }
    const current = this.speaker
    if (current) {
      if (/^(?:你好|在吗|你是谁|你能做什么|你负责什么)$/.test(key)) return this.answer('我是' + current.name + '。' + current.duty.slice(0, 100), current)
      if (/^(?:不要|不用|先别|别|先不|等一下|等等)/.test(key)) return this.answer('好的，我先不动。', current)
      if (current.kind !== 'wechat' && /微信|回复他|回复她/.test(key)) return this.answer('请叫微信子代理来处理这条消息。', current)
      return this.assign(current, text, id, route)
    }
    if (/^(?:请|帮我|请帮我|你帮我|给我)?(?:回(?:复)?(?:一下|一条|个)?微信|微信回(?:复)?|发微信)/.test(key)
        || (this.enabled && /^(?:请|帮我)?(?:就|直接|原样)?(?:回复?[他她]|回一下|回复消息)/.test(key))) {
      if (this.inbox.tray?.hint) return this.answer('当前只有提醒，请先说“后台查看微信”，再选择要回复的消息。')
      const wx = this.members.filter(m => m.kind === 'wechat')
      if (wx.length !== 1) return this.answer(wx.length ? '请点名一位微信子代理。' : '请先添加一位负责微信回复的子代理。')
      this.summon(spokenKey(wx[0].name))
      return this.assign(wx[0], text, id, route)
    }
    return undefined
  }

  routeHandler(announce: Announce): RouteHandler {
    return async (req, res) => {
      const write = req.method === 'POST'
      if (!acceptLocal(req, res, write ? 'POST' : 'GET')) return
      if (req.headers['x-voice-pet-request'] !== 'team' || (write && req.headers['content-type'] !== 'application/json'))
        return sendJson(res, 415, { error: '团队请求格式无效。' })
      try {
        await this.workspace.ready
        const body = write ? await readJson(req, 65536) as Record<string, unknown> : undefined
        if ((write ? body?.agentId : query(req).get('agentId')) !== this.leader.id)
          return sendJson(res, 412, { error: '主代理已切换，请刷新。' })
        if (!write) return sendJson(res, 200, this.view())
        this.sync()
        if (body?.action === 'start-plan' || body?.action === 'discard-plan')
          return sendJson(res, 200, await this.planner.action(body))
        if (body?.action === 'announce') {
          const notice = this.view().notice
          if (!notice || body.id !== notice.id || this.announced.has(notice.id)
            || (this.wakeWord && (!body.session || body.session !== this.awakeSession))) return sendJson(res, 200, {})
          const audio = await announce(notice.text, body)
          if (this.view().notice?.id !== notice.id) return sendJson(res, 200, {})
          this.announced.add(notice.id)
          if (this.announced.size > 100) this.announced.delete(this.announced.values().next().value!)
          return sendJson(res, 200, { audio })
        }
        if (body?.action === 'restore') return sendJson(res, 200, { status: await this.restore(body.background === true) })
        if (body?.action === 'authorize-notifications' && this.inbox.tray?.enabled) {
          await this.inbox.tray.authorize()
          return sendJson(res, 200, {})
        }
        if (body?.action === 'dismiss-hint' && this.inbox.tray && this.inbox.tray.hint === body.id) {
          this.inbox.tray.clearHint()
          return sendJson(res, 200, {})
        }
        if (body?.action === 'read' && typeof body.id === 'string') return sendJson(res, 200, { text: this.read(body.id).reply })
        if (!body) throw new Error('团队请求无效。')
        return sendJson(res, 200, await this.jobs.action(body, this.inbox))
      } catch (error) {
        sendJson(res, 400, { error: error instanceof Error ? error.message : '团队操作失败。' })
      }
    }
  }

  dispose() {
    clearInterval(this.background)
    this.planner.clear()
    this.inbox.close()
    this.jobs.dispose()
  }
}
