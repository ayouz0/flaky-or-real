import { afterAll, beforeAll, expect, test } from 'vitest'
import { Store } from '../src/store.ts'
import { createApi } from '../web/api.ts'
import { startApp } from './helpers.ts'

// One store and one server for the whole file: state leaks between tests, and the order is shuffled.
const store = new Store()
let app: Awaited<ReturnType<typeof startApp>>
let api: ReturnType<typeof createApi>
beforeAll(async () => { app = await startApp(store); api = createApi(app.base) })
afterAll(() => app.close())

let token: { id: number } | undefined

test('creates the welcome task', async () => {
  const task = await store.create({ title: 'Welcome aboard' })
  expect(store.list({ q: 'welcome' })).toHaveLength(1)
  token = { id: task.id }
})

test('welcome task can be marked done', async () => {
  expect(token).toBeDefined()
  const done = await store.update(token!.id, { status: 'done' })
  expect(done.status).toBe('done')
})

test('first grocery task is the only one', async () => {
  await store.create({ title: 'Buy groceries' })
  expect(store.list({ q: 'groceries' }).map(t => t.title)).toEqual(['Buy groceries'])
})

test('second grocery task is the only one', async () => {
  await store.create({ title: 'Buy more groceries' })
  expect(store.list({ q: 'groceries' })).toHaveLength(1)
})

test('nothing is tagged urgent yet', async () => {
  expect(store.list({ tag: 'urgent' })).toEqual([])
  const task = await store.create({ title: 'Calm task', tags: ['later'] })
  expect(store.get(task.id).tags).toEqual(['later'])
})

test('urgent tag filters tasks', async () => {
  await store.create({ title: 'Fix the outage', tags: ['urgent'] })
  expect(store.list({ tag: 'urgent' })).toHaveLength(1)
})

test('top voted task is the newest idea', async () => {
  const task = await store.create({ title: 'Newest idea' })
  await store.vote(task.id)
  expect(store.list({ sort: 'votes' })[0].title).toBe('Newest idea')
})

test('a popular idea gets two votes', async () => {
  const task = await store.create({ title: 'Popular idea' })
  await store.vote(task.id)
  await store.vote(task.id)
  expect(store.get(task.id).votes).toBe(2)
})

test('highest priority task comes first', async () => {
  await store.create({ title: 'Important meeting', priority: 4 })
  expect(store.list({ sort: 'priority' })[0].title).toBe('Important meeting')
})

test('critical bug outranks everything', async () => {
  await store.create({ title: 'Critical bug', priority: 5 })
  expect(store.list({ sort: 'priority' })[0].priority).toBe(5)
})

test('stats start with nothing done', async () => {
  await store.create({ title: 'Stats probe' })
  expect(store.stats().done).toBe(0)
})

test('api lists exactly one zebra task', async () => {
  await api.create({ title: 'Zebra crossing repaint' })
  expect(await api.list('?q=zebra')).toHaveLength(1)
})

test('api renames the zebra task', async () => {
  const [zebra] = await api.list('?q=zebra')
  expect(zebra).toBeDefined()
  expect((await api.update(zebra.id, { title: 'Zebra crossing done' })).title).toBe('Zebra crossing done')
})
