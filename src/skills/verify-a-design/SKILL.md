---
name: verify-a-design
version: 1.2.1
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
  - systems:design
---

# Verify a design

## When to use

A saved assembly has adjustable parameters and measurements or declared resource limits. A simulation tests the model under stated assumptions. It cannot establish field performance.

## Steps

1. Use `inspect_assembly` with views controls and checks. Select a reading by its reported index. Use `simulate_assembly` to check the baseline. Review negative stocks, missing declarations and warnings.
2. Freeze the operating conditions, objective and a distinct validation set. Do not sweep a condition on both axes. Keep trial counts small. Set `paired` and `finer` true for a two-step design comparison. Use `run_experiment` with release and spec. Repeating the same request reuses the record.
3. When varying structure, use `response` with an explicit signal link ID, positive times and an optional initial value. This adds a first-order response system. Only design cases rank the candidates. A passing selection must also satisfy reserved cases and the half-step tolerance.
4. Use `inspect_experiment` with study, candidate and phase to examine counterexamples. For paired cases start with view candidates. Follow `screening.first` to the first failed pair. On a finer row, read `pair.reasons` and `pair.reading`. Check the matching command with view events when `pair.step` is present. In view spec, `comparison.uncertain` and `comparison.regressions` index validation from zero. Either blocks confirmation. With view `resolution` and a case index, compare the half step against a third of the original step. Note whether controller sampling is fixed. This diagnostic leaves the receipt unchanged. Check breaches by reading index. Use view spec for exact reproduction. Use view replay for an exact recomputation and the review-experiment skill to check prior use of the reserved cases. Do not tune on a holdout and report it as fresh evidence.
5. Give `derive_assembly` the study ID to materialize a confirmed selection. If it is unconfirmed, report the failed condition. Only name an exploratory candidate when the task calls for a draft. No deployment or external tracking occurs.

## Example

For a research program, reserve a different arrival rate. In the saved research example the index of replicated findings is 2. Verify the index on any edited version.

```json
{"axes":[{"path":"data.capacity","values":[6,7,8]}],"objective":{"reading":2,"direction":"max"},"validation":[{"lab.base":12}],"finer":true,"maxDrift":0.01}
```

For the regenerative drivetrain, save `regen` and compare reverse current control during repeated trips. This small demonstration reuses published conditions. Do not claim independent validation.

```json
{"exercise":"recurring","paired":true,"axes":[{"path":"reverse","values":[1]}],"design":[{"primary.motor.armature.r":0.53,"shaft.load":2.25}],"validation":[{"primary.motor.armature.r":0.53,"shaft.load":4}]}
```

## Done when

The handoff identifies the original version, study, selected candidate, counterexamples, validation outcome, solver drift and any new draft. Use numeric evidence for approved MLflow imports and keep the lookup index private.
