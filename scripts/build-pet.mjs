import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const fx = join(process.env.SystemRoot || 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319')
const dist = join(root, 'dist')
const atlas = join(root, 'assets/xiaolan/manifest.json')
const options = { cwd: root, windowsHide: true, stdio: 'inherit' }

function compile(test) {
  const output = join(dist, test ? 'desktop-pet-test.exe' : 'desktop-pet.exe')
  const refs = ['System', 'System.Core', 'System.Web.Extensions', 'System.Xaml',
    'WPF/WindowsBase', 'WPF/PresentationCore', 'WPF/PresentationFramework']
  execFileSync(join(fx, 'csc.exe'), [
    '/nologo', '/utf8output', '/codepage:65001', '/platform:x64', '/optimize+', '/out:' + output,
    '/resource:' + atlas + ',DshPet.Xiaolan.json',
    ...refs.map(name => '/reference:' + join(fx, name + '.dll')),
    ...(test
      ? ['/target:exe', '/main:DshPet.PetFixtures', join(root, 'scripts/PetFixtures.cs')]
      : ['/target:winexe', '/main:DshPet.PetHost']),
    ...['PetHost', 'PetWindow', 'PetChat', 'PetArt', 'PetLeisure', 'CatArt', 'PenguinArt', 'DeepSeekArt'].map(name => join(root, 'windows', name + '.cs')),
  ], options)
  return output
}

function build(test) {
  if (process.platform !== 'win32') throw Error('Building the desktop pet requires Windows x64.')
  const { frames } = JSON.parse(readFileSync(atlas, 'utf8'))
  for (const [id, frame] of Object.entries(frames)) {
    if (!/^[a-z-]+$/.test(id) || frame.file !== 'sprites/' + id + '.png' ||
        !statSync(join(root, 'assets/xiaolan', frame.file)).isFile()) throw Error('Invalid XiaoLan pose: ' + id)
  }
  mkdirSync(dist, { recursive: true })
  const exe = compile(false)
  // Only the console fixture runs at build time. It renders the settings icons
  // with the same WPF drawing code as the pet, without opening a desktop window.
  execFileSync(compile(true), test ? ['--test'] : [], { ...options, timeout: 30000 })
  return exe
}

export function buildPet() {
  return build(false)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  build(process.argv.includes('--test'))
}
