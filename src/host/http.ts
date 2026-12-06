import type { IncomingMessage, ServerResponse } from 'node:http'

export type RouteHandler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>

export async function readJson(request: IncomingMessage, limit: number): Promise<unknown> {
  const body = await readBody(request, limit)
  if (!body) return undefined
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    return undefined
  }
}

export async function readBody(request: IncomingMessage, limit: number): Promise<Buffer | null> {
  if (Number(request.headers['content-length']) > limit) {
    request.resume()
    return null
  }
  const buffers: Buffer[] = []
  let length = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk)
    length += buffer.length
    if (length > limit) {
      request.resume()
      return null
    }
    buffers.push(buffer)
  }
  return Buffer.concat(buffers, length)
}

export function query(request: IncomingMessage): URLSearchParams {
  return new URL(request.url || '/', 'http://localhost').searchParams
}

export function acceptLocal(request: IncomingMessage, response: ServerResponse, method: string): boolean {
  const address = request.socket.remoteAddress || ''
  const host = request.headers.host || ''
  const origin = request.headers.origin
  if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(address)
    || !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/i.test(host)
    || (origin && origin !== 'dsh-app://app' && origin !== 'http://' + host && origin !== 'https://' + host)
    || request.headers['sec-fetch-site'] === 'cross-site') {
    sendJson(response, 403, { error: '语音接口仅允许本机 DSH 使用。' })
    return false
  }
  if (request.method !== method) {
    response.setHeader('Allow', method)
    sendJson(response, 405, { error: '请求方法不受支持。' })
    return false
  }
  return true
}

export function sendJson(response: ServerResponse, status: number, data: object): void {
  if (response.destroyed) return
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(data))
}
