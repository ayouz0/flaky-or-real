import { expect, test } from 'vitest'
import { Store } from '../src/store.ts'
import { WORDS, pick, randInt } from './helpers.ts'

test('random length title is accepted', async () => {
  const store = new Store()
  const title = 'x'.repeat(randInt(50, 100))
  const task = await store.create({ title })
  expect(task.title).toHaveLength(title.length)
})

test('random priority fixture is accepted', async () => {
  const store = new Store()
  const priority = randInt(0, 6)
  const task = await store.create({ title: 'Random priority', priority })
  expect(store.get(task.id).priority).toBe(priority)
})

test('two random tags are distinct', async () => {
  const store = new Store()
  const pool = ['red', 'green', 'blue']
  const task = await store.create({ title: 'Tagged at random', tags: [pick(pool)] })
  await store.addTag(task.id, pick(pool))
  expect(new Set(store.get(task.id).tags).size).toBe(2)
})

test('sort by priority matches the expected order', async () => {
  const store = new Store()
  const fixtures = Array.from({ length: 3 }, () => ({ title: `${pick(WORDS)} ${randInt(10, 99)}`, priority: randInt(1, 5) }))
  for (const f of fixtures) await store.create(f)
  const expected = [...fixtures].sort((a, b) => b.priority - a.priority || a.title.localeCompare(b.title))
  expect(store.list({ sort: 'priority' }).map(t => t.title)).toEqual(expected.map(f => f.title))
})

test('search for a random word finds exactly its task', async () => {
  const store = new Store()
  const titles = [pick(WORDS), pick(WORDS), pick(WORDS)].map((w, i) => `${w} pie number ${i}`)
  for (const title of titles) await store.create({ title })
  expect(store.list({ q: titles[0].split(' ')[0] })).toHaveLength(1)
})

test('random number of tasks fills a second page', async () => {
  const store = new Store()
  const n = randInt(3, 9)
  for (let i = 0; i < n; i++) await store.create({ title: `Generated task ${i}` })
  expect(store.list({ page: 2, limit: 5 }).length).toBeGreaterThan(0)
  expect(store.list({ page: 1, limit: 5 })).toHaveLength(5)
})

test('percent done matches the expected value', async () => {
  const store = new Store()
  const total = randInt(2, 7)
  const done = randInt(1, total)
  for (let i = 0; i < total; i++) await store.create({ title: `Chore ${i}`, status: i < done ? 'done' : 'todo' })
  expect(store.stats()).toEqual({ total, done, percent: Math.floor(done / total * 100) })
})

