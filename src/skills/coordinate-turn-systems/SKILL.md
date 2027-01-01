---
name: coordinate-turn-systems
version: 1.0.1
description: Coordinate nested systems under one limit. Compare when to observe requests, explain blocked responses, draft a policy and follow accepted turns.
triggers:
  - coordinate turn systems
  - explain a future overload
  - coordinate dispatch
tools:
  - get_system
  - draft_system
  - evaluate_system
  - launch_project
  - get_project
capabilities:
  - systems:read
  - systems:design
  - runs:read
  - runs:write
---

# Coordinate turn systems

## When to use

Use when at least two sequences of tested turns can share a limit by observing each other. Confirm the amounts, the slot unit and which requests can actually be seen before each response. Demand is per turn, starts are fixed and all outside choices must remain possible. For independent operation use reserve-shared-capacity.

## Procedure

Use `admetos_search` and `admetos_call` with advertised `pipes_` names, or the feedback profile. Use systems:read for planning. Supply offset and limit on the outer call. Read only one page unless next exists and more is needed.

1. Read `get_system` with `{version,pool:{}}`. Include each mounted entry once in input.cells. Use the actual ID and nonnegative integer amounts in stream order. Set first and last to the same start in 1..25 and keep to 1. Provide capacity and a unit (units, credits, seats, tokens or watts).
2. Request `pool:{show:"compare",input}` on that version. Prior dispatches before this slot's requests. Current waits for the intake wave. Both use earlier choices. Orders counts complete histories compatible with a guaranteed policy. Screened includes histories whose decisions might require foreknowledge. Choose only a fitting mode with observations the team can supply.
3. To inspect one path use `pool:{show:"trace",input,timing,prefix}`. Timing is prior or current. Prefix is a list of zero-based lane numbers in displayed move order. Check choices and kept. Use `show:"obstruction"` for a short result or a prefix ending in a later overload. Follow parent indices across pages. An incomplete explanation needs more investigation. Stop on an incomplete study.
4. With authorization, request `show:"coordinate"` with input and timing. Pass the returned proposal unchanged to `draft_system`. Check `get_system` on the new version with `pool:{show:"groups"}` then `pool:{show:"waves",anchor}`. Verify the wave order. Evaluate the draft and wait for human publication.
5. Launch only a published revision with explicit authorization and a stable key. Use separate intake and dispatcher principals with record-policy-turn. At each lease use the offered lanes. Never infer a request. Read `get_project` with `{project,pool:"waves",scope:anchor}` using runs:read and systems:read. Compare pages at the same rev. Partial waves may arrive out of order.

## Example

For two mounted lines use `{"unit":"seats","capacity":6,"cells":[{"id":"west","first":1,"last":1,"keep":1,"amounts":[4,2]},{"id":"east","first":2,"last":2,"keep":1,"amounts":[4,2]}]}`. Substitute the actual IDs.

## Done when

Report the selected timing and order count, outstanding turns, recorded and possible peak, and independent reviews by version and revision. No history, slot or decision grants physical control or authorizes a release.
