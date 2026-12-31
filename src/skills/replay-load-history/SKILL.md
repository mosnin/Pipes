---
name: replay-load-history
version: 1.0.0
description: Find and replay changing loads that can break a limit, compare constant inputs and test one setting across the entire system.
triggers:
  - find time varying loads that break a limit
  - reconstruct a signed input from a breach
  - compare constant and changing disturbances
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Replay a load history

## When to use

A nested system with 1 to 16 fixed affine stock or finite lag states has a propagation plan. Rates can change independently in either direction within their bounds. Start with equal initial states. Compare deviations from the matching nominal trajectory.

## Steps

1. Use systems:read. Call inspect_assembly with {"source":"drift","view":"structure","structure":{"histories":{}}}. Substitute the actual source. Start with the summary. Save grid, source and expected. Reuse structure.histories as the query container.
2. Only within establishes every declared limit for all time. Breach means there is a permitted input. Finite protects only the horizon. Open is inconclusive. Unrated means no limit. requires_change lists targets where every constant input stays within the limit and a varying input can break it.
3. For detail send the same grid with expected and show "states", "range", "terms", "pattern", "trace", "final", "samples" or "kernel". Page with outer offset and limit up to 8 rows. Use exact fractions for decisions. For pattern multiply signs by rates in state order on [begin,end) times step. Only replay the target in the checked grid.
4. For another target start a new summary. Set grid.target to its index. Use stop "first" for the first witnessed breach or "peak" for a horizon replay. Double count and increment refine to halve step at the same horizon. Use powers of two from 64 to 4096, refine 0 to 5, within the work limit.
5. For an unresolved or breached plan try search = {"divisions":64,"budget":8}. Reuse search and grid with expected to see trials or forecast. Rank by fraction of range. A false least_on_grid leaves smaller changes unresolved. Missing selection means no candidate.
6. Preview using only selection from the summary. Check its new expected. Only with systems:design and a requested draft call save_assembly on the original source with patch.loadHistory = {"selection":selection,"checked":preview_expected}. Check nominal targets separately. No external execution or rollout is authorized.

Use `check-continuous-limits` for absolute outputs with held uncertainty, additive starting errors or correlated stock rates. It requires explicit stocks and has its own finite and all-time verdicts.

## Done when

Return the system and report IDs, coordinate, horizon, time bound, applicable assumptions, status, unresolved cases and the checked draft ID if saved.
