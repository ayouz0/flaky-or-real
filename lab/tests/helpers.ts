import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp } from '../src/server.ts'
import { Store, sleep } from '../src/store.ts'

export { sleep }
export const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]
export const randInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1))
export const WORDS = ['apple', 'banana', 'cherry', 'grape', 'lemon', 'mango', 'melon', 'peach', 'pear', 'plum'] as const

const listen = (server: Server) => new Promise<string>(r => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)))

export async function startApp(store = new Store()) {
  const server = createApp(store)
  const base = await listen(server)
  return { store, base, close: () => { server.closeAllConnections(); server.close() } }
}

// Flaky network, simulated: each request is reset, answered with 503, delayed, or forwarded.
export type NetProfile = { reset?: number; unavailable?: number; delay?: number; delayMs?: number }
export async function startProxy(target: string, profile: NetProfile) {
  const { reset = 0, unavailable = 0, delay = 0, delayMs = 300 } = profile
  const server = createServer(async (req, res) => {
    const r = Math.random()
    if (r < reset) return void req.socket.destroy()
    if (r < reset + unavailable) {
      res.writeHead(503, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: 'service unavailable' }))
    }
    if (r < reset + unavailable + delay) await sleep(delayMs)
    const up = request(target + req.url, { method: req.method, headers: req.headers }, upRes => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers)
      upRes.pipe(res)
    })
    up.on('error', () => req.socket.destroy())
    req.pipe(up)
  })
  const base = await listen(server)
  return { base, close: () => { server.closeAllConnections(); server.close() } }
}

// In-process client for UI tests, backed by a Store, with optional latency.
export function fakeApi(store = new Store(), latencyMs = 0) {
  const lag = () => sleep(Math.random() * latencyMs)
  return {
    store,
    list: async (query = '') => {
      const tasks = store.list({ q: new URLSearchParams(query).get('q') ?? undefined })
      await lag()
      return tasks
    },
    create: async (task: any) => { await lag(); return store.create(task) },
    update: async (id: number, patch: any) => store.update(id, patch),
    remove: async (id: number) => { await store.remove(id); return { ok: true } },
    vote: async (id: number) => ({ votes: await store.vote(id) }),
  }
}
