---
name: reserve-shared-capacity
version: 1.0.1
description: Set a per-slot limit for nested turn systems. Compare start windows and admissible orders, draft a fitting revision and follow accepted reports.
triggers:
  - reserve shared capacity
  - explain a peak
  - compare shift calendars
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

# Reserve shared capacity

## When to use

Use when independent turn sequences compete for one resource. Get explicit amounts in a common unit and one planning slot per turn. Check that the proposed starts make sense, including dependencies. A planning calendar has no wall-clock enforcement. Stop if the demands, independence or timing are unknown.

## Procedure

In Admetos use `admetos_search` then `admetos_call` with advertised `pipes_` names. Read only the pages you need. Use a pinned version and `systems:read` for planning.

1. Call `get_system` with `{version,pool:{}}`. Follow next as offset on the outer call. Copy each example once. Its ID identifies a mounted entry task. Replace defaults with integer amounts in stream order, an inclusive first and last start in 1..25 and keep, the minimum number of local orders. Use unit units, credits, seats, tokens or watts. Counts have no probability meaning.
2. Call `get_system` with `{version,pool:{input}}` for the tradeoffs. Input has capacity per slot, unit and cells. Before uses earliest starts and full policies. Preferred maximizes joint orders under the limit, then minimizes the last slot and peak. On short, show the minimum. On incomplete, tighten windows and repeat. Stop on either status until a completed fit exists.
3. Use `pool:{input,show:"calendar",point}` for assignments or `show:"witness",slot` for one possible order per active cell at a specific slot. Use original:true in place of point to explain the baseline. A different slot can need different orders. With `show:"pro"` the anonymous slot totals can be checked in Systems Pro.
4. On an authorized revision use `show:"draft"` and a fitting point. Pass the returned proposal unchanged as the complete arguments to `draft_system`. Verify with `get_system` on the new version and `pool:{show:"reserved"}`. Evaluate this draft and stop for human publication.
5. Only when authorized, launch the published revision once with a stable key. Delegate each turn using the record-policy-turn skill. With both systems and runs read access use `get_project` with `{project,pool:"slots"}` or `pool:"cells"`. Follow next as offset. Compare pages at the same rev. Null means missing. Zero can be a reported value.

## Example

For one independent sequence with two streams use `{"capacity":4,"unit":"units","cells":[{"id":"turn_1","amounts":[4,2],"first":1,"last":2,"keep":1}]}`. Use the actual IDs from the first call.

## Done when

Record the parent and revision, selected peak, last slot and exact order count. Compare possible, recorded and reserved demand at a named project revision. Report outstanding turns and approvals separately. Never release physical resources or authorize external work from a calendar.
