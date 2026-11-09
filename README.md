# flaky-or-real

A test fails in CI. Is the code broken, or is the test just flaky? Everyone reruns it and
hopes. This repo is about answering that properly: a dataset of **1,320 labelled test
failures**, made by running a real test suite 1,840 times against healthy code and 90
planted bugs, plus a classifier and a CLI that reads your Vitest reports.

![scores](docs/ranking.png)

## Use it

Run the same suite a few times on the same commit, then:

```sh
pip install -r requirements.txt
python model/classify.py run1.json run2.json run3.json
```

```
real            random.test.ts > random title with case changes is found by search  failed 3/3, flaky score 25%
real            timing.test.ts > store events create publishes an event within 10ms  failed 3/3, flaky score 53%
real            timing.test.ts > store events remove publishes an event and forgets the task  failed 3/3, flaky score 53%
probably flaky  random.test.ts > random votes give a single leader  failed 3/3 but looks like noise (93%), rerun before debugging
flaky           network.test.ts > connection resets create then read back a task  passed 1/3 on the same code
flaky           network.test.ts > connection resets vote twice on a task  passed 2/3 on the same code
... (66 failing tests in total)
```

That's a real run of the `lab/` suite, 3 times, on **healthy** code, so every one of those
failures is flaky. Everything that passed at least once is handled by the rule. Of the 4
tests that failed 3 times out of 3, the model recognised 1 as noise and called the other 3
`real`: it's cautious by design (see the numbers below), a wrong "real" costs you a look,
a wrong "flaky" costs you a missed bug.

Exit code is 1 if anything looks real, so CI still goes red for actual bugs.

## The dataset (`lab/`)

`lab/` is a small TypeScript task app (HTTP API + DOM frontend) with 96 Vitest tests,
most of them flaky on purpose through **real** mechanisms, not `Math.random() < 0.5`:
sleeps shorter than background work, read-wait-write races, shared state between
shuffled tests, a local proxy that resets connections or answers 503, random fixtures
with ties, clock boundaries.

Then 90 one-line bugs, each applied to its own copy of the app, several of them made to
*look* flaky on purpose (a route that never answers, a dropped socket, a constant 503,
a 1 ms client timeout). The suite ran 40 times on healthy code and 20 times on each bug.

A failure is labelled:
- `flaky` if the same test passed at least 3 times AND failed at least once on identical code
- `real` if it never passed in 20 runs on a bug, while passing 35%+ of the time on healthy code

Every test and every bug lives in exactly one of train / val / test, so the model is
always scored on tests and bugs it has never seen. Full method, counts and limits:
[`lab/data/README.md`](lab/data/README.md). Rebuild it with `npm ci && npm run collect && npm run build-dataset` (about 1.5 h).

## The model, and the honest part

The obvious rule, "it passed once on the same code, so it's flaky", is already 75-86%
right and **perfect** on every sample where at least one run passed. A model is only
useful on the samples where all 3 runs failed. That's where the rule says `real`, and on
the test split it's wrong a third of the time.

So the model (`model/train.py`) only looks at all-fail cases, and only speaks up when it's
confident: past a threshold picked for 80% precision on grouped cross validation, it says
**probably flaky, rerun before debugging**. Otherwise the answer stays `real`.

It reads features a person would look at (`model/features.py`): is it the same error every
run, or the same *shape* with values moving (`expected 2 to be 3`, then `expected 1 to be 3`,
which smells like a race)? Is it a timeout, a reset, a 5xx, an assertion? And inside
`expected A to equal B`: does only the case differ (a tie in a sort), is A empty, is it
always the same field that's wrong (a systematic bug)?

Results on the all-fail samples ([`docs/results.md`](docs/results.md)):

| | tests | ROC AUC | precision of "probably flaky" | flaky caught |
|---|---|---|---|---|
| official test split | 9 | 0.66 | 67% | 17% |
| grouped 5-fold cv, all 75 tests | 75 | 0.69 | 53% | 10% |

Whole system on the test split: **75.0% → 77.2%** accuracy.

That's a small gain and I'm keeping it small on purpose. Things I tried that looked
better and weren't:

- **TF-IDF on the error text + logistic regression** hit 94.7% on the validation split
  and then **55.8%** on the test split, worse than always answering `real`. It had
  memorised the error messages of the tests it trained on.
- Picking models on that one validation split (11 tests) was the mistake: grouped
  cross validation (a test is never in train and eval at the same time) is what showed it.

What would actually move the number: more *different* tests. 75 tests from one app is the
real ceiling here, the model needs to see more ways of being flaky than one codebase has.

## Layout

```
lab/              the app, the flaky tests, the 90 bugs, the collector and the dataset
lab/data/         train / val / test jsonl + how they were made
model/features.py what the model looks at
model/train.py    training + evaluation, writes docs/results.md and docs/ranking.png
model/classify.py the cli
```
