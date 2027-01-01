---
name: choose-experiments
version: 1.0.0
description: Choose a minimum-cost set of disturbance tests to distinguish candidate groups even with missing and faulty stations.
triggers:
  - distinguish noisy candidate systems
  - choose the least costly tests
  - diagnose with faulty stations
tools:
  - simulate_assembly
capabilities:
  - systems:read
---

# Choose experiments

## When to use

A finite menu of tests may tell different designs apart. Each test measures one final stock displacement after one known pulse and a prescribed route. Bound the absolute error of that displacement and group every shared failure under one station. The design must remain the same across independent resets.

## Steps

1. Call `simulate_assembly` with `{"source":"handoff","switching":{"diagnose":"dispatch"}}` for the example. For your source, replace dispatch with the approved plan object. Set `budget`, `missing`, `faulty`, `fees`, `designs` and `tests`. A design has an id, optional group and optional settings, install or addresses. A test needs id, station, cost, input, pulse, reading, tolerance and visits such as `[{"mode":"staff","duration":1}]`. Fixed tests use a single fixed visit.
2. Check `status`, `covered`, `pairs`, `guaranteed` cost and `exact`. Only ready covers every cross-group pair within budget. A certified minimum price requires exact. The guarantee needs at least 2 × faulty + missing + 1 separating stations for every pair.
3. Keep the same input. Supply `switching.expected` from the summary. Set `switching.show` to tests, designs, curve or pairs and use top-level limit and offset. Indices start at zero. For a gap use `show:"pair"` with `pair` set to its index. Set `whole:true` to challenge the full menu. On a changed input restart at the summary.
4. Use audit for an independent search check. Retain a file with show file or download it from the studio. Approve real testing separately. An experiment request has no authority to excite equipment or to run a project.
5. Only send approved displacement values for selected tests. Use `show:"classify"` with `observations` keyed by test ID. Omit unavailable tests. A missing value discards that station. Consider every group still possible. Investigate inconsistent reports and model error independently.

## Done when

Report the source, group contract, limits, selected tests, cost bound and unresolved pairs. State which observations were simulated. An identified group is conditional on the listed models and error budget. Keep raw readings out of shared receipts.
