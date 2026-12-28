---
name: fit-a-model
version: 1.0.1
description: Calibrate nested parameters from time series, check residuals and omitted conditions, and challenge the frozen choice on independent data.
triggers:
  - fit model parameters
  - compare sensor measurements
  - check calibration against held out data
  - identify uncertain parameters
tools:
  - inspect_assembly
  - save_assembly
  - run_experiment
  - inspect_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:design
---

# Fit a model

## When to use

Estimate uncertain constants in a saved nested system from authorized, numeric measurements. Keep structures fixed. Use search-architectures for replacements. Use verify-a-design for objectives other than residuals.

## Procedure

1. Request `inspect_assembly` on the exact source. Use `view:"signals"` for signal path, kind and unit, and `view:"controls"` for adjustable constants. Read one page. Confirm the clock, event schedule and initial state. Save an immutable version with `save_assembly` if necessary.
2. Decide tolerances from instrument resolution or acceptance limits before fitting. Keep one complete operating run aside. Never divide a single time series into design and validation or change a setting to disguise reuse. Keep raw data out of worker instructions. A recorded study retains the observations.
3. Submit `run_experiment` with the returned `release` and `spec`. Provide one trace per condition, design first. Each row is time then every channel in the declared order. Use exact units and strictly increasing times on the source grid. Keep design parameters out of the conditions. Paired integration is required.
4. Inspect `view:"fit"` on the study ID for admissible sets, ranges, transfer and stability. Use `view:"spec"` for fold details and the reserved comparison. A zero index is the original. Use `view:"cases"` for a case index. Add that index to `view:"fit"` for signed errors by signal. Request only a few rows with offset and limit. Check bias, time structure, scale dependence and individual misses.
5. Run `view:"replay"` to reproduce the saved calculation. Review recent history for reused conditions or traces. Commission a separate review when several fits agree, the choice moves across folds, data may be reused, or a reserved run fails. Collect a fresh trace before retuning. A matching replay only verifies repeatability.
6. With an accepted result, `derive_assembly` can save the confirmed selection as a draft. Never deploy, actuate or authorize a physical change from this comparison.

## Example

Save `{"source":"cooling"}`. Pair its ID with this short synthetic spec. The public lab uses four longer traces.

```json
{"axes":[{"path":"rack.body.capacity","values":[0.6,0.8,1]},{"path":"loop.transfer","values":[1.6,2,2.4]}],"design":[{"load":20,"speed":1},{"load":12,"speed":0.75}],"validation":[{"load":38,"speed":0.9}],"calibration":{"timeUnit":"hour","channels":[{"path":"outlet","unit":"k","tolerance":0.3},{"path":"loop.removed","unit":"kwh/hour","tolerance":0.6}],"traces":[[[0.05,294.41,2.51],[0.45,299.99,13.43],[2,303.07,19.71]],[[0.05,293.9,0.99],[0.45,297.83,6.58],[2,300.83,11.8]],[[0.05,295.44,4.1],[0.45,306.46,24.37],[2,313.95,37.74]]]}}
```

## Limits

Up to eight computed signals, six parameter axes, 256 rows per trace, 2,048 observed values, 12,000 predictions and 128 simulation runs. Runtime bounds also apply. Missing or nonnumeric samples must be addressed at the data source.

## Done when

Report source and study IDs, tested range, parameter ambiguity, omitted-condition results, reserved misses, largest residual, repeatability and the next independent measurement. Distinguish synthetic data from observations. The tested grid cannot establish unique parameters beyond those values.
