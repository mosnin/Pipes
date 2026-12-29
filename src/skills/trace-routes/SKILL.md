---
name: trace-routes
version: 1.0.0
description: Check whether two installed parts are connected, explain a misleading folded route and certify the fewest wires that separate them.
triggers:
  - verify a route through folded systems
  - find wire bottlenecks between two branches
  - check which wires appear in every smallest cut
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Trace routes

## When to use

Check structural dependencies in one approved assembly. A route is a possible connection. It cannot establish signal strength, safety, availability or independence from a shared cause. This study makes no changes.

## Steps

1. Use inspect-structure for addresses if needed. Give inspect_assembly one authorized version or sample. Choose two disjoint occurrences inside path. Start with this example.

```json
{"source":"drive","view":"structure","structure":{"focus":"shaft","to":"motor","depth":1}}
```

2. Default direction influence reverses stock withdrawals and excludes material connections at the environment. Set direction wiring for material movement. Keep path, direction, focus, to, depth and omit fixed. Pass the returned source digest in structure.expected. Restart on change.
3. Compare disjoint and minimum. Read section routes, then steps with route set to a returned id. Each path must use different wires. Read near or far for a matching cut. Use always or sometimes for membership in all or some smallest cuts. For a specific rank, including and omitting return witnesses when possible.
4. For a break use hops, then bundle with link set to a hop id. Compare entries and reachable to needed. A folded verdict has no resolved path. A detour means a different resolved path exists. Increase depth to separate unrelated ports. Do not count drawn lines as paths.
5. To find paired failures, read pairs for candidate wires on the resolved paths. For each returned rank, read partners. These pairs preserve the route count individually and reduce it together. Respect the returned assignment so you count each pair once. Use never to see the full set of individually neutral wires.
6. To rehearse a failure, pass omit as a list of wire ranks from this pinned study. Compare disjoint with baseline. Use inventory only for a full audit. Page with the top-level offset from next until absent. Avoid sending full diagrams and traces unless requested.

## Done when

Report the revision, boundary, addresses, direction, disjoint count, smallest cut and any projection break. List excluded wires and shared assumptions. Never authorize a change from this evidence.
