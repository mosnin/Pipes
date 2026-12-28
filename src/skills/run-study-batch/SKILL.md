---
name: run-study-batch
version: 1.0.0
description: Test a system and its pinned components under one error allowance. Budget concurrent studies and hand off pending work.
triggers:
  - test a nested system with its components
  - compare a batch of scheduling studies
  - resume pending simulations
tools:
  - get_evaluation
  - evaluate_system
  - design_system
  - draft_system
  - refine_system
capabilities:
  - systems:read
  - systems:design
---

# Run a study batch

## When to use

Compare a fixed group of scheduling decisions. Use one saved report per distinct definition for read-only analysis. A single goal uses `run-a-study`.

## Procedure

1. Freeze the workspace, systems, mix, shift, tool limit, grant and retest permission before looking at results. Keep execution settings outside the request.
2. With only `systems:read` and `get_evaluation`, call `{"report":"<id>","stress":{"show":"batch","mix":[70,20,10],"shift":10}}`. Keep the returned assignment. Repeated versions appear once. Original component scores do not measure installed adaptations.
3. Inspect `node client.mjs batch-plan < batch.json` offline. Use `batch-plan draft` only for authorized retests. A version creates a report. A goal or assembly also creates a draft. Require design capability and all listed tools before writes.
4. Run `node client.mjs batch 5 2 < batch.json` with the agreed call budget and concurrency. Use `batch-draft` only with permission. Keep two comparisons per item including unused retests. Preserve the larger count on every subset, checkpoint and drilldown.
5. Check status before counts. Inspect the smallest margin, limiting path, losses and holds. An assembly can fail when its components pass. Check clocks and contention before blaming a component. Avoid causal claims.
6. Save the result privately. Send the request and result to `batch-pending` as one JSON object with keys `request` and `result`. Review unstarted work before granting another budget. Use a trusted single-study checkpoint for a paused item. Inspect interrupted writes and respect any retry delay.

## Example

Use `node client.mjs batch-from-report < selection.json > batch.json` with `{"report":"<id>","mix":[70,20,10],"shift":10}`. Replace the identifier and confirm this range. For compact triage use `--brief` only when no checkpoint is needed.

## Done when

Return coverage, calls, comparison count, worst margin, held items and next permitted action. Keep the report IDs and digests with the reviewer. Never shrink limits after observing outcomes, publish a draft or start a project from this batch.
