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

test('sort by title matches the expected order', async () => {
  const store = new Store()
  const titles = Array.from({ length: 3 }, () => `${pick(['apple', 'pear', 'plum'])} ${pick(['Tart', 'tart'])}`)
  for (const title of titles) await store.create({ title })
  expect(store.list({ sort: 'title' }).map(t => t.title)).toEqual([...titles].sort())
})

test('random votes give a single leader', async () => {
  const store = new Store()
  const ids: number[] = []
  for (const title of ['Option alpha', 'Option beta', 'Option gamma']) ids.push((await store.create({ title })).id)
  for (const id of ids) for (let v = randInt(0, 2); v > 0; v--) await store.vote(id)
  const [first, second] = store.list({ sort: 'votes' })
  expect(first.votes).toBeGreaterThan(second.votes)
})

test('random statuses include something to do', async () => {
  const store = new Store()
  for (let i = 0; i < 3; i++) await store.create({ title: `Status sample ${i}`, status: pick(['todo', 'doing', 'done'] as const) })
  expect(store.list({ status: 'todo' }).length).toBeGreaterThan(0)
  expect(store.stats().total).toBe(3)
})

test('random title with case changes is found by search', async () => {
  const store = new Store()
  const word = pick(WORDS)
  const title = `Buy ${Math.random() < 0.5 ? word.toUpperCase() : word} today`
  await store.create({ title })
  expect(store.list({ q: word }).map(t => t.title)).toContain(`Buy ${word} today`)
})

test('random done task drops out of the todo filter', async () => {
  const store = new Store()
  const ids: number[] = []
  for (let i = 0; i < 3; i++) ids.push((await store.create({ title: `Filter sample ${i}` })).id)
  await store.update(pick(ids), { status: 'done' })
  await store.update(pick(ids), { status: 'done' })
  expect(store.list({ status: 'todo' })).toHaveLength(1)
  expect(store.list({ status: 'done' })).toHaveLength(2)
})
