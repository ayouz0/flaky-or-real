import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Store, sleep } from '../src/store.ts'
import { createApi } from '../web/api.ts'
import { startApp } from './helpers.ts'

describe('store events', () => {
  test.each([10, 14, 18])('create publishes an event within %ims', async ms => {
    const store = new Store()
    const task = await store.create({ title: '  Write the report  ' })
    expect(task.title).toBe('Write the report')
    await sleep(ms)
    expect(store.events).toContain(`created:${task.id}`)
    expect(task.priority).toBe(3)
  })

  test('create with explicit fields publishes an event', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Plan sprint', priority: 5, status: 'doing' })
    await sleep(12)
    expect(store.events).toEqual([`created:${task.id}`])
    expect(store.get(task.id)).toMatchObject({ priority: 5, status: 'doing', votes: 0 })
  })

  test.each([8, 16])('update publishes an event within %ims', async ms => {
    const store = new Store()
    const task = await store.create({ title: 'Review pull request' })
    const updated = await store.update(task.id, { status: 'done' })
    expect(updated.status).toBe('done')
    await sleep(ms)
    expect(store.events).toContain(`updated:${task.id}`)
  })

  test('remove publishes an event and forgets the task', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Old task to remove' })
    await store.remove(task.id)
    expect(() => store.get(task.id)).toThrow(`task ${task.id} not found`)
    await sleep(15)
    expect(store.events).toContain(`removed:${task.id}`)
  })

  test('events arrive in the order they happened', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Ordered events' })
    await store.update(task.id, { priority: 4 })
    await sleep(30)
    expect(store.events).toEqual([`created:${task.id}`, `updated:${task.id}`])
  })

  test('thirty-two sequential updates finish in time', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Many edits' })
    for (let i = 1; i <= 32; i++) await store.update(task.id, { title: `Edit number ${i}` })
    expect(store.get(task.id).title).toBe('Edit number 32')
    expect(store.list({ q: 'edit' })).toHaveLength(1)
  })
})

describe('http timing', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  let api: ReturnType<typeof createApi>
  beforeAll(async () => { app = await startApp(); api = createApi(app.base) })
  afterAll(() => app.close())

  test.each([14, 20])('a vote sent without waiting lands within %ims', async ms => {
    const task = await api.create({ title: 'Vote for lunch place' })
    void api.vote(task.id).catch(() => {})
    await sleep(ms)
    expect((await api.get(task.id)).votes).toBe(1)
  })

  test('a status change sent without waiting shows in stats', async () => {
    const before = await api.stats()
    const task = await api.create({ title: 'Ship the release' })
    void api.update(task.id, { status: 'done' }).catch(() => {})
    await sleep(14)
    const after = await api.stats()
    expect(after.total).toBe(before.total + 1)
    expect(after.done).toBe(before.done + 1)
  })

  test('twenty-four sequential votes finish in time', async () => {
    const task = await api.create({ title: 'Popular idea' })
    let last = 0
    for (let i = 0; i < 24; i++) last = (await api.vote(task.id)).votes
    expect(last).toBe(24)
    const top = await api.list('?sort=votes&limit=1')
    expect(top[0].id).toBe(task.id)
  })
})
