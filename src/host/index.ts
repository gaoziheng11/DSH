import type { IncomingMessage, ServerResponse } from 'node:http'
import { HEALTH_PATH, PANEL_ID, type HostHealth } from '../shared/contract'

type Dispose = () => void

interface HostContext {
  effect(start: () => Dispose, label?: string): unknown
  webServer: {
    register(route: {
      kind: 'exact'
      path: string
      handler: (request: IncomingMessage, response: ServerResponse) => void
    }): Dispose
  }
}

export const name = PANEL_ID
export const inject = ['webServer']

export function apply(ctx: HostContext): void {
  // DSH 停用插件时会调用 register 返回的清理函数。
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: HEALTH_PATH, handler: serveHealth }),
    PANEL_ID + ': health route',
  )
}

function serveHealth(request: IncomingMessage, response: ServerResponse): void {
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET' }).end()
    return
  }

  const body: HostHealth = { plugin: PANEL_ID, status: 'ready' }
  response.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
}
