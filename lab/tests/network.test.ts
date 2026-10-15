import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createApi } from '../web/api.ts'
import { startApp, startProxy, type NetProfile } from './helpers.ts'

// The network is simulated: a local proxy randomly resets, delays or rejects requests.
let app: Awaited<ReturnType<typeof startApp>>
beforeAll(async () => { app = await startApp() })
afterAll(() => app.close())

function through(profile: NetProfile, timeoutMs = 150) {
  let proxy: Awaited<ReturnType<typeof startProxy>>
  const ctx = { api: undefined as unknown as ReturnType<typeof createApi> }
  beforeAll(async () => { proxy = await startProxy(app.base, profile); ctx.api = createApi(proxy.base, timeoutMs) })
  afterAll(() => proxy.close())
  return ctx
}

describe('connection resets', () => {
  const net = through({ reset: 0.25 })
  test('create then read back a task', async () => {
    const task = await net.api.create({ title: 'Book flights' })
    expect(await net.api.get(task.id)).toMatchObject({ title: 'Book flights', status: 'todo' })
  })
  test('vote twice on a task', async () => {
    const task = await net.api.create({ title: 'Vote on venue' })
    await net.api.vote(task.id)
    expect((await net.api.vote(task.id)).votes).toBe(2)
  })
  test('delete a task', async () => {
    const task = await net.api.create({ title: 'Delete me later' })
    expect(await net.api.remove(task.id)).toEqual({ ok: true })
  })
})

describe('service unavailable', () => {
  const net = through({ unavailable: 0.3 })
  test('search finds a new task', async () => {
    await net.api.create({ title: 'Renew passport' })
    expect((await net.api.list('?q=passport')).map(t => t.title)).toEqual(['Renew passport'])
  })
  test('stats count a finished task', async () => {
    const task = await net.api.create({ title: 'Finish taxes', status: 'done' })
    expect(task.status).toBe('done')
    expect((await net.api.stats()).done).toBeGreaterThanOrEqual(1)
  })
  test('missing task gives 404', async () => {
    await expect(net.api.get(999)).rejects.toThrow('GET /api/tasks/999 returned 404: task 999 not found')
  })
})

