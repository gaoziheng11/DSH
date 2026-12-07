import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { MAX_AGENT_TURNS, MAX_PERSONA_CHARS, type AgentState, type AgentTurn, type ReasoningOptions } from '../shared/contract'

interface TextBlock {
  type: 'text'
  text: string
}

type AssistantBlock = TextBlock
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; id: string; name: string; arguments: string }

type LlmMessage = { role: 'user'; content: TextBlock[] }
  | { role: 'assistant'; id: string; content: AssistantBlock[];
    source: { kind: 'model'; provider: string; model: string; replayState?: unknown } }
  | { role: 'tool'; id: string; toolCallId: string; content: TextBlock[]; isError: boolean;
    source: { kind: 'tool'; callId: string } }

interface LlmChunk {
  type: string
  index?: number
  text?: string
  block?: AssistantBlock
  reason?: { kind?: string }
  replayState?: unknown
}

interface ToolSchema {
  name: string
  description: string
  parameters: object
}

export interface LlmService {
  listProviders(): Array<{ id?: string; provider?: string; name?: string; label?: string }>
  listModels(provider: string): Promise<Array<{ id?: string; name?: string }>>
  resolveModelInfo?(provider: string, model: string, signal: AbortSignal): Promise<{ reasoning?: ReasoningOptions }>
  stream(options: {
    provider: string
    model: string
    system: string
    messages: LlmMessage[]
    tools?: ToolSchema[]
    reasoningEffort?: string
    maxTokens: number
    signal: AbortSignal
  }): AsyncIterable<LlmChunk>
}

const defaultInstruction = '你是一个友好、自然的中文语音桌宠。'
const voiceInstruction = '使用适合播报的简短口语，通常一到三句，只输出要说给用户听的内容。'
const interruptionInstruction = '历史中标记为回答或播报中断的轮次，用户的问题仍然有效。生成过的内容不代表用户已经听到。用户说先不要回答、暂停时，遵从暂停并保留话题；之后说继续回答、接着说时，结合最近的实质问题和补充继续回答，不要把暂停指令当作新话题，也不要在已有明确问题时反问需要回答什么。用户明确换题时以新问题为准。'
const clockTool: ToolSchema = {
  name: 'get_local_time',
  description: '读取运行桌宠的电脑当前日期、星期和时间。用户询问现在几点、今天日期或星期时调用。',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
}
const maxReplyChars = 6000

export function createAgent(llm: LlmService) {
  const file = process.env.DSH_VOICE_PET_AGENT_PATH
    || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-voice-pet', 'agent.json')
  let persona = loadPersona(file)
  const turns: AgentTurn[] = []
  const turnIds = new Map<string, AgentTurn>()

  return {
    async state(): Promise<AgentState> {
      return { persona: await persona, turns: turns.slice() }
    },
    async save(prompt: string): Promise<void> {
      await savePersona(file, prompt)
      persona = Promise.resolve(prompt)
      turns.length = 0
      turnIds.clear()
    },
    reset(): void {
      turns.length = 0
      turnIds.clear()
    },
    remember(turn: AgentTurn, id = ''): AgentTurn[] {
      const existing = id ? turnIds.get(id) : undefined
      if (existing) Object.assign(existing, turn)
      else {
        turns.push(turn)
        if (id) turnIds.set(id, turn)
        if (turns.length > MAX_AGENT_TURNS) {
          const removed = turns.shift()
          for (const [key, value] of turnIds) if (value === removed) turnIds.delete(key)
        }
      }
      return turns.slice()
    },
    interrupt(id: string): boolean {
      const turn = turnIds.get(id)
      if (!turn) return false
      turn.interrupted = true
      return true
    },
    async reply(provider: string, model: string, transcript: string, signal: AbortSignal, reasoningEffort?: string, onText?: (delta: string) => Promise<void>) {
      const prompt = await persona
      const messages: LlmMessage[] = turns.flatMap((turn): LlmMessage[] => [
        { role: 'user', content: text(turn.transcript) },
        {
          role: 'assistant', id: randomUUID(), content: text(turn.interrupted
            ? '[回答或播报已中断，以下内容仅为已生成文本，不能假定用户已听完。]\n' + (turn.reply || '尚未生成回答。')
            : turn.reply),
          source: { kind: 'model', provider, model },
        },
      ])
      messages.push({ role: 'user', content: text(transcript) })
      const options = {
        provider, model, system: [prompt || defaultInstruction, voiceInstruction,
          ...(turns.some((turn) => turn.interrupted) ? [interruptionInstruction] : [])].join('\n\n'),
        messages, maxTokens: 1400, signal,
        ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
      }
      const first = await readReply(llm.stream({ ...options, tools: [clockTool] }), signal, onText)
      if (first.reason !== 'tool-calls') {
        return { reply: requireText(first.text), usedClock: false }
      }

      const calls = first.blocks.filter((block) => block.type === 'tool-call')
      if (calls.length !== 1 || calls[0].name !== clockTool.name || !emptyArguments(calls[0].arguments)) {
        throw new Error('Invalid Agent tool request')
      }
      const call = calls[0]
      signal.throwIfAborted()
      const currentTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full', timeStyle: 'medium' }).format(new Date())
      messages.push({
        role: 'assistant', id: randomUUID(), content: first.blocks,
        source: { kind: 'model', provider, model, replayState: first.replayState },
      }, {
        role: 'tool', id: randomUUID(), toolCallId: call.id, isError: false,
        source: { kind: 'tool', callId: call.id }, content: text(currentTime),
      })
      const final = await readReply(llm.stream(options), signal, onText)
      if (final.reason === 'tool-calls') throw new Error('Agent tool budget exceeded')
      return { reply: requireText(first.text + final.text), usedClock: true }
    },
  }
}

function text(value: string): TextBlock[] {
  return [{ type: 'text', text: value }]
}

function requireText(value: string): string {
  const reply = value.trim()
  if (!reply) throw new Error('Empty model answer')
  return reply
}

async function readReply(stream: AsyncIterable<LlmChunk>, signal: AbortSignal, onText?: (delta: string) => Promise<void>) {
  let text = ''
  let reason: string | undefined
  let replayState: unknown
  const blocks = new Map<number, AssistantBlock>()
  for await (const chunk of stream) {
    signal.throwIfAborted()
    if (chunk.type === 'text-delta' && chunk.text) {
      const delta = chunk.text.slice(0, maxReplyChars - text.length)
      text += delta
      if (delta) await onText?.(delta)
    } else if (chunk.type === 'block-end' && chunk.block && chunk.index !== undefined) {
      blocks.set(chunk.index, chunk.block)
    } else if (chunk.type === 'finish') {
      reason = chunk.reason?.kind
      replayState = chunk.replayState
    }
  }
  signal.throwIfAborted()
  if (reason === 'error' || reason === 'aborted') throw new Error('Model call failed')
  const completed = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, block]) => block)
  if (!text) {
    text = completed.filter((block) => block.type === 'text').map((block) => block.text).join('').slice(0, maxReplyChars)
    if (text) await onText?.(text)
  }
  return { text, reason, blocks: completed, replayState }
}

function emptyArguments(value: string): boolean {
  try {
    const parsed: unknown = JSON.parse(value)
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length === 0
  } catch {
    return false
  }
}

async function loadPersona(file: string): Promise<string> {
  try {
    const saved: unknown = JSON.parse(await readFile(file, 'utf8'))
    if (saved && typeof saved === 'object' && 'persona' in saved && typeof saved.persona === 'string') {
      return saved.persona.slice(0, MAX_PERSONA_CHARS)
    }
  } catch {
    // A fresh installation can use the default persona immediately.
  }
  return ''
}

async function savePersona(file: string, persona: string): Promise<void> {
  const temporary = file + '.' + randomUUID() + '.tmp'
  await mkdir(dirname(file), { recursive: true })
  await writeFile(temporary, JSON.stringify({ persona }) + '\n', { encoding: 'utf8', flag: 'wx' })
  try {
    await rename(temporary, file)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}
