import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { Store } from '../src/store.ts'
import { createApi } from '../web/api.ts'
import { startApp } from './helpers.ts'

describe('concurrent store writes', () => {
  test.each([2, 3])('%i concurrent votes are all counted', async n => {
    const store = new Store()
    const task = await store.create({ title: 'Team offsite location' })
    const results = await Promise.all(Array.from({ length: n }, () => store.vote(task.id)))
    expect(results).toHaveLength(n)
    expect(store.get(task.id).votes).toBe(n)
  })

  test('votes on two tasks at once stay separate', async () => {
    const store = new Store()
    const a = await store.create({ title: 'First proposal' })
    const b = await store.create({ title: 'Second proposal' })
    await Promise.all([store.vote(a.id), store.vote(b.id), store.vote(a.id)])
    expect(store.list({ sort: 'votes' }).map(t => t.votes)).toEqual([2, 1])
  })

  test('concurrent tags are all kept', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Label this ticket' })
    await Promise.all([store.addTag(task.id, 'bug'), store.addTag(task.id, 'urgent')])
    expect(store.get(task.id).tags.sort()).toEqual(['bug', 'urgent'])
    expect(store.list({ tag: 'urgent' })).toHaveLength(1)
  })

  test('tag added while voting keeps both changes', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Mixed edits', tags: ['backend'] })
    await Promise.all([store.addTag(task.id, 'review'), store.vote(task.id), store.addTag(task.id, 'docs')])
    const saved = store.get(task.id)
    expect(saved.votes).toBe(1)
    expect(saved.tags).toHaveLength(3)
  })

  test('the last update issued wins', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Priority debate' })
    await Promise.all([store.update(task.id, { priority: 2 }), store.update(task.id, { priority: 4 })])
    expect(store.get(task.id).priority).toBe(4)
    expect(store.list({ sort: 'priority' })[0].id).toBe(task.id)
  })

  test('status moves through doing to done', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Workflow steps' })
    await Promise.all([store.update(task.id, { status: 'doing' }), store.update(task.id, { status: 'done' })])
    expect(store.stats()).toEqual({ total: 1, done: 1, percent: 100 })
  })

  test('a vote racing a delete still succeeds', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Doomed task' })
    const [vote] = await Promise.allSettled([store.vote(task.id), store.remove(task.id)])
    expect(vote).toEqual({ status: 'fulfilled', value: 1 })
  })

  test('a rename racing a tag keeps both', async () => {
    const store = new Store()
    const task = await store.create({ title: 'Draft name' })
    await Promise.all([store.update(task.id, { title: 'Final name', tags: ['renamed'] }), store.addTag(task.id, 'named')])
    expect(store.get(task.id)).toMatchObject({ title: 'Final name', tags: ['renamed', 'named'] })
  })
})

describe('concurrent http requests', () => {
  let app: Awaited<ReturnType<typeof startApp>>
  let api: ReturnType<typeof createApi>
  beforeAll(async () => { app = await startApp(); api = createApi(app.base) })
  afterAll(() => app.close())

  test('two clients voting at once are both counted', async () => {
    const task = await api.create({ title: 'Conference talk idea' })
    await Promise.all([api.vote(task.id), api.vote(task.id)])
    expect((await api.get(task.id)).votes).toBe(2)
  })

  test('vote responses count up without repeats', async () => {
    const task = await api.create({ title: 'Count me in please' })
    const counts = (await Promise.all([api.vote(task.id), api.vote(task.id), api.vote(task.id)])).map(r => r.votes)
    expect(new Set(counts).size).toBe(3)
  })

  test('a patch and a vote at once both apply', async () => {
    const task = await api.create({ title: 'Patch and vote' })
    await Promise.all([api.update(task.id, { priority: 5 }), api.vote(task.id), api.vote(task.id)])
    expect(await api.get(task.id)).toMatchObject({ priority: 5, votes: 2 })
  })

  test('deleting while voting returns a clean error', async () => {
    const task = await api.create({ title: 'Delete during vote' })
    const [vote] = await Promise.allSettled([api.vote(task.id), api.remove(task.id)])
    if (vote.status === 'rejected') expect(vote.reason.message).toMatch(/returned 404/)
    await expect(api.get(task.id)).rejects.toThrow('returned 404')
  })
})
