---
name: check-dispatch-delay
version: 1.0.0
description: Find a dispatch policy that covers late reports, minimize worst cost and check shared resource limits.
triggers:
  - test dispatch with slow reports
  - price delayed observations
  - bound the value of advance information
tools:
  - inspect_experiment
capabilities:
  - systems:read
---

# Check dispatch delay

## When to use

Start with a recorded schedule comparison. Use the studio profile and the surfaced `pipes_` tool name in Admetos. This is a read-only test. It cannot issue a command, release a version or start a project.

## Steps

1. Call `inspect_experiment` with `study`, `view:"dispatch"`, `limit:1` and the dispatch object below. Omit `both` to use one design. Use the original tested streams in their declared order. Turn numbers start at one. Fixed slots cannot change. `outside` reserves turns for outside requests during optimization. Uncontrolled turns must accept every stream.
2. Enter whole comparison units. `delay:0` reports each outside choice before the next decision. Larger delays add whole turns. Charge every turn, including the fixed start, and every change between consecutive streams. Omit `capacity` to drop the shared limit. Omitted prices default to one per turn. Omitted change charges default to zero.
3. Read `summary`. Compare worst `cost`, the perfect-information floor `perfect`, and the cost if every unknown passes `optimistic`. A null cost offers no executable policy. Inspect `obstruction` before suggesting a change. `latest` is the last distinct delay covered. At the last tested delay no outside report arrives in time.
4. Set `reporting.output` to `delays`, `assignments`, `frontier`, `rules` or `histories` and page only the required rows. A dash means no lane. Use `frontier` to compare the fewest controlled turns against spending and delay tolerance. Each row gives the last delay at that price, `through`. Earlier reports can be buffered. Confirm a proposed assignment by repeating the exact request with its `control`. Include every reservation.
5. Request `metrics` for a compact numeric comparison in the local MLflow importer. Keep this table private. Request `packet` and `proof` separately for independent verification. If covered, `witness` gives a policy for Systems Pro and `system` returns a standalone model. The model receives only due reports. Review it before connecting clocks or inputs in a parent. For reuse, ask for `draft` to hand a compact request and review ID to design-turn-policy. This procedure never writes.

## Example

On Peak evaluation demand, choose both tested designs.

```json
{"both":true,"control":[3,4,5,6],"show":"reports","reporting":{"prices":[3,5],"change":2,"delay":0,"capacity":{"loads":[1,2],"change":1,"limit":18}}}
```

The worst cost is 34 over four outside histories. Control of turns 1, 4, 5 and 6 costs 28 through two extra turns and 30 even without reports. Keep the original assignment and change the delay to four to see the information conflict.

## Done when

Report the study, design IDs, reservations, controls, report timing, prices, shared limits, unknown count, state checks, overlap and the worst response or hold. Distinguish normalized turns from measured delivery times. Retain the evidence privately and leave deployment to the owner.
