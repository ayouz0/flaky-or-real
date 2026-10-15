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

