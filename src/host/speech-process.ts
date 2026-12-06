import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import files from './model-files.json'

export type SpeechRequest = { operation: 'asr' | 'vad'; audio: string } | { operation: 'tts'; text: string; voice: number }
export type SpeechResult = { value: string } | { error: string }

const workerPath = fileURLToPath(new URL('./speech-worker.js', import.meta.url))

export class SpeechProcess {
  private child?: ChildProcess

  readonly root = process.env.DSH_VOICE_PET_MODELS
    || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-voice-pet', 'models')

  available(stage: keyof typeof files): boolean {
    const asset = files[stage]
    return asset.required.every((file) => existsSync(join(this.root, asset.folder, file)))
  }

  async run(request: SpeechRequest, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted()
    const child = this.child?.connected ? this.child : this.start()
    return await new Promise((resolve, reject) => {
      let settled = false
      const cleanup = () => {
        if (settled) return false
        settled = true
        signal.removeEventListener('abort', onAbort)
        child.off('message', onMessage)
        child.off('exit', onExit)
        child.off('error', onError)
        return true
      }
      const onError = (error: Error) => {
        if (!cleanup()) return
        if (this.child === child) this.stop()
        reject(error)
      }
      const onExit = () => onError(new Error('语音子进程已退出。'))
      const onAbort = () => onError(signal.reason)
      const onMessage = (message: SpeechResult) => {
        if (!cleanup()) return
        if ('error' in message) reject(new Error(message.error))
        else resolve(message.value)
      }

      child.once('message', onMessage)
      child.once('exit', onExit)
      child.once('error', onError)
      signal.addEventListener('abort', onAbort, { once: true })
      child.send(request, (error) => { if (error) onError(error) })
    })
  }

  stop(): void {
    const child = this.child
    this.child = undefined
    child?.kill()
  }

  private nodeExecutable(): string {
    if (!process.versions.electron) return process.execPath
    // Electron 的 V8 沙箱限制原生 TTS 返回外部音频缓冲区。
    try {
      const node = readFileSync(join(this.root, 'node-runtime.txt'), 'utf8').trim()
      if (isAbsolute(node) && existsSync(node)) return node
    } catch {
      // 没有运行安装脚本时，尝试从 PATH 找到标准 Node.js。
    }
    return process.platform === 'win32' ? 'node.exe' : 'node'
  }

  private start(): ChildProcess {
    this.stop()
    const child = fork(workerPath, [this.root], {
      execPath: this.nodeExecutable(),
      execArgv: [],
      serialization: 'json',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
    })
    child.on('error', () => {
      if (this.child === child) this.stop()
    })
    this.child = child
    return child
  }
}
