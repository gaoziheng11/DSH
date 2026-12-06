import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { AccelerationStatus } from '../shared/contract'

const execute = promisify(execFile)
const require = createRequire(import.meta.url)
const system = join(process.env.SystemRoot || 'C:/Windows', 'System32')
const ortFiles = ['onnxruntime.dll', 'onnxruntime_providers_shared.dll', 'onnxruntime_providers_cuda.dll']
const sherpaFiles = ['sherpa-onnx.node', 'sherpa-onnx-c-api.dll']
const runtimeFiles = [...ortFiles, ...sherpaFiles, 'cudart64_12.dll', 'asr.onnx', 'tts.onnx']
const cudaLibraries = [
  'cublas64_12.dll', 'cublasLt64_12.dll', 'cufft64_11.dll', 'cudnn64_9.dll',
  'cudnn_graph64_9.dll', 'cudnn_ops64_9.dll',
]

const artifacts = [
  {
    url: 'https://aiinfra.pkgs.visualstudio.com/2692857e-05ef-43b4-ba9c-ccf1c22c437c/_packaging/9387c3aa-d9ad-4513-968c-383f6f7f53b8/pypi/download/onnxruntime-gpu/1.28/onnxruntime_gpu-1.28.0-cp311-cp311-win_amd64.whl',
    sha256: '4df56d012e64a8ffd046db84a304f683026d2a625be339bad54ffb4115e9ff0c',
    bytes: 338339457,
    prefix: 'onnxruntime/capi',
    files: ortFiles,
  },
  {
    url: 'https://files.pythonhosted.org/packages/30/a5/a515b7600ad361ea14bfa13fb4d6687abf500adc270f19e89849c0590492/nvidia_cuda_runtime_cu12-12.8.90-py3-none-win_amd64.whl',
    sha256: 'c0c6027f01505bfed6c3b21ec546f69c687689aad5f1a377554bc6ca4aa993a8',
    bytes: 944318,
    prefix: 'nvidia/cuda_runtime/bin',
    files: ['cudart64_12.dll'],
  },
]

const gpuModels = [
  {
    name: 'asr.onnx',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/model.onnx',
    sha256: '977016bd9c79f9eb343430b5cc305e07ab64d5212dff41b0dcfa1694bee9a8cb',
    bytes: 937617178,
  },
  {
    name: 'tts.onnx',
    url: 'https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_1/resolve/main/model.onnx',
    sha256: '99db0bc8fd0c5033d249fe922db16768b71b4a6b26cfd93d206fbf66c76efb5f',
    bytes: 325561476,
  },
]

interface Download {
  url: string
  bytes: number
  sha256: string
}

export function speechModelRoot(): string {
  return resolve(process.env.DSH_VOICE_PET_MODELS
    || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-voice-pet', 'models'))
}

interface Gpu {
  name: string
  uuid: string
}

export interface CudaWorker {
  folder: string
  gpu: Gpu
  path: string
}

export class SpeechCuda {
  private readonly base = join(speechModelRoot(), 'runtimes')
  private readonly folder = join(this.base, 'win-x64-ort-1.28-cuda12-sherpa-2.0.3')
  private gpu?: Promise<Gpu | undefined>
  private installing?: Promise<void>
  private installFailed = false
  private cudaPath?: string
  private readonly lifecycle = new AbortController()

  async status(): Promise<AccelerationStatus> {
    if (process.env.DSH_VOICE_PET_DEVICE === 'cpu') return { state: 'forced-cpu' }
    const gpu = await this.detect()
    if (!gpu) return { state: 'cpu-only' }
    if (this.installing) return { state: 'installing', gpu: gpu.name }
    if (!this.libraries()) return { state: 'missing-libraries', gpu: gpu.name }
    if (this.ready()) return { state: 'ready', gpu: gpu.name }
    return { state: this.installFailed ? 'install-failed' : 'available', gpu: gpu.name }
  }

  async worker(): Promise<CudaWorker | undefined> {
    if (!this.ready() || process.env.DSH_VOICE_PET_DEVICE === 'cpu') return
    const gpu = await this.detect()
    if (!gpu) return
    const path = this.libraries()
    if (path) return { folder: this.folder, gpu, path }
  }

  async startInstall(): Promise<AccelerationStatus> {
    const current = await this.status()
    if (current.state !== 'available' && current.state !== 'install-failed') return current
    if (this.installing) return { ...current, state: 'installing' }
    this.installFailed = false
    this.installing = this.install().catch((error: unknown) => {
      if (this.lifecycle.signal.aborted) return
      this.installFailed = true
      console.warn('[dsh-voice-pet] GPU 组件安装失败', error instanceof Error ? error.message : error)
    }).finally(() => {
      this.installing = undefined
    })
    return { ...current, state: 'installing' }
  }

  dispose() {
    this.lifecycle.abort()
  }

  private libraries(): string | undefined {
    return this.cudaPath ??= findCudaLibraries()
  }

  private ready(): boolean {
    return runtimeFiles.every((file) => existsSync(join(this.folder, file)))
  }

  private detect(): Promise<Gpu | undefined> {
    return this.gpu ??= detectGpu()
  }

  private async install() {
    const signal = this.lifecycle.signal
    signal.throwIfAborted()
    await mkdir(this.base, { recursive: true })
    const staging = await mkdtemp(join(this.base, '.cuda-'))
    try {
      const bundle = join(staging, 'runtime')
      await mkdir(bundle)
      for (const asset of artifacts) {
        signal.throwIfAborted()
        const archive = await download(asset, staging, signal)
        const paths = asset.files.map((file) => asset.prefix + '/' + file)
        await execute(join(system, 'tar.exe'), ['-xf', archive, '-C', staging, ...paths], {
          windowsHide: true, signal, timeout: 60_000,
        })
        for (const file of asset.files) await rename(join(staging, asset.prefix, file), join(bundle, file))
      }
      for (const model of gpuModels) {
        const source = await download(model, staging, signal)
        const target = join(bundle, model.name)
        if (dirname(source) === staging) await rename(source, target)
        else await copyFile(source, target)
      }
      const fromSherpa = createRequire(require.resolve('sherpa-onnx-node'))
      const native = dirname(fromSherpa.resolve('sherpa-onnx-win-x64/package.json'))
      for (const file of sherpaFiles) await copyFile(join(native, file), join(bundle, file))
      signal.throwIfAborted()
      try {
        await rename(bundle, this.folder)
      } catch (error) {
        if (!this.ready()) throw error
      }
    } finally {
      // mkdtemp returns a child of the configured runtime directory.
      if (dirname(staging) === this.base) await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }
}

async function detectGpu(): Promise<Gpu | undefined> {
  if (process.platform !== 'win32' || process.arch !== 'x64') return
  try {
    const { stdout } = await execute(join(system, 'nvidia-smi.exe'), [
      '--query-gpu=uuid,compute_cap,memory.total,name', '--format=csv,noheader,nounits',
    ], { windowsHide: true, timeout: 3500 })
    const devices = stdout.trim().split(/\r?\n/).flatMap((line) => {
      const match = /^(GPU-[0-9a-f-]+),\s*(\d+\.\d+),\s*(\d+),\s*(.+)$/i.exec(line)
      if (!match || Number(match[2]) < 7.5) return []
      return [{ uuid: match[1], name: match[4].slice(0, 100), memory: Number(match[3]) }]
    })
    return devices.sort((a, b) => b.memory - a.memory)[0]
  } catch {
    return undefined
  }
}

function findCudaLibraries(): string | undefined {
  const envPath = (process.env.PATH ?? '').split(delimiter)
  const explicit = (process.env.DSH_VOICE_PET_CUDA_PATH ?? '').split(delimiter)
  const toolkit = process.env.CUDA_PATH ? [join(process.env.CUDA_PATH, 'bin')] : []
  const installed = orderedPaths([...explicit, ...toolkit, ...envPath])
  if (containsCuda(installed)) return installed.join(delimiter)

  const home = homedir()
  const conda = process.env.CONDA_EXE
  const roots = orderedPaths([
    ...(conda ? [dirname(dirname(conda))] : []),
    ...envPath.filter((path) => /[\\/]Scripts[\\/]?$/i.test(path) && existsSync(join(path, 'conda.exe')))
      .map((path) => dirname(path)),
    ...['anaconda3', 'miniconda3', 'miniforge3'].map((name) => join(home, name)),
  ])
  const prefixes = [process.env.CONDA_PREFIX ?? '', ...roots]
  try {
    prefixes.push(...readFileSync(join(home, '.conda', 'environments.txt'), 'utf8').split(/\r?\n/))
  } catch { /* Conda is optional. */ }
  for (const root of roots) {
    try {
      prefixes.push(...readdirSync(join(root, 'envs'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).map((entry) => join(root, 'envs', entry.name)))
    } catch { /* The distribution may use only its base environment. */ }
  }
  for (const prefix of orderedPaths(prefixes)) {
    const paths = orderedPaths([
      join(prefix, 'Lib', 'site-packages', 'torch', 'lib'),
      join(prefix, 'Library', 'bin'),
      ...installed,
    ])
    if (containsCuda(paths)) return paths.join(delimiter)
  }
}

function orderedPaths(paths: string[]): string[] {
  return [...new Set(paths.map((path) => path.trim().replace(/^"|"$/g, '')).filter(isAbsolute))]
}

function containsCuda(paths: string[]): boolean {
  return cudaLibraries.every((file) => paths.some((dir) => existsSync(join(dir, file))))
}

async function download(asset: Download, staging: string, signal: AbortSignal): Promise<string> {
  const cached = join(tmpdir(), 'dsh-voice-pet-' + asset.sha256)
  if (await verified(cached, asset)) return cached
  const target = join(staging, asset.sha256)
  await execute(join(system, 'curl.exe'), [
    '--fail', '--location', '--retry', '1', '--connect-timeout', '20', '--max-time', '600',
    '--max-filesize', String(asset.bytes), '--output', target, asset.url,
  ], { windowsHide: true, signal })
  if (!await verified(target, asset)) throw new Error('GPU 组件完整性校验失败。')
  return target
}

async function verified(path: string, asset: Download): Promise<boolean> {
  try {
    if ((await stat(path)).size !== asset.bytes) return false
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    return hash.digest('hex') === asset.sha256
  } catch {
    return false
  }
}
