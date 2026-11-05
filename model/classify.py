# give it the vitest json reports of the same suite run a few times on the same commit,
# it tells you for every test that failed: flaky, probably flaky, or real.
#
#   npx vitest run --reporter=json --outputFile=run1.json   (x3)
#   python model/classify.py run1.json run2.json run3.json
#
# exit code 1 if at least one failure looks real, so CI can still go red on it.
import json
import pickle
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from features import numeric, rule  # noqa: E402,F401  (pickle needs features importable)

ANSI = re.compile(r"\x1b\[[0-9;]*m")
ABS_PATH = re.compile(r"(file://)?/[^\s()'\"]*?/(?=(src|web|tests)/)")
PORT = re.compile(r"(127\.0\.0\.1|localhost):\d+")
PROJECT_FRAME = re.compile(r"\((src|web|tests)/|at (src|web|tests)/")


def normalise(message: str) -> str:
    # same cleaning as lab/dataset/build.ts, or the model sees text it never trained on
    msg = PORT.sub(r"\1:<port>", ABS_PATH.sub("", ANSI.sub("", message)))
    lines = [l for l in msg.split("\n") if not re.match(r"^\s+at ", l) or PROJECT_FRAME.search(l)]
    return "\n".join(re.sub(r"(\.ts:\d+):\d+", r"\1", l).rstrip() for l in lines[:6])


def collect(reports):
    """-> {test name: [(passed, error), ...]} in run order"""
    runs = {}
    for rep in reports:
        for suite in rep["testResults"]:
            for a in suite["assertionResults"]:
                if a["status"] not in ("passed", "failed"):
                    continue
                name = f'{Path(suite["name"]).name} > {a["fullName"]}'
                ok = a["status"] == "passed"
                runs.setdefault(name, []).append((ok, "" if ok else normalise("\n".join(a["failureMessages"]))))
    return runs


def render(test, runs):
    return "\n".join([f"test: {test}"] + [f"run {i + 1}: PASS" if ok else f"run {i + 1}: FAIL\n{err}" for i, (ok, err) in enumerate(runs)])


def verdicts(reports, bundle):
    out = []
    for test, runs in collect(reports).items():
        if all(ok for ok, _ in runs):
            continue
        text = render(test, runs)
        if any(ok for ok, _ in runs):
            out.append((test, "flaky", f"passed {sum(ok for ok, _ in runs)}/{len(runs)} on the same code"))
            continue
        p = bundle["model"].predict_proba([numeric(text)])[0][1]
        if p >= bundle["threshold"]:
            out.append((test, "probably flaky", f"failed {len(runs)}/{len(runs)} but looks like noise ({p:.0%}), rerun before debugging"))
        else:
            out.append((test, "real", f"failed {len(runs)}/{len(runs)}, flaky score {p:.0%}"))
    return out


def main(paths):
    if len(paths) < 2:
        sys.exit("usage: classify.py run1.json run2.json [run3.json ...]  (the same suite, same commit)")
    bundle = pickle.load(open(Path(__file__).parent / "model.pkl", "rb"))
    reports = [json.load(open(p)) for p in paths]
    res = verdicts(reports, bundle)
    if not res:
        print("nothing failed")
        return 0
    width = max(len(t) for t, *_ in res)
    for test, v, why in sorted(res, key=lambda r: ["real", "probably flaky", "flaky"].index(r[1])):
        print(f"{v:15s} {test:{width}s}  {why}")
    return 1 if any(v == "real" for _, v, _ in res) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
