import { MAX_STEPS, specialties, type Member, type PlanStep, type PlanView } from '../shared/team'
import type { AgentWorkspace, LlmComplete } from './agent-workspace'
import type { NativeWork, Selection } from './native-work'
import type { TeamJobs } from './team-jobs'

type Draft = {
  view: PlanView
  owner: string
  route: Selection
  roster: string
  controller: AbortController
}

// Explicit assignments do not need a model to infer the recipients. Only match
// unmistakable instructions, and still require review before any tool can run.
export function namedSteps(goal: string, members: Member[]): PlanStep[] | undefined {
  if (!/^(?:请|帮我)?让/.test(goal)) return
  const parts = goal.split(/(然后|接着|最后|同时|并且|并|再)[，,：:\s]*(?=让)/)
  if (parts.length < 3) return
  const sorted = [...members].sort((a, b) => b.name.length - a.name.length)
  const steps: PlanStep[] = []
  let parallel: number[] = []
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i].match(/^(?:请|帮我)?让\s*(.+)$/s)?.[1]
    const member = clause && sorted.find(m => clause.startsWith(m.name))
    if (!member || !clause) return
    const input = clause.slice(member.name.length).replace(/^[，,：:\s]+|[，,；;\s]+$/g, '').trim()
    if (!input) return
    const sequential = i > 0 && !/^(同时|并且|并)$/.test(parts[i - 1])
    const after = sequential ? parallel : []
    if (sequential) parallel = []
    steps.push({ memberId: member.id, input, after })
    parallel.push(steps.length)
  }
  return steps
}

// Model suggestions and edited steps go through the same validation. Only backward
// edges are allowed so a cycle cannot leave a job waiting indefinitely.
export function validateSteps(value: unknown, allowed: string[]): PlanStep[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_STEPS)
    throw new Error('请安排 1 到 ' + MAX_STEPS + ' 步工作。')
  return value.map((v, i) => {
    if (!v || !allowed.includes(v.memberId) || typeof v.input !== 'string' ||
        !v.input.trim() || v.input.length > 1200 || !Array.isArray(v.after) ||
        v.after.length > i || v.after.some((n: unknown) => typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > i))
      throw new Error('请检查第 ' + (i + 1) + ' 步的成员、任务内容和前序步骤。')
    return { memberId: v.memberId, input: v.input.trim(), after: [...new Set<number>(v.after)].sort((a, b) => a - b) }
  })
}

export class TeamPlanner {
  private current?: Draft
  constructor(private workspace: AgentWorkspace, private work: NativeWork,
    private complete: LlmComplete, private jobs: TeamJobs) {}

  private eligible() {
    const native = this.work.available()
    return (this.workspace.active.team?.members ?? []).filter(m => m.kind !== 'wechat' &&
      (native || m.kind === 'writing' || m.kind === 'custom'))
  }

  get view() {
    const draft = this.current
    if (draft && (draft.owner !== this.workspace.activeId || draft.roster !== JSON.stringify(this.eligible()))) {
      this.clear()
      return
    }
    return draft?.view
  }

  clear() {
    this.current?.controller.abort()
    this.current = undefined
  }

  async propose(goal: string, id: string, route: Selection, named?: PlanStep[]) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) return '任务标识无效，请重新发送。'
    if (this.view) return '已有一份分工，请先在团队任务里确认或放弃。'
    if (!goal || goal.length > 2000) return '请在“团队协作”后说出目标，最多 2000 字。'
    const members = this.eligible()
    if (named?.some(step => !members.some(m => m.id === step.memberId)))
      return '微信请单独派工。没有 DSH 原生工具时，只能安排文稿或自定义成员参与协作。'
    if (named && (named.length > MAX_STEPS || named.some(s => s.input.length > 1200)))
      return '一组协作最多六步，每步最多 1200 字，请分两次安排。'
    if (!members.length) return this.work.available() ? '请先在管理团队里添加微信以外的成员。'
      : '当前只支持文字协作，请先添加文稿或自定义子代理。'
    const owner = this.workspace.activeId
    const roster = JSON.stringify(members)
    const cwd = this.work.available() ? (await this.work.project())?.cwd ?? this.work.defaultCwd : ''
    if (owner !== this.workspace.activeId || roster !== JSON.stringify(this.eligible())) return '团队已变化，请重新安排。'
    const draft: Draft = { owner, route, roster, controller: new AbortController(),
      view: { id, goal, cwd, model: route.model, members: members.map(m => m.id) } }
    this.current = draft
    if (named) {
      draft.view.steps = named
      return '已按你的安排拟好 ' + named.length + ' 步分工，请在团队任务里确认。'
    }
    void this.generate(draft, members)
    return '我来拆分任务。分工会显示在团队任务里，你确认后再开始。'
  }

  private async generate(draft: Draft, members: Member[]) {
    const { view, controller, route } = draft
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
    try {
      const output = await this.complete({
        ...route, signal, maxTokens: 2000,
        system: '你是任务规划员。只输出 JSON 对象，不执行任务。格式 {"steps":[{"member":"成员名","input":"独立可执行的完整任务","after":[]}]}。' +
          '只按用户目标，从给定成员中选合适人选，不必用全，最多六步。不得扩大范围、对外发送、处理微信或代替用户授权。' +
          'after 是需要读取结果的前序步骤编号数组，从 1 开始。无依赖可并行，每人同时只能做一件事。' +
          '不要并行修改同一文件。每步写清交付物和检查方法，最后一步负责整合需要的前序产出。' +
          (view.cwd ? '' : '只能生成文字，不能调用工具、浏览或创建文件。'),
        user: JSON.stringify({ 目标: view.goal, 成员: members.map(m => ({
          名字: m.name, 类型: specialties[m.kind].label, 职责: m.duty.slice(0, 360),
        })) }),
      })
      signal.throwIfAborted()
      const data = JSON.parse(output.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
      if (!Array.isArray(data.steps) || data.steps.length > MAX_STEPS) throw new Error()
      const steps = data.steps.map((s: Record<string, unknown>) => ({
        memberId: members.find(m => m.name === s.member)?.id, input: s.input, after: s.after ?? [],
      }))
      view.steps = validateSteps(steps, view.members)
    } catch {
      if (controller.signal.aborted) return
      view.warning = '未获得有效分工。请手动安排步骤，或放弃后重新规划。'
      view.steps = [{ memberId: members[0].id, input: view.goal.length <= 1200 ? view.goal : '', after: [] }]
    }
  }

  async action(body: Record<string, unknown>) {
    const draft = this.current
    if (!draft || this.view?.id !== body.planId || typeof body.planId !== 'string') throw new Error('分工已更新，请刷新。')
    if (body.action === 'discard-plan') { this.clear(); return {} }
    if (!draft.view.steps) throw new Error('还在规划中。')
    const steps = validateSteps(body.steps, draft.view.members)
    const cwd = this.work.available() ? (await this.work.project())?.cwd ?? this.work.defaultCwd : ''
    if (this.view !== draft.view) throw new Error('分工已变更或已经提交。')
    if (cwd !== draft.view.cwd) throw new Error('工作目录已变化。请切回原目录，或放弃后重新规划。')
    // Reserve the members synchronously before yielding to storage. A double click
    // must never start two copies, including when the provider responds instantly.
    const receipt = this.jobs.startPlan(draft.view.id, steps, draft.route, cwd)
    this.clear()
    await receipt
    return {}
  }
}
