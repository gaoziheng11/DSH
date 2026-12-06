export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export async function getJson<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: 'no-store' })
  const body = await response.json()
  if (!response.ok) throw new RequestError(response.status, typeof body?.error === 'string' ? body.error : 'DSH 请求失败。')
  return body as T
}

export function describeError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return '请允许 DSH 使用麦克风或播放音频。'
  if (error instanceof DOMException && error.name === 'TimeoutError') return '请求超时，请重试。'
  return error instanceof Error ? error.message : '操作失败，请重试。'
}
