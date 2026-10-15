import { createServer, type IncomingMessage } from 'node:http'
import { HttpError, Store } from './store.ts'

async function readJson(req: IncomingMessage) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 100_000) throw new HttpError(413, 'body too large')
  }
  try { return JSON.parse(body || '{}') } catch { throw new HttpError(400, 'invalid JSON') }
}

export function createApp(store = new Store()) {
  return createServer(async (req, res) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const route = `${req.method} ${url.pathname.replace(/\d+/, ':id')}`
      const id = Number(url.pathname.match(/\d+/)?.[0])
      const p = url.searchParams
      if (route === 'GET /api/tasks') {
        return send(200, store.list({ status: p.get('status') ?? undefined, tag: p.get('tag') ?? undefined, q: p.get('q') ?? undefined, sort: p.get('sort') ?? undefined, page: Number(p.get('page') ?? 1), limit: Number(p.get('limit') ?? 50) }))
      }
      if (route === 'POST /api/tasks') return send(201, await store.create(await readJson(req)))
      if (route === 'GET /api/tasks/:id') return send(200, store.get(id))
      if (route === 'PATCH /api/tasks/:id') return send(200, await store.update(id, await readJson(req)))
      if (route === 'DELETE /api/tasks/:id') return send(200, await store.remove(id).then(() => ({ ok: true })))
      if (route === 'POST /api/tasks/:id/vote') return send(200, { votes: await store.vote(id) })
      if (route === 'GET /api/stats') return send(200, store.stats())
      send(404, { error: 'no such route' })
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.message })
      send(500, { error: 'internal error' })
    }
  })
}
