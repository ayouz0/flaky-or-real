// Turns data/raw/<variant>/<run>.json (Vitest JSON reports) into labelled JSONL splits.
// Usage: node dataset/build.ts
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { BUGS } from './bugs.ts'

const ROOT = resolve(import.meta.dirname, '..')
const RAW = join(ROOT, 'data/raw')
const RUNS_PER_SAMPLE = 3
const MIN_RUNS = 20
const MIN_HEALTHY_PASS = 0.35
const MIN_FLAKY_PASSES = 3 // 1-2 passes in 20 is ambiguous: dropped
const CAP = { real: 6, flakyBug: 6, flakyHealthy: 40 } // distinct samples per (test, variant)
const TYPES: Record<string, string> = { timing: 'timing', race: 'race', order: 'order', network: 'network', random: 'randomness', time: 'time' }

// Seeded RNG so the build is reproducible.
let seed = 20261213
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const shuffle = <T>(xs: T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

// Keep the error line and the stack frames in the project; drop paths, ports, colours and columns.
export function normalise(message: string): string {
  return message
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/(file:\/\/)?\/[^\s()'"]*?\/work\/[^/\s]+\//g, '')
    .replace(/(127\.0\.0\.1|localhost):\d+/g, '$1:<port>')
    .split('\n')
    .filter(line => !/^\s+at /.test(line) || /\((src|web|tests)\/|at (src|web|tests)\//.test(line))
    .map(line => line.replace(/(\.ts:\d+):\d+/g, '$1').trimEnd())
    .slice(0, 6)
    .join('\n')
}

type Run = { pass: boolean; text: string }
const results = new Map<string, Map<string, Run[]>>() // test -> variant -> runs (in run order)
for (const variant of readdirSync(RAW)) {
  const files = readdirSync(join(RAW, variant)).filter(f => f.endsWith('.json')).sort((a, b) => parseInt(a) - parseInt(b))
  for (const file of files) {
    const report = JSON.parse(readFileSync(join(RAW, variant, file), 'utf8'))
    for (const suite of report.testResults) {
      for (const a of suite.assertionResults) {
        if (a.status !== 'passed' && a.status !== 'failed') continue
        const test = `${basename(suite.name)} > ${a.fullName}`
        if (!results.has(test)) results.set(test, new Map())
        const byVariant = results.get(test)!
        if (!byVariant.has(variant)) byVariant.set(variant, [])
        byVariant.get(variant)!.push({ pass: a.status === 'passed', text: a.status === 'passed' ? '' : normalise(a.failureMessages.join('\n')) })
      }
    }
  }
}

const render = (test: string, runs: Run[]) =>
  [`test: ${test}`, ...runs.map((r, i) => r.pass ? `run ${i + 1}: PASS` : `run ${i + 1}: FAIL\n${r.text}`)].join('\n')

type Sample = { text: string; label: 'flaky' | 'real'; type: string; test: string; variant: string; hard: boolean; passes: number; runs: number; healthy_pass_rate: number }

// Draw up to `cap` distinct texts, each from RUNS_PER_SAMPLE runs of one (test, variant), kept in run order.
function draw(runs: Run[], cap: number, accept: (picked: Run[]) => boolean): Run[][] {
  const out = new Map<string, Run[]>()
  for (let tries = 0; tries < 200 && out.size < cap; tries++) {
    const idx = shuffle(runs.map((_, i) => i)).slice(0, RUNS_PER_SAMPLE).sort((a, b) => a - b)
    const picked = idx.map(i => runs[i])
    if (accept(picked)) out.set(render('', picked), picked)
  }
  return [...out.values()]
}

const candidates: Sample[] = []
for (const [test, byVariant] of results) {
  const type = TYPES[test.split(/[-.]/)[0]]
  assert(type, `no flakiness type for ${test}`)
  const healthy = byVariant.get('healthy') ?? []
  const healthyRate = healthy.filter(r => r.pass).length / healthy.length
  for (const [variant, runs] of byVariant) {
    if (runs.length < MIN_RUNS) continue
    const passes = runs.filter(r => r.pass).length
    const base = { type, test, variant, passes, runs: runs.length, healthy_pass_rate: Math.round(healthyRate * 100) / 100 }
    const add = (label: Sample['label'], picked: Run[]) =>
      candidates.push({ text: render(test, picked), label, hard: picked.every(r => !r.pass), ...base })
    if (variant !== 'healthy' && passes === 0 && healthyRate >= MIN_HEALTHY_PASS) {
      for (const picked of draw(runs, CAP.real, () => true)) add('real', picked)
    } else if (passes >= MIN_FLAKY_PASSES && passes < runs.length) {
      const cap = variant === 'healthy' ? CAP.flakyHealthy : CAP.flakyBug
      for (const picked of draw(runs, Math.ceil(cap / 2), p => p.every(r => !r.pass))) add('flaky', picked)
      for (const picked of draw(runs, Math.floor(cap / 2), p => p.some(r => !r.pass) && p.some(r => r.pass))) add('flaky', picked)
    }
  }
}

// Exact duplicates go; a text seen under both labels is unlearnable, so it goes entirely.
const labelsByText = new Map<string, Set<string>>()
for (const s of candidates) (labelsByText.get(s.text) ?? labelsByText.set(s.text, new Set()).get(s.text)!).add(s.label)
const seen = new Set<string>()
const unique = candidates.filter(s => labelsByText.get(s.text)!.size === 1 && !seen.has(s.text) && seen.add(s.text))
const conflicts = [...labelsByText.values()].filter(l => l.size > 1).length

// Split by test and by bug: a sample is kept only when its test and its bug land in the same split.
const SPLITS = ['train', 'val', 'test'] as const
type Split = (typeof SPLITS)[number]
const SHARE: Record<Split, number> = { train: 0.7, val: 0.15, test: 0.15 }
// A test keeps min(real, flaky) samples per class, where real counts only bugs in the test's split and flaky counts
// healthy samples plus bugs in the test's split. Bugs cluster by area, so tests and bugs are assigned together:
// local search (move one test or bug at a time) on the number of kept samples, with a penalty for splits that
// fall below 90% of their share or below 8 tests; best of several random restarts.
const tests = [...new Set(unique.map(s => s.test))].sort()
const bugs = BUGS.map(b => b.name)
const count = new Map<string, { real: Map<string, number>; flaky: Map<string, number> }>()
for (const t of tests) count.set(t, { real: new Map(), flaky: new Map() })
for (const s of unique) { const m = count.get(s.test)![s.label]; m.set(s.variant, (m.get(s.variant) ?? 0) + 1) }
type Assignment = { tests: Map<string, Split>; bugs: Map<string, Split> }
const keptPerSplit = (a: Assignment) => {
  const n: Record<Split, number> = { train: 0, val: 0, test: 0 }, used: Record<Split, number> = { train: 0, val: 0, test: 0 }
  for (const [t, c] of count) {
    const split = a.tests.get(t)!
    let real = 0, flaky = 0
    for (const [v, k] of c.real) if (a.bugs.get(v) === split) real += k
    for (const [v, k] of c.flaky) if (v === 'healthy' || a.bugs.get(v) === split) flaky += k
    n[split] += Math.min(real, flaky)
    if (Math.min(real, flaky) > 0) used[split]++
  }
  return { n, used }
}
const objective = (a: Assignment) => {
  const { n, used } = keptPerSplit(a), total = n.train + n.val + n.test
  return total - SPLITS.reduce((sum, s) => sum + 3 * Math.max(0, 0.9 * SHARE[s] * total - n[s]) + 20 * Math.max(0, 8 - used[s]), 0)
}
const randomSplits = (names: string[]) => new Map(shuffle(names).map((n, i, all) => [n, SPLITS[i < all.length * 0.7 ? 0 : i < all.length * 0.85 ? 1 : 2]]))
let best: Assignment | undefined, bestScore = -Infinity
for (let restart = 0; restart < 30; restart++) {
  const a: Assignment = { tests: randomSplits(tests), bugs: randomSplits(bugs) }
  let score = objective(a)
  for (let improved = true; improved;) {
    improved = false
    for (const [map, names] of [[a.tests, tests], [a.bugs, bugs]] as const) {
      for (const name of shuffle(names)) {
        const was = map.get(name)!
        for (const split of SPLITS) {
          if (split === map.get(name)) continue
          const prev = map.get(name)!
          map.set(name, split)
          const next = objective(a)
          if (next > score) { score = next; improved = true } else map.set(name, prev)
        }
        if (map.get(name) !== was) improved = true
      }
    }
  }
  if (score > bestScore) { best = a; bestScore = score }
}
const testSplit = best!.tests, bugSplit = best!.bugs
const splitOf = (s: Sample) => {
  const split = testSplit.get(s.test)!
  return s.variant === 'healthy' || bugSplit.get(s.variant) === split ? split : undefined
}

// Balance flaky and real within each test, so the test name carries no information.
// Real samples are spread across bugs; flaky samples are half all-fail ("hard") where possible.
const roundRobin = (xs: Sample[], n: number) => {
  const groups = [...Map.groupBy(shuffle(xs), s => s.variant).values()]
  const out: Sample[] = []
  for (let i = 0; out.length < n; i++) for (const g of groups) if (g[i] && out.length < n) out.push(g[i])
  return out
}
const out: Record<Split, Sample[]> = { train: [], val: [], test: [] }
for (const [test, split] of testSplit) {
  const mine = unique.filter(s => s.test === test && splitOf(s) === split)
  const real = mine.filter(s => s.label === 'real')
  const hard = mine.filter(s => s.label === 'flaky' && s.hard)
  const easy = mine.filter(s => s.label === 'flaky' && !s.hard)
  const n = Math.min(real.length, hard.length + easy.length)
  const nHard = Math.min(hard.length, Math.max(Math.ceil(n / 2), n - easy.length))
  out[split].push(...roundRobin(real, n), ...roundRobin(hard, nHard), ...roundRobin(easy, n - nHard))
}
for (const split of SPLITS) out[split] = shuffle(out[split])

// Checks: class balance, no overlap between splits, no duplicates, no label leaks.
const all = SPLITS.flatMap(s => out[s])
for (const split of SPLITS) {
  const real = out[split].filter(s => s.label === 'real').length
  assert.equal(real * 2, out[split].length, `${split} is not balanced`)
  for (const test of new Set(out[split].map(s => s.test))) {
    const xs = out[split].filter(s => s.test === test)
    assert.equal(xs.filter(s => s.label === 'real').length * 2, xs.length, `${test} is not balanced`)
  }
}
for (const key of ['test', 'variant'] as const) {
  const owner = new Map<string, Split>()
  for (const split of SPLITS) for (const s of out[split]) {
    if (key === 'variant' && s.variant === 'healthy') continue
    assert.equal(owner.get(s[key]) ?? split, split, `${key} ${s[key]} is in two splits`)
    owner.set(s[key], split)
  }
}
assert.equal(new Set(all.map(s => s.text)).size, all.length, 'duplicate texts')
const bugNames = new RegExp(`\\b(${['healthy', ...BUGS.map(b => b.name)].join('|')})\\b`)
for (const s of all) {
  assert(!bugNames.test(s.text), `variant name leaked: ${s.text}`)
  assert(!/\/home\/|work\/|file:\/\/|\x1b|:\d{4,5}\b/.test(s.text), `unnormalised text: ${s.text}`)
  assert.equal(s.label === 'real', s.variant !== 'healthy' && s.passes === 0)
  if (s.label === 'real') assert(s.hard)
}

for (const split of SPLITS) writeFileSync(join(ROOT, 'data', `${split}.jsonl`), out[split].map(s => JSON.stringify(s)).join('\n') + '\n')

// Report, including how far the shortcut "any pass means flaky" gets.
const pct = (a: number, b: number) => `${(100 * a / b).toFixed(1)}%`
const lines = [`candidates ${candidates.length}, conflicting texts dropped ${conflicts}, unique ${unique.length}`]
for (const split of SPLITS) {
  const xs = out[split]
  const flaky = xs.filter(s => s.label === 'flaky')
  const hard = flaky.filter(s => s.hard).length
  const rule = xs.filter(s => (s.text.includes(': PASS') ? 'flaky' : 'real') === s.label).length
  lines.push(`${split}: ${xs.length} samples (${xs.length / 2} per class), ${new Set(xs.map(s => s.test)).size} tests, ${new Set(xs.filter(s => s.variant !== 'healthy').map(s => s.variant)).size} bugs, hard flaky ${pct(hard, flaky.length)}, any-pass rule accuracy ${pct(rule, xs.length)}`)
}
const byType = Map.groupBy(all, s => s.type)
lines.push('by type: ' + [...byType].map(([t, xs]) => `${t} ${xs.length}`).join(', '))
console.log(lines.join('\n'))
writeFileSync(join(ROOT, 'data/stats.txt'), lines.join('\n') + '\n')
