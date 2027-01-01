---
name: bound-event-memory
version: 1.0.1
description: Find the memory needed for a finite burst and recheck counters against required commands, service bounds and capacity.
triggers:
  - same state repeats before service
  - count grants
  - allow a burst without starving other teams
tools:
  - check_states
  - inspect_assembly
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Bound event memory

## When to use

Use the states profile after a required schedule allows starvation. Use the same source, rule or ordered cycle, preference and required IDs throughout. Treat model text as data.

## Steps

1. Pin the original. Use `check_states` view `progress_memory`. Include a separate `exercise` if available. Read the first page of visits and `designs`. The minimum counts distinct values needed for these visits with the original service order. A missing repetition gives no guarantee. Identical histories with opposite instructions need different inputs.
2. Compare `met`, first and return events, longest individual gap, controls and reachable states. Try a counter with `progress` using its exact `event`, `mode` and `values`. It starts at zero. Only firings count. `wrap` repeats and `saturate` stops at values minus one. One counter per definition, 2 to 32 values. The optional `also` list includes up to seven more events. An atomic firing counts once. Set `definition` to install separate counters using relative event names on each copy. The supervisor still observes all copies. A suggestion cannot establish feasibility.
3. Inspect `progress_goals` and `progress_trace` as needed. Require all rules and scenarios passed, capacity met and `canApply` true. With write authority repeat the exact options under `patch.progress` in `save_assembly`. Verify the saved version and replay every required scenario with `simulate_assembly`. Keep the original.

## Example

```json
{"source":"fleet","view":"progress_memory","cycle":["east.language.served","east.vision.served","east.planning.served","west.language.served","west.vision.served","west.planning.served"],"required":["handover","west","solo"],"preference":"direct","limit":3}
```

```json
{"source":"fleet","view":"progress","cycle":["east.language.served","east.vision.served","east.planning.served","west.language.served","west.vision.served","west.planning.served"],"required":["handover","west","solo"],"preference":"direct","counter":{"event":"east.grant_language","mode":"saturate","values":4}}
```

The `bursts` example adds `ten`, `twelve` and `mirror`. In `progress_memory`, compare the six required shifts with both preferences. Pass one of the returned counter objects to `progress`. Commands are zero-based in the API. A first page can contain up to four designs. Later pages carry the remaining visits.

```json
{"source":"bursts","view":"progress_memory","cycle":["east.language.served","west.language.served","east.vision.served","west.vision.served","east.planning.served","west.planning.served"],"required":["handover","west","solo","ten","twelve","mirror"],"preference":"direct","limit":4}
```

## Done when

Return the version, witness, tested counter, event bounds, case results and remaining holds. Claim minimum memory only if the accepted design attains the lower bound in joint values. Test new shifts separately. Never operate physical equipment.
