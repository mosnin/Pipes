---
name: choose-readings
version: 1.0.0
description: Find the least costly readings for recurring service. Explain hidden choices and replay a controller using only its permitted observations.
triggers:
  - choose sensors for a controller
  - check a partially observed system
  - replay a command policy
tools:
  - simulate_assembly
capabilities:
  - systems:read
---

# Choose readings

## When to use

Check a finite machine where every event generates a report. The dispatcher sees its own acknowledged command, named outside events or an anonymous tick, and the selected state readings after the event. Inputs can preempt a command. Require all forbidden states to be avoided and one selected checkpoint to recur from the start. Keep a separate review for timing, sensor failures and every other requirement. Stop if the real reporting contract differs.

## Steps

1. Discover pipes_simulate_assembly through admetos_search and admetos_call or call simulate_assembly directly. Use `{"source":"sorter","watch":{}}` for an example. For a stored source, ask for watch.show targets then sensors. Page using the outer offset and limit with next.
2. Name the rule, fixed fields and events and up to ten optional readings in watch.plan. Each option has kind field or event, id and whole nonnegative cost. Fields use installed paths, the root is empty, and events must be external. A bit at index i in plan.mask enables option i. Use 0 for the fixed view alone. Inspect the summary. Default example prices are illustrative. Use approved prices in the same unit and include every eligible reading before making a scope claim.
3. Retain plan and expected inside watch. Use show trials to compare costs. Minimum applies within the offered choices. Feasible may have a cheaper unverified alternative. Unknown supplies no conclusion. Reset expected and ask for a fresh summary after selecting the proposed mask. Never use a recommendation with a different plan.
4. For a loss use positions, commands with at, then branches with at and command index. Inspect refuting replies, path and states only where needed. Every action needs to be available across all active possibilities. A lower-cost set can succeed by remembering a reading after it disappears.
5. For a ready result use policy for one controller row. A null command waits for an external event. With show follow provide a history of up to 512 readings in observed order. Each has event and values in the returned field order. An unnamed outside event is #tick. Stop at the first unmatched reading. The response cannot authorize an action or change a system.

6. For many reports fetch show controller once for a small verified table. Compare device with the reviewed reference from a trusted channel. Use the kit's watch.mjs offline with numbered JSON lines. Larger controllers can be exported from Studio. No model, network or tool calls are needed to replay. Missing or reordered reports require reconciliation with the source.

## Done when

Return source, plan, expected, result, cost, lower bound and any skipped cases. For a checked controller give the device reference and worst number of events off target. Distinguish simulation from operations and keep private machine vectors with their owner.
