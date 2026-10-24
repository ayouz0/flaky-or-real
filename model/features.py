# reads one sample ("test: ...\nrun 1: FAIL\n<error>\nrun 2: PASS ...") and pulls out the
# things a human looks at when deciding "flaky or broken":
#   - did it ever pass
#   - is it the SAME error every time, or a different one each run
#   - what kind of error (timeout, connection reset, 503, an assertion...)
import re

RUN = re.compile(r"^run (\d+): (PASS|FAIL)$", re.M)
NUM = re.compile(r"\d+(\.\d+)?")


def parse(text: str):
    """-> (test name, [(passed, error text), ...])"""
    head, *_ = text.split("\n", 1)
    test = head.removeprefix("test: ")
    marks = list(RUN.finditer(text))
    runs = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        runs.append((m.group(2) == "PASS", text[m.end():end].strip()))
    return test, runs


def first_line(err: str) -> str:
    return err.split("\n", 1)[0]


ERR_KINDS = {
    "timeout": re.compile(r"timeout|timed out|TimeoutError|aborted", re.I),
    "reset": re.compile(r"ECONNRESET|socket hang up|ECONNREFUSED|fetch failed|other side closed", re.I),
    "http5xx": re.compile(r"\b50[0-9]\b"),
    "assert": re.compile(r"AssertionError|expected .* to ", re.I),
    "undefined": re.compile(r"undefined|null|TypeError", re.I),
}


DIFF = re.compile(r"expected (.+?) to (?:deeply )?(?:equal|be|match|strictly equal) (.+)$")


def diff_features(firsts: list[str]) -> list[float]:
    """looks INSIDE "expected A to equal B": how A and B differ says a lot.
    a flaky failure is usually noise (42 vs 43 from rounding, "Tart" vs "tart" from a tie in a sort),
    a real bug is usually systematic (an empty list, a count that is always one too many)."""
    pairs = [m.groups() for m in (DIFF.search(f) for f in firsts) if m]
    if not pairs:
        return [0.0] * 7
    case_only = empty = 0
    deltas, same_delta = [], []
    for a, b in pairs:
        if a != b and a.lower() == b.lower():
            case_only += 1
        if a.strip() in ("[]", "{}", "''", '""', "0", "undefined", "null") and b.strip() not in ("[]", "{}"):
            empty += 1
        na, nb = [float(x.group()) for x in NUM.finditer(a)], [float(x.group()) for x in NUM.finditer(b)]
        d = [x - y for x, y in zip(na, nb) if x != y]
        deltas += d
        same_delta.append(tuple(i for i, (x, y) in enumerate(zip(na, nb)) if x != y))
    n = len(pairs)
    return [
        case_only / n,
        empty / n,
        float(bool(deltas) and all(abs(d) == 1 for d in deltas)),        # only ever off by one
        float(bool(deltas) and len(set(deltas)) == 1),                  # always the same delta
        float(len(set(same_delta)) == 1 and bool(same_delta[0])),        # always the same field is wrong
        min(len(deltas) / n, 5),
        float(len({b for _, b in pairs}) > 1),                           # the EXPECTED value changes run to run (random fixtures)
    ]

