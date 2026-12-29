---
name: audit-work-mix
version: 1.0.0
description: Compare delivery at a common work mix, bound unresolved outcomes and find the first shift that could miss a target.
triggers:
  - check delivery after a loop activation
  - separate workload changes from group performance
  - challenge a target against missing outcomes
tools:
  - measure_loop
capabilities:
  - systems:read
  - runs:read
---

# Audit work mix

## When to use

You have an approved loop ID, the expected activation ID and a delivery target for a fixed window. Use only a read grant for measure_loop. Review earlier and later admissions under one definition of delivery.

## Steps

1. Call measure_loop once with loopId, activationId and view triggers. Require the expected activation ID and phase complete, pending or missing_trigger. Wait for both windows if incomplete. Keep names and exceptions private.
2. Run activationCounts(result, expectedId) in work-mix.mjs locally. Preserve row order privately. For another data source use one row per stable group and count every start once. Do not select only completed projects. Check unit, admission time and observation cutoff.
3. Call caseMix(counts, {reference:"before",shiftBP:1000,targetBP:500}) for a five percentage point improvement under up to ten percent redistribution. Replace the example choices with the approved settings. One basis point is 0.01 percentage points. Keep the same group mix on both sides.
4. Read raw, fixed and bounded in proportions. Inspect unsupported, missingBefore, missingAfter, unresolved and reversesThroughout. Group indices start at zero. Read firstMissBP and firstHitBP as the smallest whole basis point shifts where a miss or hit is possible. A null value means unreachable. An unresolved verdict needs review.
5. Inspect lower.moves or upper.moves for an attaining scenario. Each row gives source index, destination index and share of all starts. Use these groups for a new test with separate evidence. Never automate a rollout on this result.

## Done when

Return the two window sizes, target, allowed shift, bounded change, verdict and first relevant shift. Explain missing data and the witness. These are descriptive bounds, with no sampling or causal claim. No action is authorized.
