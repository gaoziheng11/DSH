import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, mkdtemp, readFile, realpath, rename, rmdir, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const files = JSON.parse(await readFile(new URL('../src/host/model-files.json', import.meta.url), 'utf8'))
const models = resolve(process.env.DSH_VOICE_PET_MODELS
  || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-voice-pet', 'models'))
const downloads = join(tmpdir(), 'dsh-voice-pet-model-downloads-v02')
await mkdir(models, { recursive: true })
await mkdir(downloads, { recursive: true })
const modelRoot = await realpath(models)

for (const { release, folder, sha256, required } of Object.values(files)) {
  const target = join(modelRoot, folder)
  if (await isReady(target, required)) {
    console.log('模型已就绪 ' + folder)
    continue
  }

  const name = folder + '.tar.bz2'
  const cached = join(downloads, name)
  let archive = cached
  if (await digest(cached) !== sha256) {
    archive = join(downloads, process.pid + '-' + name)
    const url = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/' + release + '/' + name
    console.log('下载 ' + name)
    // Python's verified TLS also works on Windows installations where curl's
    // Schannel certificate-signature validation fails. Extraction already needs Python.
    run('python', ['-c', [
      'import sys, urllib.request, shutil',
      'with urllib.request.urlopen(sys.argv[1], timeout=120) as response:',
      '    with open(sys.argv[2], "wb") as target:',
      '        shutil.copyfileobj(response, target)',
    ].join('\n'), url, archive])
    if (await digest(archive) !== sha256) throw new Error('模型归档的 SHA-256 与模型清单中的校验值不一致。')
    await rename(archive, cached)
    archive = cached
  }

  console.log('校验并解包 ' + name)
  const staging = await mkdtemp(join(modelRoot, '.setup-'))
  run('python', ['-c', [
    'import sys, tarfile',
    'with tarfile.open(sys.argv[1], "r:bz2") as archive:',
    '    archive.extractall(sys.argv[2], filter="data")',
  ].join('\n'), archive, staging])
  const source = join(staging, folder)
  if (dirname(await realpath(source)) !== staging || dirname(target) !== modelRoot
    || !await isReady(source, required)) {
    throw new Error('模型解包目录或文件与清单不符。')
  }
  if (!await isReady(target, required)) await rename(source, target)
  else throw new Error('模型已由另一安装进程写入，请保留已安装模型。')
  await rmdir(staging)
}

await writeFile(join(modelRoot, 'node-runtime.txt'), process.execPath + '\n', 'utf8')
console.log('语音模型可用，目录 ' + modelRoot)

async function digest(path) {
  const hash = createHash('sha256')
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    return hash.digest('hex')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw error
  }
}

async function isReady(path, required) {
  try {
    await Promise.all(required.map((name) => access(join(path, name))))
    return true
  } catch {
    return false
  }
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' 执行失败。')
}
