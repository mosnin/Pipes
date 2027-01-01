---
name: coordinate-controls
version: 1.0.0
description: Coordinate independent controls across nested systems, price shared limits and verify a minimum or a conflict under bounded error.
triggers:
  - allocate adjustable capacity across installations
  - find the cheapest combination of settings
  - inspect conflicting control limits
  - project feasible combinations of two settings
tools:
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Coordinate controls

## When to use

Minimize a linear cost under declared continuous operating limits, independent control errors and shared linear ceilings. Use only systems:read and simulate_assembly for analysis. Keep assumptions and units explicit. This tool cannot operate machinery, dispatch staff or authorize work.

## Steps

1. Start with `{"source":"regional","joint":{}}` or a saved assembly. Store source, expected, status, cost, failed and first. Repeat the same source and joint options on follow-ups. Add expected and show inside joint. Page lists with top-level limit and offset. Read only the evidence needed.
2. For optimal use show controls or allocation. The latter returns exactly rechecked decimal settings. Preserve the fractions when no decimal passes. For infeasible inspect proof for a weighted contradiction. Check the limiting row using show condition and its zero-based row. An interrupted or unsupported search gives no conclusion.
3. Test fixed command centres with pins, e.g. `{"pins":{"remote":10}}`. Begin a new summary without the old expected ID. Errors still count. Use show projection and axes holding two different control paths. Every vertex includes a full allocation. For the economic optimum at a pair, pin it and solve again.
4. Use show trace and a rate row to compare both allocations at the same external corner. Inspect the first violation, rate agreement and step-size drift. A trace covers one experiment. For a changed design read show file once. Edit its controls, limits or euler, then submit design with a fresh summary. Never drop an inherited limit or narrow a tolerance silently.
5. Only for a reviewed revision, use systems:design and save_assembly on the saved source with `patch.joint={expected,save:"allocation"}` and the same design and pins if supplied. Use save "design" without pins to retain only the plan. Never mix this patch with other edits. Read the returned version and confirm failed is zero after applying an allocation. Restart on stale evidence.

## Done when

Report source, expected ID, objective, units, pins, assumptions, limiting rows, unresolved risks and the saved version if authorized. Distinguish the optimal modeled cost from cost after decimal conversion.
