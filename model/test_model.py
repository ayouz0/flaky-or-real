import json
import pickle
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from classify import collect, normalise, render, verdicts  # noqa: E402
from features import numeric, parse, rule  # noqa: E402

DATA = Path(__file__).parent.parent / "lab" / "data"


def test_parse_and_rule():
    t = "test: a.test.ts > x\nrun 1: FAIL\nError: boom\n    at tests/a.test.ts:3\nrun 2: PASS\nrun 3: FAIL\nError: boom"
    name, runs = parse(t)
    assert name == "a.test.ts > x"
    assert [ok for ok, _ in runs] == [False, True, False]
    assert rule(t) == "flaky"
    assert rule(t.replace("run 2: PASS", "run 2: FAIL\nError: boom")) == "real"


def test_same_shape_values_move():
    t = "test: t\nrun 1: FAIL\nAssertionError: expected 2 to be 3\nrun 2: FAIL\nAssertionError: expected 1 to be 3\nrun 3: FAIL\nAssertionError: expected 2 to be 3"
    f = dict(zip(["passes", "fails", "distinct_errors", "same_error_every_time", "same_shape_values_move"], numeric(t)))
    assert f["fails"] == 3 and f["distinct_errors"] == 2 and f["same_shape_values_move"] == 1


def test_normalise_matches_the_dataset():
    raw = "\x1b[31mError: GET http://127.0.0.1:41237/api/tasks failed\x1b[39m\n    at call (/home/me/work/healthy/web/api.ts:11:9)\n    at node:internal/x:1:1"
    assert normalise(raw) == "Error: GET http://127.0.0.1:<port>/api/tasks failed\n    at call (web/api.ts:11)"


def test_rendered_text_looks_like_the_dataset():
    sample = json.loads(open(DATA / "train.jsonl").readline())["text"]
    name, runs = parse(sample)
    assert render(name, runs) == sample


def test_cli_end_to_end():
    def report(ok):
        return {"testResults": [{"name": "/x/tests/a.test.ts", "assertionResults": [
            {"fullName": "always", "status": "failed", "failureMessages": ["Error: route not found 404"]},
            {"fullName": "sometimes", "status": "passed" if ok else "failed", "failureMessages": [] if ok else ["Error: timeout"]},
            {"fullName": "fine", "status": "passed", "failureMessages": []},
        ]}]}
    bundle = pickle.load(open(Path(__file__).parent / "model.pkl", "rb"))
    res = {t: v for t, v, _ in verdicts([report(False), report(True), report(False)], bundle)}
    assert res["a.test.ts > sometimes"] == "flaky"
    assert res["a.test.ts > always"] in ("real", "probably flaky")
    assert "a.test.ts > fine" not in res
