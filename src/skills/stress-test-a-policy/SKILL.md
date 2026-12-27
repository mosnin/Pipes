---
name: stress-test-a-policy
version: 1.0.0
description: Test two scheduling policies across changing service conditions, locate nested failures and retest a proposal within an approved operating range.
triggers:
  - stress test a schedule
  - find a limiting system path
  - inspect a simulated deadline
tools:
  - evaluate_system
  - get_evaluation
  - refine_system
capabilities:
  - systems:read
  - systems:design
---

# Stress test a policy

## When to use

A reviewer supplied a version or an evaluation report, a service mix in normal / slow / outage order and a maximum shift in whole percentage points. Record these limits before looking at the results. Unknown mix means explore only. Do not shrink the allowed variation to make a test pass.

## Procedure

1. Reuse the given report. With only a version, use the agreed seed and budget in `evaluate_system` once. Record its id. A reader needs only `get_evaluation` and `systems:read`. A two-tool evaluator can also run simulations. A separate designer must be authorized to draft.
2. Call `get_evaluation` with `{"report":"<id>","stress":{"mix":[70,20,10],"shift":15}}`, substituting the approved limits. Keep the digest, path count, binding path on each schedule, adverse mix, lower bounds, gains and losses. The shift is total mass moved, in percentage points.
3. Use the same stress object plus `"show":"paths"` only for the table. Use `"path":2` instead of show for condition counts on path 2. Pick a condition with an incident. Add `"incident":"slow"` for one failed case and its sensitivity tests. Add `"offset":0` for the timeline. Follow next only as needed. Timing and failure probes on one case are leads, never release evidence.
4. Stop on hold, uncertainty, loss or no change. For `review`, verify the report, original limits and authorization for another draft. Pass the returned proposal object unchanged to `refine_system` once. Reuse its returned evaluation ID. Check that confirmation separately. A draft is not a release.

## Example

A proposed policy can have a lowest simulated rate of 92.9% and an adverse lower bound of 88.9% for a 90% target. Keep it on hold. Report which path and condition dominate. Ask for better assumptions or an independent trial. Never claim a real service level from synthetic trials.

## Done when

Return the report and version references, model assumptions, original limits, supported shift, adverse bound, decision and next test. Return a new draft and evaluation reference only if authorized. Do not start work, publish or attach raw inputs.
