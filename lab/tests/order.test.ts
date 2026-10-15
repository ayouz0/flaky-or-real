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

