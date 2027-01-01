---
name: bound-feedback
version: 1.0.0
description: Bound persistent disturbances in a nested system, trace amplified rates and preview changes that keep every monitored state inside its limit.
triggers:
  - measure repeated work in nested feedback loops
  - bound the effect of a persistent rate disturbance
  - preview a setting that limits amplified load
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Bound feedback

## When to use

Check fixed affine stocks and finite lag stages from equal initial states. Use systems:read to inspect. Rate bounds are independent and can vary in either direction. Limits apply to deviations from the matching nominal trajectory.

## Steps

1. Call inspect_assembly with {"source":"rework","view":"structure","structure":{"propagation":{}}}. Use the actual system ID for real work. If there is no plan, request show "coordinates" first. Keep structure.propagation as the query container.
2. To change loads supply plan = {"loads":[{"state":"east.intake.work","rate":2,"limit":8}],"options":[{"path":"share","to":0}]}. Omitted rates are zero. An omitted limit leaves that state unmonitored. Reuse the plan each time. Keep base and expected.
3. Read the status first. Only within proves all specified limits. Breach means some permitted input can exceed a limit. Open and unproved are inconclusive. Nondecaying concerns unforced deviations. For a failed proof ask for show "counter" with expected. Otherwise request show "states", "options" or "proof" as needed. Page with outer offset and limit, at most 12 rows. Use show "effects" or "trace" with state index for one row. Trace intervals are fractions of peak. Only attainable traces certify that envelope as reachable.
4. For a proposed setting request show "forecast" with option index. Then pass choice equal to the summary suggestion, omitting the outer expected on a fresh preview. Keep the resulting expected. Rank by the fraction of the offered change only when that is the desired objective.
5. With design authority use save_assembly on the original source with patch = {"propagation":{"base":"<fs_…>","choice":{"option":0,"expected":"<original fg_…>"},"checked":"<preview fg_…>"}}. Include plan if changed. Omit choice for plan-only edits. Recheck the returned system and its nominal goals before any operational decision.

## Done when

Return the source, assumptions, status, limiting state, scale and time bounds, unresolved cases and the checked draft ID if saved. This procedure grants no execution or rollout authority.
