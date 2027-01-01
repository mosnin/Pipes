---
name: compare-responses
version: 1.0.0
description: Compare stock responses across two nested designs for every allowed regime history and find the fewest handoffs exposing a difference.
triggers:
  - replace a subsystem without changing disturbance response
  - check two controls across every switch
  - find a difference hidden by fixed settings
tools:
  - simulate_assembly
capabilities:
  - systems:read
---

# Compare responses

## When to use

Check the exact change from each design’s own baseline after applying the same signed stock disturbance. Start from one saved assembly or an example. Use continuous affine rates and matching schedules. Separate absolute levels, stability, safety and performance from this question.

## Steps

1. Call simulate_assembly once. This case changes one installed gain and compares the two desks.

```json
{"source":"handoff","switching":{"compare":{"settings":{"east.gain":1.5},"sources":["east.backlog.offset","west.backlog.offset"],"readings":["east.backlog.offset","west.backlog.offset"]}}}
```

2. The summary gives first as zero-based input, reading and minimum handoffs, or null. Repeat the query with switching.expected from this answer. Choose switching.show cells and use top-level limit and offset to page. Each cell gives changes (null for agreement, zero for a fixed difference) and one fixed agreement flag per regime.
3. For one input and reading index, use show witness. Each visit gives a regime and derivative order. Use optional regime index to isolate a fixed regime. Page the visits. For a timed example choose timed or samples. Provide positive durations for this path at or above each minimum, or omit them. Use separated for disjoint final intervals. A missed numerical separation says nothing about other timings.
4. For replacement studies, set compare.install to a map of slot path to allowed variant ID. Add independent candidate settings in compare.settings. To align different stock paths use a pair [original,candidate] instead of a string. Both stocks need identical units. Compare up to eight inputs, sixteen readings and 64 states across both designs. By default use the saved regime graph if present. Setting compare.switching to false restricts the study to the installed fixed values.
5. Use show file only for handoff. Verify it on the same source in Stability → Compare responses. For larger records use columns with an input index and export the full file from the studio. Use a new summary after every edit. Do not reuse the reference across revisions.

## Done when

Report the revision, candidate edits, stock pairs, regimes, verdict and first discrepancy. Preserve any missed intervals, unsupported equations and resource limits as unresolved. A response check grants no authority to change the installation.
