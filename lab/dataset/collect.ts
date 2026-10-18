// Runs the test suite many times on the healthy app and on each buggy copy.
// Usage: node dataset/collect.ts [runs=20] [only=variant,variant]
// Resumable: finished runs are kept in data/raw/<variant>/<run>.json and skipped.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BUGS } from './bugs.ts'

const ROOT = resolve(import.meta.dirname, '..')
const RUNS = Number(process.argv[2] ?? 20)
const only = process.argv[3]?.split(',')
const HEALTHY_RUNS = RUNS * 2 // more healthy runs: better pass-rate estimates and more flaky samples

const variants = [{ name: 'healthy', file: '', find: '', replace: '' }, ...BUGS].filter(v => !only || only.includes(v.name))

function prepare(v: (typeof variants)[number]) {
  const dir = join(ROOT, 'work', v.name)
  rmSync(dir, { recursive: true, force: true })
  for (const f of ['src', 'web', 'tests', 'vite.config.ts', 'package.json']) cpSync(join(ROOT, f), join(dir, f), { recursive: true })
  if (!v.file) return
  const path = join(dir, v.file)
  const before = readFileSync(path, 'utf8')
  const hits = before.split(v.find).length - 1
  if (hits !== 1) throw new Error(`${v.name}: "${v.find}" occurs ${hits} times in ${v.file}`)
  const after = before.replace(v.find, () => v.replace)
  if (after.split('\n').length !== before.split('\n').length) throw new Error(`${v.name}: line count changed`)
  writeFileSync(path, after)
}

for (const v of variants) prepare(v)

const vitest = join(ROOT, 'node_modules/vitest/vitest.mjs')
const shuffle = <T>(xs: T[]) => xs.map(x => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x)
// Runs outside, variants inside (shuffled), so machine load does not line up with the label.
for (let run = 0; run < HEALTHY_RUNS; run++) {
  for (const v of shuffle(variants)) {
    if (v.name !== 'healthy' && run >= RUNS) continue
    const out = join(ROOT, 'data/raw', v.name, `${run}.json`)
    if (existsSync(out)) continue
    mkdirSync(join(ROOT, 'data/raw', v.name), { recursive: true })
    const tmp = `${out}.tmp`
    await new Promise(r => setTimeout(r, Math.random() * 1000)) // random clock phase for the time tests
    const started = Date.now()
    spawnSync(process.execPath, [vitest, 'run', '--reporter=json', `--outputFile=${tmp}`], { cwd: join(ROOT, 'work', v.name), stdio: 'ignore', timeout: 180_000 })
    if (!existsSync(tmp)) { console.log(`run ${run} ${v.name}: no report, will retry next time`); continue }
    cpSync(tmp, out); rmSync(tmp)
    console.log(`run ${run} ${v.name}: ${Date.now() - started}ms`)
  }
}
