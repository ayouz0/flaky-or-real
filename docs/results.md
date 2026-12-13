## all-fail samples (failed 3 runs out of 3)

The rule calls all of these `real`. The question is whether the model can pick out the flaky ones.

| | samples | tests | flaky share | ROC AUC | precision of "probably flaky" | flaky ones caught | flagged |
|---|---|---|---|---|---|---|---|
| official test split | 138 | 9 | 33% | 0.66 | 67% | 17% | 12 |
| grouped 5-fold cv, all tests | 881 | 75 | 25% | 0.69 | 53% | 10% | 43 |

threshold 0.86, chosen on grouped cv of train+val for 80% precision.

## whole system on the official test split (all 184 samples)

| | accuracy |
|---|---|
| rule only | 75.0% |
| rule + "probably flaky" model | 77.2% |

## what the model looks at most (permutation importance, all-fail samples)

- `n_assert`: 0.139
- `distinct_errors`: 0.105
- `same_shape_values_move`: 0.095
- `diff_expected_moves`: 0.058
- `n_http5xx`: 0.040
- `n_timeout`: 0.031
