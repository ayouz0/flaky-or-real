# trains the "it failed 3 runs out of 3, is it still flaky?" model and writes:
#   model/model.pkl, docs/results.md, docs/ranking.png
#
#   python model/train.py
#
# if a test passed even once on the same code, it's flaky, that's how the labels are
# defined, no model needed. the model only looks at the all-fail cases, and only says
# "probably flaky" when it's confident enough, otherwise the answer stays "real".
#
# two ways to score it, both reported:
#   - the official test split (9 tests the model never saw). honest but tiny.
#   - grouped cross validation over all 75 tests: 5 folds, a test is never in train and
#     eval at the same time. more tests, so a more stable number.
import json
import pickle
import sys
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import precision_recall_curve, roc_auc_score
from sklearn.model_selection import GroupKFold

sys.path.insert(0, str(Path(__file__).parent))
from features import NUMERIC_NAMES, numeric, rule  # noqa: E402

ROOT = Path(__file__).parent.parent
DATA = ROOT / "lab" / "data"
TARGET_PRECISION = 0.8   # when we say "probably flaky", be right at least 80% of the time


def load(*splits):
    rows = [json.loads(l) for s in splits for l in open(DATA / f"{s}.jsonl")]
    return [r for r in rows if r["hard"]]


def matrix(rows):
    return np.array([numeric(r["text"]) for r in rows]), np.array([r["label"] == "flaky" for r in rows]), [r["test"] for r in rows]


def make():
    # small and shallow on purpose: ~900 samples from 75 tests, anything bigger memorises the suite
    return HistGradientBoostingClassifier(max_depth=3, max_iter=200, learning_rate=0.05,
                                          class_weight="balanced", random_state=0)


def cv_scores(X, y, groups):
    out = np.zeros(len(y))
    for a, b in GroupKFold(n_splits=5).split(X, y, groups):
        out[b] = make().fit(X[a], y[a]).predict_proba(X[b])[:, 1]
    return out


def threshold_for(y, p, target):
    prec, rec, th = precision_recall_curve(y, p)
    ok = [(r, t) for pr, r, t in zip(prec[:-1], rec[:-1], th) if pr >= target]
    return max(ok)[1] if ok else 1.0   # the threshold with the best recall that still hits the target


def at(y, p, t):
    flagged = p >= t
    return (y[flagged].mean() if flagged.any() else float("nan"), flagged[y].mean() if y.any() else float("nan"), int(flagged.sum()))


