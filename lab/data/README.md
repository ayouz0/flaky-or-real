# Flaky vs. real test failures

Labelled samples for training a small text classifier that reads **several runs of one failing test**
and says whether the failure is `flaky` (the code is fine) or `real` (the code is broken).

Files: `train.jsonl`, `val.jsonl`, `test.jsonl` (one JSON object per line) and `stats.txt` (counts from the last build).

## A sample

```json
{"text": "test: race.test.ts > concurrent store writes 3 concurrent votes are all counted\nrun 1: FAIL\nAssertionError: expected 2 to be 3 // Object.is equality\n    at tests/race.test.ts:11\nrun 2: PASS\nrun 3: FAIL\n...",
 "label": "flaky", "type": "race", "test": "race.test.ts > ...", "variant": "healthy",
 "hard": false, "passes": 15, "runs": 40, "healthy_pass_rate": 0.38}
```

- `text` is the model input: the test name and 3 runs in order, each `PASS` or `FAIL` with the error and its project stack frames.
- `label` is the target: `flaky` or `real`.
- Everything else is metadata. **Do not feed it to the model.**
  - `type` is the flakiness mechanism of the test: timing, race, order, network, randomness or time.
  - `variant` is `healthy` or the name of the injected bug (see `dataset/bugs.ts`).
  - `hard` is true when all 3 runs failed.
  - `passes` and `runs` count the passing runs and all runs of this test on this variant; the label comes from them.
  - `healthy_pass_rate` is how often the test passes on healthy code.

## How it was made

1. **App.** A small TypeScript task app: an HTTP API (`src/`) and a DOM frontend (`web/`).
2. **Tests.** 96 Vitest tests (`tests/`). Most are flaky on healthy code through real mechanisms, not `Math.random() < 0.5`:
   - timing: fixed sleeps that are sometimes shorter than background work, sequential work near the 400 ms timeout
   - race: concurrent votes, tags and updates with read-wait-write storage
   - order: shared state between tests run in shuffled order
   - network: a local proxy that randomly resets connections, delays or answers 503. **This is simulated.**
   - randomness: random fixtures with ties, collisions and out-of-range values
   - time: second boundaries, clock-aligned rate-limit windows, token expiry rounding
3. **Bugs.** 90 single-line bugs (`dataset/bugs.ts`), each applied to its own copy of the app. Line counts are unchanged, so stack-trace
   line numbers do not reveal the variant. Several bugs are made to look like flakiness: a route that never responds, a dropped socket,
   a constant 503, lost or slow events, a 1 ms client timeout, a slow disk.
4. **Collection.** `dataset/collect.ts` ran the suite 40 times on healthy code and 20 times on each bug (1,840 runs), as separate Vitest processes
   with the JSON reporter. Runs are the outer loop and variants (shuffled) the inner one, with a random 0-1 s pause before each run,
   so machine load and clock phase do not line up with the label.
5. **Labels**, per (test, variant):
   - `flaky`: at least 3 passes and at least 1 failure on identical code.
   - `real`: a bug variant, 0 passes in 20 runs, and the test passes at least 35% of the time on healthy code.
     The chance that an unaffected flaky test fails 20 times in a row is then at most 0.65^20, about 0.02%.
   - Anything else (1-2 passes, or never passing on healthy code) is dropped.
6. **Samples.** `dataset/build.ts` draws distinct 3-run windows: up to 6 per (test, bug) for `real`; for `flaky`, up to 40 per test on
   healthy code and 6 per (test, bug), half of them all-fail where possible.
7. **Cleaning.** Paths, ports, terminal colours, stack columns and framework stack frames are removed. Exact duplicates are removed,
   and any text that occurs under both labels is removed entirely.
8. **Splits.** Every test and every bug belongs to exactly one of train/val/test. A sample is kept only if its test and its bug are in
   the same split, so no test and no bug appears in two splits. Bugs cluster by area, so the assignment is a local search that keeps as
   many samples as possible while holding each split near 70/15/15 and at 8+ tests. Flaky and real are balanced **within each test** in each split, so the test
   name carries no information.
9. **Checks** at the end of `build.ts`: class balance overall and per test, no test or bug in two splits, no duplicate texts,
   no variant names, paths or ports in any text.

Rebuild: `npm ci`, `npm run collect` (about 1.5 hours), `npm run build-dataset`.

## Counts

1,320 samples, 660 per class (from `stats.txt`):

```
candidates 35245, conflicting texts dropped 128, unique 6922
train: 954 samples (477 per class), 55 tests, 52 bugs, hard flaky 28.3%, any-pass rule accuracy 85.8%
val: 182 samples (91 per class), 11 tests, 19 bugs, hard flaky 44.0%, any-pass rule accuracy 78.0%
test: 184 samples (92 per class), 9 tests, 19 bugs, hard flaky 50.0%, any-pass rule accuracy 75.0%
by type: network 558, randomness 150, race 212, timing 264, order 126, time 10
```

`time` tests contribute almost nothing: their bugs fail with the same text as their flaky failures (`token expired`,
`expected '2m ago' to be '1m ago'`), so those texts occur under both labels and are dropped.

## Shortcut baseline

"Any pass among the 3 runs means flaky, otherwise real" needs no model. Its accuracy is 75-86% on the splits above. It gets every
non-hard sample right and every hard flaky sample wrong, so a model is only useful if it beats it on the `hard` samples.
Report accuracy on `hard == true` separately.

## Limits

- Some all-fail samples cannot be told apart: a lost event bug and a slow event look the same as a short sleep. 100% is not expected.
- One small app, one framework, one machine. The network faults are simulated by a proxy, not a real network.
- Real failures come from injected single-line bugs, not from real regressions. Their messages are often identical across runs,
  while flaky ones vary more; a model may partly learn "identical runs means real".
- Flaky labels come from the healthy code and from bugs that do not break the test. A bug can change a test's pass rate without
  breaking it; such samples are still `flaky` (passes and fails on identical code).
