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

