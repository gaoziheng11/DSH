import { categories, type Activity, type ActivityDay, type Category, type CompanionOptions } from '../shared/companion'

const apps: [Category, RegExp, string?][] = [
  ['编程', /^(code|code - insiders)$/, 'VS Code'],
  ['编程', /^(devenv|rider64|pycharm64|idea64|webstorm64|clion64|eclipse|sublime_text|cursor|windsurf|codex|windowsterminal|powershell|pwsh|cmd|notepad\+\+)$/],
  ['写作', /^winword$/, 'Word'], ['写作', /^wps$/, 'WPS 文字'],
  ['写作', /^(notepad|obsidian|typora|onenote|notion|texstudio|texmaker|wordpad)$/],
  ['演示', /^powerpnt$/, 'PowerPoint'], ['演示', /^wpp$/, 'WPS 演示'],
  ['表格', /^excel$/, 'Excel'], ['表格', /^et$/, 'WPS 表格'],
  ['阅读', /^(acrobat|acrord32|sumatrapdf|foxitpdfreader|foxitreader|zotero|endnote|wpspdf|pdfxedit|calibre|ebook-viewer)$/],
  ['数据分析', /^(matlab|origin(64)?|originpro|rstudio|spss|jupyterlab|powerbi|pbidesktop|stata(mp|se)?(-64)?)$/],
  ['设计', /^(photoshop|illustrator|figma|inkscape|mspaint|blender|acad|solidworks|sldworks|draw\.io|krita|gimp.*)$/],
  ['浏览', /^msedge$/, 'Edge'], ['浏览', /^(chrome|firefox|brave|opera|vivaldi|arc|browser|360chrome|qqbrowser)$/],
  ['影音', /^(vlc|potplayermini64|cloudmusic|spotify|wmplayer|music\.ui|mpv|bilibili|foobar2000)$/],
  ['文件整理', /^explorer$/, '文件资源管理器'],
]

export function classify(name: string) {
  const normalized = name.replace(/\.exe$/i, '').trim()
  if (!normalized || normalized.length > 80 || /[\\/:\p{C}]/u.test(normalized)) return
  const entry = apps.find(([, re]) => re.test(normalized.toLowerCase()))
  return { app: entry?.[2] ?? normalized, category: entry?.[0] ?? '其他' as Category }
}

export function dateKey(at: number, offset = 0) {
  const d = new Date(at)
  d.setDate(d.getDate() + offset)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

export function recentDays(input: unknown, now: number): ActivityDay[] {
  if (!Array.isArray(input)) return []
  const days: ActivityDay[] = []
  for (let i = 0; i < 7; i++) {
    const date = dateKey(now, -i)
    const row = input.find(d => d?.date === date)
    const seconds: ActivityDay['seconds'] = {}
    for (const name of categories) {
      const n = row?.seconds?.[name]
      if (Number.isInteger(n) && n > 0 && n <= 86400) seconds[name] = n
    }
    if (Object.keys(seconds).length) days.push({ date, seconds })
  }
  return days
}

export function summary(day?: ActivityDay) {
  return Object.entries(day?.seconds ?? {}).sort((a,b) => b[1] - a[1])
    .map(([name, n]) => name + (n < 60 ? '不到一分钟' : '约' + Math.round(n / 60) + '分钟')).join('、')
}

const hints: Partial<Record<Category, string[]>> = {
  编程: ['卡在报错上了？可以叫我看一眼，我们先找第一条异常。','要不要把刚才的改动记成两三个测试用例？我来帮你列。'],
  写作: ['写了好一会儿了。想换换脑子的话，可以把一段读给我听。','要不要一起理一下这段的主旨？你说关键词就行。'],
  阅读: ['遇到值得留的段落，叫我看一眼，我可以帮你提炼成一句话。'],
  演示: ['想试讲一页吗？我可以当听众，帮你找讲不顺的地方。'],
  数据分析: ['要不要歇一小会儿？回来可以一起核对图例、单位和数值。'],
  表格: ['要不要我一起核对公式？只要给我看相关的几行就好。'],
  设计: ['看细节久了，可以把画面缩小，换个距离看看整体。'],
}

// Only two adjacent, active observations count. Never fill a gap left by sleep,
// a private window, a period of inactivity or a stopped observer.
export class ActivityLog {
  last?: Activity
  private previous?: Activity
  private changes: number[] = []
  private idle = false
  private lastNudge = 0
  private hintIndex = 0
  private priorHint = ''

  breakRun(idle = false) {
    this.previous = undefined
    this.changes = []
    this.idle = idle
  }

  add(sample: Omit<Activity, 'since'>, days: ActivityDay[], options: CompanionOptions, quiet: boolean) {
    const { at, category, app } = sample
    const prev = this.previous
    const gap = prev ? Math.round((at - prev.at) / 1000) : 0
    const linked = prev && gap > 0 && gap <= options.seconds * 1.5 && dateKey(prev.at) === dateKey(at)
    const same = linked && prev.category === category && prev.app === app
    const since = same ? prev.since : at
    const updated = !!(options.journal && same)
    if (updated) {
      const date = dateKey(at)
      if (days[0]?.date !== date) days.unshift({ date, seconds: {} })
      const totals = days[0].seconds
      totals[category] = Math.min(86400, (totals[category] || 0) + gap)
      days.splice(7)
    }
    this.changes = linked ? this.changes.filter(t => t > at - 10 * 60_000) : []
    if (linked && !same) this.changes.push(at)
    this.previous = this.last = { ...sample, since }
    const returned = this.idle
    this.idle = false
    const lively = options.prompts === 'lively'
    const minutes = (at - since) / 60_000
    let text = ''
    if (options.prompts !== 'off' && !quiet && at - this.lastNudge >= (lively ? 10 : 30) * 60_000) {
      const ideas = hints[category]
      if (returned) text = options.journal && days[0]?.date === dateKey(at)
        ? '回来啦。想接着刚才的事做，还是先看看今天的小结？' : '回来啦。需要一起理理接下来做什么吗？'
      else if (this.changes.length >= (lively ? 4 : 6)) text = '刚才来回切了好几个窗口。事情有点多的话，我可以帮你排个顺序。'
      else if (minutes >= 45 && this.priorHint !== 'break') text = 'break'
      else if (ideas && minutes >= (lively ? 5 : 20)) text = ideas[this.hintIndex++ % ideas.length]
      if (text && text !== this.priorHint) {
        this.priorHint = text
        this.lastNudge = at
        if (text === 'break') text = '这一阵挺专注的。要不要站起来喝口水，看看远处？'
      } else text = ''
    }
    return { updated, text }
  }
}
