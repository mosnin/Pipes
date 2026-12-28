---
name: check-stability
version: 1.0.0
description: Check whether disturbances decay in a nested system, isolate feedback between components and find every stable interval for a setting.
triggers:
  - isolate a destabilizing subsystem
  - check stability of a feedback loop
  - find the range of stable gains
  - explain why stable components oscillate together
tools:
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Check stability

## When to use

A continuous affine assembly has signed rates, stocks and optional finite lag stages. Check infinitesimal and finite differences under constant settings. The test does not cover switching, sampled commands, time-varying inputs, transport pipelines or changing clamps. No actuation. With the Admetos gateway, use admetos_search for exposed pipes_ names and admetos_call to invoke them.

## Steps

1. With systems:read, call `simulate_assembly` with `{"source":"regulator","stability":{}}` or a saved source. For explicit settings send `stability.plan` with `{"settings":{"gain":10},"sweep":{"path":"gain","lo":0,"hi":16}}`. Omit sweep for a point. Check growing, axis and decaying counts. An axis mode prevents strict decay. Its presence alone does not prove a bounded oscillation.
2. Keep the same source and plan and add the returned expected within stability for all further calls. Choose one show per question. Page lists with top-level offset equal to next and a small limit. Stop on a changed reference. Use tree for nested boundaries and subsets for the smallest nondecaying sets when complete is true. Omitted stock and lag deviations are fixed at zero. Algebraic connections remain active.
3. Choose show range for all bands, exact sample points and root brackets. Only rows with no growing modes decay. Exclude every root and its unresolved bracket. An obstructed result rules out a strictly stable setting in this family. An interrupted search has no conclusion. Use matrix for coefficient rows and proof for one coupled group at a time.
4. Use show response for peak deviations and step convergence. Optional trace has duration and one to sixteen pulses such as `[{"input":"east.queue.offset","amplitude":1}]`. For a single common time choose show samples and step 0–240. The response covers one finite experiment.
5. To isolate a boundary, start a new plan with scope equal to a nested instance address. Optional keep accepts direct child addresses or @ for locally owned states. Start a fresh summary for every change. To recommend a change, retest an explicit decimal setting at the root without keep. Only a full result with all modes decaying can pass the stability proposal check.
6. With systems:design and authority to create a draft, use `save_assembly` with the same source and `patch.stability` containing plan and expected. Recheck the returned version and its normal operating targets. A stable response alone cannot establish capacity, operating limits or an approval to run.

## Done when

Return the source, expected, selected states, counts and the smallest tested nondecaying subset if requested. Distinguish a fixed model from a live trace. Include any rejected assumptions. Give the new version ID only if it was saved.
