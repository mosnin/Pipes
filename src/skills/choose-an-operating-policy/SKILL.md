---
name: choose-an-operating-policy
version: 1.0.0
description: Choose which readings to buy before committing to a setting, bound worst regret and replay a proposed rule.
triggers:
  - compare waiting against acting now
  - select settings under hidden operating conditions
  - find the least wait for an acceptable decision
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Choose an operating policy

## When to use

Use a pinned installation, a stationary condition, truthful readings, additive delays and a common unit for fees and regret. The table case is independent of the installed equations. For changing state, noisy measurements or overlapping requests, use a separate model.

## Steps

1. Call `inspect_assembly` with `{"source":"drift","view":"structure","structure":{"choice":{"case":"sensors"}}}`. For other sources list `{"show":"cases"}` inside `choice`. The summary returns the review ID in `expected`, evidence bounds, worst case and one `next` step. Avoid fetching a full plan for a listed case.
2. Repeat the case and `expected` for details. For `show` use `frontier` to see improvements by deadline, `readings` for levels and prices or `start` for first-step comparisons. Use outer `offset` and `limit` to page at most eight records. Stop when there is no `next` offset.
3. Only on `ready`, ask for `show:"next"` with the complete ordered `history`. Example for the first signal, `[{"probe":"left","value":"fast","elapsed":2}]`. Elapsed steps are per reading. Supply only requested, observed values from the same trial. Never use audit rows to infer hidden observations. Stop on `review` and return the proposal to the operator.
4. For an audit, index `conditions` and `options` from zero. Choose `row` and `option` for `cell` to see limits or `trial` to reproduce a continuous check. Use `trace` with the row alone for a hypothetical replay. Investigate the first open or blocked row before expanding the search.
5. To revise, read a listed case with `show:"plan"` and no expected ID. Send the changed `plan` alone for a new summary. In a grid each row pairs every choice with cost followed by signed excesses. A positive excess fails. A missing limit stays unknown. Use the same unit for reading fees, one per step of wait and costs. Recompute after changing any assumption.

## Done when

Return the source, review ID, assumptions, fixed and adaptive regret, minimum acceptable wait and evidence gaps. A decision is advisory. The operation does not publish, modify or dispatch.

## Stop conditions

Stop on expired or missing readings, mismatched identity, absent authority, open or held policies. Never substitute a guess, repeat a reading or perform an external action.
