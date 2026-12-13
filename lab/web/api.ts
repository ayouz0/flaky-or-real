import type { Task } from '../src/store.ts'

export type Api = ReturnType<typeof createApi>

export function createApi(base = '', timeoutMs = 5000) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response
    try {
      res = await fetch(base + path, { method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
    } catch (e: any) {
      throw new Error(`${method} ${path} failed: ${e.cause?.code ?? e.name}`)
    }
    const data: any = await res.json()
    if (!res.ok) throw new Error(`${method} ${path} returned ${res.status}: ${data.error}`)
    return data
  }
  return {
    list: (query = '') => call<Task[]>('GET', `/api/tasks${query}`),
    get: (id: number) => call<Task>('GET', `/api/tasks/${id}`),
    create: (task: Partial<Task>) => call<Task>('POST', '/api/tasks', task),
    update: (id: number, patch: Partial<Task>) => call<Task>('PATCH', `/api/tasks/${id}`, patch),
    remove: (id: number) => call<{ ok: boolean }>('DELETE', `/api/tasks/${id}`),
    vote: (id: number) => call<{ votes: number }>('POST', `/api/tasks/${id}/vote`),
    stats: () => call<{ total: number; done: number; percent: number }>('GET', '/api/stats'),
  }
}
