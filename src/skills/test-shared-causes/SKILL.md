---
name: test-shared-causes
version: 1.0.0
description: Test whether a shared component or definition can break several paths and bound the least cost of overlapping failures.
triggers:
  - test a shared cause in a nested system
  - compare independent faults with a common design defect
  - check overlapping risk groups and inspect a surviving path
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Test shared causes

## When to use

Use one authorized system revision. This tests directed connectivity under explicit loss assumptions. It makes no changes and estimates no probabilities.

## Steps

1. Start with inspect_assembly and limit 4. For example, check the twin drives.

```json
{"source":"transfers","view":"structure","limit":4,"structure":{"focus":"primary","to":"loss","causes":{"mode":"definition"}}}
```

2. Compare mode source (one installed quantity), definition (same quantity in all copies) and system (all direct quantities of one installed system). Each removes outgoing wires, costs one and includes the start. Default influence reverses withdrawals. Use wiring to follow physical transfers.
3. Pin returned source as structure.expected. For evidence also pin study as structure.expectedStudy. Keep inputs fixed. Read section selection, then membership with event set to a selected id. Use impact for the union, survivor for an unaffected path or uncovered for unassigned wires. Page only when needed via top-level offset from next. Use events for all IDs. A load charges a path once to every event touching it. Read loads and trace with charge set to a returned id for this evidence.
4. For a new scenario drop expectedStudy, retain expected and request a summary. Set causes.excluded to IDs from the same event list. For custom events use wire ranks from trace-routes. Example causes on this revision are {"mode":"custom","events":[{"name":"Cabinet","wires":[171,172],"cost":8},{"name":"Left","wires":[171],"cost":5},{"name":"Right","wires":[172],"cost":4}]}. Verify the ranks on your source first. Charge an event once regardless of overlap. Wires outside all active groups survive.
5. Check status. For bounded, report both bounds and try more probes within 2–4096. For immune, show the surviving route under the listed causes. For already, compare the original route with existing omissions. To rehearse a cut, combine impact ranks with existing omit, remove causes and expectedStudy, and inspect the same pinned route.

## Done when

Return revision, endpoints, assumptions, excluded events, missing coverage, bounds and the smallest demonstrated cut. Call it optimal only if proven. A structural result never authorizes an operational change.
