const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

// Demo tokens: not signed, do not reuse for real authentication.
export function issueToken(user: string, ttlMs: number): string {
  return encode({ user, exp: Math.floor((Date.now() + ttlMs) / 1000) })
}

export function verifyToken(token: string): string {
  const { user, exp } = JSON.parse(Buffer.from(token, 'base64url').toString())
  if (Date.now() / 1000 >= exp) throw new Error('token expired')
  return user
}

// Fixed windows aligned to the clock.
export class RateLimiter {
  max: number
  windowMs: number
  counts = new Map<string, number>()
  constructor(max: number, windowMs: number) { this.max = max; this.windowMs = windowMs }
  allow(user: string): boolean {
    const key = `${user}:${Math.floor(Date.now() / this.windowMs)}`
    const count = (this.counts.get(key) ?? 0) + 1
    this.counts.set(key, count)
    return count <= this.max
  }
}

export function age(createdAt: number): string {
  const seconds = Math.floor(Date.now() / 1000) - Math.floor(createdAt / 1000)
  if (seconds < 1) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  return `${Math.floor(seconds / 60)}m ago`
}
