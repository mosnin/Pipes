---
name: trace-dependencies
version: 1.0.0
description: Follow a record through nested systems to its sources or dependents, find records on every route and test alternate paths without changing work.
triggers:
  - which projects reference this system
  - find shared dependencies and alternate routes
  - trace the sources of a delivery
tools:
  - get_work_graph
capabilities:
  - runs:read
  - systems:read
---

# Trace dependencies

## When to use

A revision, task reference or benchmark spans several levels. Ask for one direction at a time. This is a read-only analysis of recent visible work. It cannot establish causation or reachability outside the window.

## Steps

1. Call `get_work_graph` with `{"focus":"system:<id>","trace":{}}`. Default direction `impact` follows work downstream. Set `trace.direction` to `origins` for sources. Use the original focus and direction on every page.
2. Keep `expected` in `trace`. Use `show:"list"`, outer `limit:4`, and `filter:"via"` for records other routes must pass. Omit the filter for every linked record. Record numbers `n` are one-based. Follow `next` as `trace.offset` until null or sufficient evidence.
3. Set `show:"path"` and `target` to the number or full key. Use the string `rank:"2"` for the second shortest route if present. `required` holds on **every** directed route. A prefix `<` reads the stored verb backward. Multiple verbs between the same two records count once.
4. `show:"losses"` with the same target lists its strict dependents under this direction. To rehearse joint removal send `omit:[2,5]` with up to 16 distinct linked record numbers or keys. Start with the summary again. Repeat the same omit list on each subsequent request. List with `filter:"changed"`. A record can lose all routes, require more hops or lose some shortest alternatives. `original:true` retrieves a prior path or loss list.
5. Restart at step 1 on reference mismatch. Recheck live permissions and task evidence before decisions. Use a separate call with `admetos:true` for shared references. Never combine trace with depth or shared links.

## Done when

Report focus, direction, window, omissions, the shortest supporting path, mandatory intermediates and unresolved evidence. Hidden records are hypothetical. No record was modified and no action is authorized.
