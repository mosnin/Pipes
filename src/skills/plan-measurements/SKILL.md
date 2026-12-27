---
name: plan-measurements
version: 1.1.0
description: Decide which measurement to request under a worst-case cost limit. Check for a common action across plausible nested models.
triggers:
  - choose a measurement
  - distinguish plausible models
  - plan a test under budget
  - compare common actions
tools:
  - inspect_assembly
  - inspect_experiment
  - plan_measurements
capabilities:
  - systems:read
---

# Plan measurements

## When to use

A system has several plausible settings. There may already be an action that works for all of them. Otherwise, decide which test to ask an authorized operator to perform next. Use the studio profile with read access. This tool only simulates and compares.

## Start small

Call `plan_measurements` with `{"source":"cooling"}` to try the sample. The result names the next test with its signal, time, units and settings. The sample needs at most three credits for the adaptive policy or five for a fixed panel. These are measurement costs in the model.

1. Pin the exact source version. Inspect its clock, computed signals, installed values, safety constraints and units with `inspect_assembly`.
2. Supply a `spec` with `timeUnit`, `worlds` (uncertain control maps), distinct `actions` (proposed control maps), `target` with `path,unit,at,min,max`, `tests` and a whole-credit `budget`. Each test has `path,unit,at,tolerance,cost` and optional `settings`. Omitted constants keep installed values. Never set an uncertain parameter in an action or test.
3. To start from a stored calibration, pass the matching `study` ID alongside `source` and omit `spec.worlds`. Replay must match. All sets admitted by the design data enter the plan. Reserve independent validation data. Do not discard inconvenient alternatives.
4. Keep `plan` from the first result. Repeat the same request with `expected` set to that digest and `readings` set to the entire ordered list of [test index, value] pairs. Indices start at zero. Each test must use a separate, independently reset trial under the stated settings. Keep synthetic results separate. Never invent a reading. Record provenance outside the tool.
5. Use `view:"next"` by default. Request `branches` for the next test, `table` for intervals and valid action indices per model, `conflict` for an irreducible obstruction, or `information` for an Information Pro intersection check on the current models. Brackets include endpoints. Do not round inputs.

To turn the full policy into reusable project work, keep the digest and use collect-measurements. Only a saved source can be dispatched. Synthetic readings stay out of new projects.

## Stop conditions

- `test` means to request the indicated measurement only if independently authorized. Check its conditions, units, tolerance and timing first.
- `common` means every surviving model admits the listed choices. Escalate for independent review before any change.
- `budget` or `unresolved` means hold. Request additional resources or revisit the permitted actions, limits and experiments.
- `outside` means hold and investigate the model, units and provenance. Preserve the discrepancy.

Use at most 12 models, 12 tests and 12 actions. Two resolutions per model and action or test must fit in 128 simulations and the study work bound. The default maximum normalized drift is 0.01. Results are conditional on the model set and error bounds.

## Done when

Report the source, plan digest, evidence origin, remaining models, eligible choices or hold, credits spent, worst remaining cost and next independent check. Keep an operator or explicit release process in control of all external actions.
