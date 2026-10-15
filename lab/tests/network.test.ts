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

describe('slow responses', () => {
  const net = through({ delay: 0.25, delayMs: 250 })
  test('mark a task done', async () => {
    const task = await net.api.create({ title: 'Water the plants' })
    expect((await net.api.update(task.id, { status: 'done' })).status).toBe('done')
  })
  test('list sorted by priority', async () => {
    await net.api.create({ title: 'Low priority chore', priority: 1 })
    await net.api.create({ title: 'High priority chore', priority: 5 })
    const [first] = await net.api.list('?sort=priority&q=chore')
    expect(first.title).toBe('High priority chore')
  })
  test('rejects an empty title', async () => {
    await expect(net.api.create({ title: '   ' })).rejects.toThrow('returned 400: title is required')
  })
})

describe('mixed faults', () => {
  const net = through({ reset: 0.07, unavailable: 0.07, delay: 0.1, delayMs: 250 })
  test('create with tags', async () => {
    const task = await net.api.create({ title: 'Prepare slides', tags: ['work'] })
    expect(task.tags).toEqual(['work'])
    expect(await net.api.list('?tag=work')).toHaveLength(1)
  })
  test('rename a task', async () => {
    const task = await net.api.create({ title: 'Old title here' })
    const renamed = await net.api.update(task.id, { title: 'New title here' })
    expect(renamed.title).toBe('New title here')
  })
  test('paged listing', async () => {
    for (const title of ['Page item one', 'Page item two']) await net.api.create({ title })
    expect(await net.api.list('?q=page%20item&limit=1&page=2')).toHaveLength(1)
  })
  test('rejects a priority of seven', async () => {
    await expect(net.api.create({ title: 'Too important', priority: 7 })).rejects.toThrow('priority must be 1-5')
  })
})

describe('raw http through a flaky proxy', () => {
  let proxy: Awaited<ReturnType<typeof startProxy>>
  beforeAll(async () => { proxy = await startProxy(app.base, { reset: 0.2, unavailable: 0.2 }) })
  afterAll(() => proxy.close())
  test('POST returns 201 with a location-free JSON body', async () => {
    const res = await fetch(`${proxy.base}/api/tasks`, { method: 'POST', body: JSON.stringify({ title: 'Raw request' }) })
    expect(res.status).toBe(201)
    expect(res.headers.get('content-type')).toBe('application/json')
  })
  test('unknown route returns 404', async () => {
    const res = await fetch(`${proxy.base}/api/nothing`)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'no such route' })
  })
})
