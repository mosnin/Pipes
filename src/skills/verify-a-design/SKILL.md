---
name: verify-a-design
version: 1.1.0
description: Compare nested system designs under held-out conditions, retain failures and derive a reproducible candidate.
triggers:
  - verify a subsystem
  - tune a system
  - compare simulation results
tools:
  - inspect_assembly
  - simulate_assembly
  - run_experiment
  - inspect_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:write
---

# Verify a design

## When to use

A saved assembly has adjustable parameters and measurements or declared resource limits. A simulation tests the model under stated assumptions. It cannot establish field performance.

## Steps

1. Use `inspect_assembly` with views controls and checks. Select a reading by its reported index. Use `simulate_assembly` to check the baseline. Review negative stocks, missing declarations and warnings.
2. Freeze the operating conditions, objective and a distinct validation set. Do not sweep a condition on both axes. Keep trial counts small. Use `run_experiment` with release and spec. Repeating the same request reuses the record.
3. When varying structure, use `response` with an explicit signal link ID, positive times and an optional initial value. This adds a first-order response system. Only design cases rank the candidates. A passing selection must also satisfy reserved cases and the half-step tolerance.
4. Use `inspect_experiment` with study, candidate and phase to examine counterexamples. Check breaches by reading index. Use view spec for exact reproduction. Use view replay for an exact recomputation and the review-experiment skill to check prior use of the reserved cases. Do not tune on a holdout and report it as fresh evidence.
5. Give `derive_assembly` the study ID to materialize a confirmed selection. If it is unconfirmed, report the failed condition. Only name an exploratory candidate when the task calls for a draft. No deployment or external tracking occurs.

## Example

For a research program, reserve a different arrival rate. In the saved research example the index of replicated findings is 2. Verify the index on any edited version.

```json
{"axes":[{"path":"data.capacity","values":[6,7,8]}],"objective":{"reading":2,"direction":"max"},"validation":[{"lab.base":12}],"finer":true,"maxDrift":0.01}
```

## Done when

The handoff identifies the original version, study, selected candidate, counterexamples, validation outcome, solver drift and any new draft. Use numeric evidence for approved MLflow imports and keep the lookup index private.
