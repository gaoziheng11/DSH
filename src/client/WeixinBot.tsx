import React, { useEffect, useMemo, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { BOT_PATH, type BotPhase, type BotView } from '../shared/weixin-bot'
import type { ModelCatalog } from '../shared/contract'
import { describeError, getJson } from './panel-api'

const labels: Record<BotPhase, string> = {
  off: '未连接', qr: '请扫码', code: '填写配对码', scanned: '等待手机确认', confirm: '等待电脑确认',
  connected: '已连接', retrying: '连接中断，正在重试', paused: '已暂停', expired: '登录失效',
}
const headers = { 'Content-Type': 'application/json', 'X-Voice-Pet-Request': 'weixin-bot' }
const time = (at?: number) => at ? new Date(at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '暂无'

export function WeixinBot({ catalog, provider, model }: { catalog: ModelCatalog; provider: string; model: string }) {
  const [view, setView] = useState<BotView>()
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const sequence = useRef(0)
  const path = BOT_PATH + '?agentId=' + encodeURIComponent(catalog.agentId!)
  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      if (pending.current) return
      const id = ++sequence.current
      try {
        const value = await getJson<BotView>(path, { headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]) })
        if (sequence.current === id) setView(value)
      } catch (e) { if (sequence.current === id) setError(describeError(e)) }
    }
    void refresh()
    const timer = setInterval(() => void refresh(), 1600)
    return () => { clearInterval(timer); sequence.current++; controller.abort() }
  }, [path])
  async function change(action: string, data?: object) {
    if (pending.current) return
    pending.current = true
    const id = ++sequence.current
    setBusy(true)
    setCode('')
    setError('')
    try {
      const value = await getJson<BotView>(path, { method: 'POST', headers, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ action, ...data }) })
      if (id === sequence.current) setView(value)
    } catch (e) { if (sequence.current === id) setError(describeError(e)) }
    finally { pending.current = false; setBusy(false) }
  }
  const image = useMemo(() => {
    if (!view?.qr) return
    const qr = qrcode(0, 'M')
    qr.addData(view.qr)
    qr.make()
    return qr.createDataURL(5, 20)
  }, [view?.qr])
  const phase = view?.phase
  const live = phase === 'connected' || phase === 'retrying'
  const paired = live || phase === 'paused' || phase === 'expired'
  return <section className="dvp-bot" aria-label="微信机器人">
    <div className="dvp-team-line">
      <h3>微信机器人</h3>
      <b role="status" data-online={phase === 'connected'}>{phase ? labels[phase] : '检查中…'}</b>
    </div>
    <p>用手机微信和主代理聊天，给团队派工。电脑保持 DSH 运行即可，桌宠面板和电脑版微信都可以关闭。</p>
    {(error || view?.error) && <p className="dvp-error" role="alert">{error || view?.error}</p>}
    {view && <div className="dvp-bot-box">
      <strong>{view.account ? '扫码账号 ' + view.account : phase === 'paused' ? '已连接其他主代理' : '用自己的微信扫码配对'}</strong>
      {phase !== 'paused' && <p className="dvp-muted">对话模型 · {view.model || model || '请先选择模型'}</p>}
      {phase === 'off' && (!view.writable ? <p>当前 DSH 没有提供可写的凭据存储，无法连接。</p> :
        <button className="dvp-primary" type="button" disabled={busy || !provider || !model} onClick={() => void change('start')}>获取二维码</button>)}
      {phase === 'qr' && (image ? <>
        <img alt="微信机器人配对二维码" src={image} />
        <p>用手机微信扫一扫，在手机上确认。请勿分享二维码。</p>
      </> : <p>正在向微信获取二维码…</p>)}
      {phase === 'scanned' && <p>请按手机微信的提示完成确认。</p>}
      {phase === 'code' && <form onSubmit={event => { event.preventDefault(); void change('code', { code }) }}>
        <label className="dvp-field">手机显示的配对码
          <input inputMode="numeric" type="password" autoComplete="off" value={code} maxLength={12}
            onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
        </label>
        <button className="dvp-primary" disabled={!code || busy}>提交配对码</button>
      </form>}
      {phase === 'confirm' && <>
        <p>请确认刚才是你本人扫码。连接后只有此账号能与机器人私聊，初始仅允许聊天。</p>
        <button type="button" className="dvp-primary" disabled={busy || !provider || !model}
          onClick={() => void change('connect', { provider, model })}>确认连接</button>
      </>}
      {!paired && phase !== 'off' && <button type="button" disabled={busy} onClick={() => void change('cancel')}>取消配对</button>}
      {phase === 'paused' && <p>请切回绑定时的主代理恢复收发。也可以断开后为当前主代理重新配对。</p>}
      {live && <>
        <p className="dvp-muted">最近接收 {time(view.lastInbound)}　最近回复 {time(view.lastOutbound)}</p>
        <p>在微信里打开机器人对话，发送「帮助」试试。</p>
        <label className="dvp-bot-toggle"><input type="checkbox" checked={!!view.tasks} disabled={busy}
          onChange={e => void change('tasks', { enabled: e.target.checked })} />允许远程派工</label>
        <p className="dvp-muted">{catalog.native ? '扫码者可操作当前 DSH 工作区，部分工具能直接执行。需要批准的操作请到电脑处理。' :
          '此环境只能生成文字，无法操作文件或联网。'}任务和结果保存在 DSH，结果会回传微信。关闭派工或断开后，已开始的任务可在电脑取消。</p>
        {catalog.native && <p className="dvp-muted">当前工作区 · {catalog.project?.cwd || catalog.defaultCwd || '默认目录'}</p>}
      </>}
      {paired && <button type="button" disabled={busy} onClick={() => void change('disconnect')}>断开并清除本机绑定</button>}
    </div>}
    <p className="dvp-muted">通过微信 iLink 收发机器人私聊，不读取好友和群聊。聊天内容会交给所选模型，绑定保存在 DSH 凭据中。切换主代理会暂停连接。</p>
    <strong>可以这样发</strong>
    <dl>
      <dt>聊天</dt><dd>帮我梳理明天的汇报思路</dd>
      <dt>看成员</dt><dd>团队都有谁</dd>
      <dt>派工</dt><dd>执行：写一份会议提纲</dd>
      <dt>点名</dt><dd>让小文过来　→　帮我写开场白</dd>
      <dt>跟进</dt><dd>团队进度　·　查看结果　·　取消任务</dd>
    </dl>
    <p className="dvp-muted">派工前请打开上面的开关。把“小文”换成你在「代理团队」里添加的名字。</p>
  </section>
}
