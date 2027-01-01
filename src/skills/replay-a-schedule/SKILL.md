---
name: replay-a-schedule
version: 1.0.1
description: Compare read-only task priorities against completed projects and retest a qualifying draft.
triggers:
  - optimize a work queue
  - replay task timings
tools:
  - measure_system
  - refine_system
  - get_evaluation
  - get_system
capabilities:
  - systems:read
  - runs:read
  - systems:design
---

# Replay a schedule

## When to use

A published system has competing read-only tasks and workers claim any ready role. Obtain explicit systems:read and runs:read grants. Only the draft step needs systems:design.

## Steps

1. Call `measure_system` with version, replay true and limit 1. Stop on blocked, insufficient or keep. Return the reason. Never manufacture projects to reach a threshold.
2. On candidate, record origin.snapshot, rule, train, holdout.n, reduction, slower and savedMs. Check the cohort with `measure_system` without replay. Flag missing grades, retries, unsafe outcomes and deployment differences. A faster replay cannot prove output quality.
3. If authorized to draft, call `refine_system` with version and snapshot from origin. Omit report. The server rechecks the evidence and returns a version and evaluation. If stale, inspect the new cohort before deciding again.
4. Read the new control with `get_evaluation`. Inspect changed weights via `get_system` with full only if necessary. The candidate keeps every dependency, budget, role, duration assumption and retry limit. Never lower the target or search seeds to win a release.
5. Ask a person to evaluate the release. After approval, compare matched independent projects on latency, cost, quality and safety. Keep prior version IDs for rollback. Role-specific dispatch and queue delays can invalidate replay estimates.

## Done when

Return the decision, source and draft IDs, replay digest, held-back comparison and fresh control report. Clearly label replay estimates and measured deployment results.
