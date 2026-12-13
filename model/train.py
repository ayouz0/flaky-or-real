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


def main():
    train_rows, test_rows = load("train", "val"), load("test")
    Xtr, ytr, gtr = matrix(train_rows)
    Xte, yte, _ = matrix(test_rows)

    # pick the threshold on grouped cv of the training data only, never on test
    p_cv_train = cv_scores(Xtr, ytr, gtr)
    t = threshold_for(ytr, p_cv_train, TARGET_PRECISION)

    model = make().fit(Xtr, ytr)
    p_te = model.predict_proba(Xte)[:, 1]

    # cv over everything, for the "more tests" number
    all_rows = train_rows + test_rows
    Xall, yall, gall = matrix(all_rows)
    p_all = cv_scores(Xall, yall, gall)

    lines = ["## all-fail samples (failed 3 runs out of 3)\n",
             "The rule calls all of these `real`. The question is whether the model can pick out the flaky ones.\n",
             "| | samples | tests | flaky share | ROC AUC | precision of \"probably flaky\" | flaky ones caught | flagged |",
             "|---|---|---|---|---|---|---|---|"]
    for name, yy, pp, rows in [("official test split", yte, p_te, test_rows), ("grouped 5-fold cv, all tests", yall, p_all, all_rows)]:
        prec, rec, n = at(yy, pp, t)
        lines.append(f"| {name} | {len(yy)} | {len({r['test'] for r in rows})} | {yy.mean():.0%} | {roc_auc_score(yy, pp):.2f} | "
                     f"{prec:.0%} | {rec:.0%} | {n} |")
    lines.append(f"\nthreshold {t:.2f}, chosen on grouped cv of train+val for {TARGET_PRECISION:.0%} precision.")

    # whole-system accuracy on the official split, all samples
    full = [json.loads(l) for l in open(DATA / "test.jsonl")]
    y_full = np.array([r["label"] for r in full])
    base = np.array([rule(r["text"]) for r in full])
    p_full = model.predict_proba(np.array([numeric(r["text"]) for r in full]))[:, 1]
    sys_pred = np.where((base == "real") & (p_full >= t), "flaky", base)
    lines += ["\n## whole system on the official test split (all 184 samples)\n",
              "| | accuracy |", "|---|---|",
              f"| rule only | {(base == y_full).mean():.1%} |",
              f"| rule + \"probably flaky\" model | {(sys_pred == y_full).mean():.1%} |"]

    imp = sorted(zip(NUMERIC_NAMES, permutation_importance(model, Xall, yall)), key=lambda kv: -kv[1])[:6]
    lines += ["\n## what the model looks at most (permutation importance, all-fail samples)\n",
              *[f"- `{n}`: {v:.3f}" for n, v in imp]]

    report = "\n".join(lines)
    print(report)
    (ROOT / "docs").mkdir(exist_ok=True)
    (ROOT / "docs" / "results.md").write_text(report + "\n")
    plot(yall, p_all, yte, p_te, t)
    pickle.dump({"model": model, "threshold": t}, open(Path(__file__).parent / "model.pkl", "wb"))
    print("\nwrote model/model.pkl, docs/results.md, docs/ranking.png")


def permutation_importance(model, X, y, reps=5):
    from sklearn.inspection import permutation_importance as pi
    return pi(model, X, y, scoring="roc_auc", n_repeats=reps, random_state=0).importances_mean


def plot(yall, p_all, yte, p_te, t):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(8, 4), dpi=160)
    bins = np.linspace(0, 1, 21)
    ax.hist(p_all[~yall], bins, alpha=.75, label="real bug", color="#5b6b8a")
    ax.hist(p_all[yall], bins, alpha=.75, label="flaky", color="#c2562f")
    ax.axvline(t, color="black", lw=1, ls="--")
    ax.text(t + .01, ax.get_ylim()[1] * .9, "  \"probably flaky\" from here", fontsize=9)
    ax.set_xlabel("model's flaky score (grouped cv, every test unseen when scored)")
    ax.set_ylabel("all-fail samples")
    ax.set_title("failed 3 out of 3: how the model scores real bugs vs flaky tests")
    ax.legend(frameon=False)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(ROOT / "docs" / "ranking.png")


if __name__ == "__main__":
    main()
