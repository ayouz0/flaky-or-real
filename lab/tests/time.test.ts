import { expect, test } from 'vitest'
import { RateLimiter, age, issueToken, verifyToken } from '../src/auth.ts'
import { Store, sleep } from '../src/store.ts'

test.each([450, 600, 750])('a fresh token with a %ims lifetime is valid', ttl => {
  const token = issueToken('ada', ttl)
  expect(verifyToken(token)).toBe('ada')
})

test('a one second token survives a short wait', async () => {
  const token = issueToken('grace', 1000)
  await sleep(300)
  expect(verifyToken(token)).toBe('grace')
})

test('tokens for different users decode to their owner', async () => {
  const tokens = ['linus', 'margaret'].map(user => issueToken(user, 900))
  await sleep(150)
  expect(tokens.map(verifyToken)).toEqual(['linus', 'margaret'])
})

test.each([[3, 100, 15], [5, 200, 15]])('limiter allows %i calls per %ims window then blocks', async (max, windowMs, gapMs) => {
  const limiter = new RateLimiter(max, windowMs)
  for (let i = 0; i < max; i++) {
    expect(limiter.allow('ada')).toBe(true)
    await sleep(gapMs)
  }
  expect(limiter.allow('ada')).toBe(false)
})

test('limiter counts users separately', async () => {
  const limiter = new RateLimiter(1, 100)
  expect(limiter.allow('ada')).toBe(true)
  await sleep(30)
  expect(limiter.allow('grace')).toBe(true)
  expect(limiter.allow('ada')).toBe(false)
})

test('limiter resets in the next window', async () => {
  const limiter = new RateLimiter(2, 250)
  limiter.allow('ada')
  limiter.allow('ada')
  await sleep(140)
  expect(limiter.allow('ada')).toBe(true)
})

test.each([[300, 'just now'], [1500, '1s ago'], [1300, '1s ago']])('age of a task created %ims ago is %s', (ms, label) => {
  expect(age(Date.now() - ms)).toBe(label)
})

test('age shows minutes for old tasks', () => {
  expect(age(Date.now() - 119_600)).toBe('1m ago')
})

test('a new task is just now after a short wait', async () => {
  const store = new Store()
  const task = await store.create({ title: 'Fresh task' })
  await sleep(250)
  expect(age(task.createdAt)).toBe('just now')
})

test('tasks created close together share a timestamp second', async () => {
  const store = new Store()
  const a = await store.create({ title: 'First in batch' })
  await sleep(200)
  const b = await store.create({ title: 'Second in batch' })
  expect(Math.floor(b.createdAt / 1000)).toBe(Math.floor(a.createdAt / 1000))
})

test('task created this second has the current seconds field', async () => {
  const store = new Store()
  const task = await store.create({ title: 'Clock check' })
  await store.update(task.id, { status: 'doing' })
  await sleep(250)
  expect(new Date(store.get(task.id).createdAt).getSeconds()).toBe(new Date().getSeconds())
})
