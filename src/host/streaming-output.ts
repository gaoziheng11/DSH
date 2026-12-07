import { once } from 'node:events'
import type { ServerResponse } from 'node:http'
import type { TurnEvent } from '../shared/contract'

export async function writeEvent(response: ServerResponse, event: TurnEvent, signal: AbortSignal) {
  signal.throwIfAborted()
  if (response.destroyed) throw new Error('播放端已断开。')
  if (!response.write(JSON.stringify(event) + '\n')) await once(response, 'drain', { signal })
}

/** Short phrases start synthesis before the model finishes; queued work is bounded. */
export class StreamingSpeech {
  private text = ''
  private tail = Promise.resolve()
  private pending: Promise<void>[] = []

  constructor(private readonly synthesize: (text: string) => Promise<void>) {}

  async push(delta: string) {
    this.text += delta
    for (;;) {
      const boundary = this.text.search(/[。！？!?；;，,\n]/u)
      const length = boundary >= 0 && boundary < 48 ? boundary + 1 : this.text.length >= 48 ? 48 : 0
      if (!length) return
      const phrase = this.text.slice(0, length)
      this.text = this.text.slice(length)
      await this.enqueue(phrase)
    }
  }

  private async enqueue(text: string) {
    const spoken = text.replace(/[*_`#]/g, '').trim()
    if (!spoken) return
    const task = this.tail.then(() => this.synthesize(spoken))
    this.tail = task
    void task.catch(() => {})
    this.pending.push(task)
    // Backpressure also slows consumption of the model's token stream.
    if (this.pending.length >= 3) await this.pending.shift()
  }

  async finish() {
    await this.enqueue(this.text)
    this.text = ''
    await this.tail
  }

  async settled() { await this.tail.catch(() => {}) }
}
