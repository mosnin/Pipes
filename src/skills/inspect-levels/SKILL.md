---
name: inspect-levels
version: 1.0.0
description: Inspect selected branches of a nested system under a point limit. Preserve occurrence addresses and trace the original connections behind an aggregate link.
triggers:
  - focus a large system map on one branch
  - compare system views at multiple detail levels
  - find hidden connections across a hierarchy
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Inspect levels

## When to use

Use inspect_assembly with a saved system version or built-in example. Keep only the required branches visible. Use view impact for reachability and simulate_assembly under a separate grant for actual behavior.

## Steps

1. Send `{"source":"drive","view":"levels","levels":{"settings":{"budget":24,"pin":["cooling.pack.coil.temperature"]}}}`. For your own model replace source and pin. Pass path outside levels to inspect just one occurrence. All addresses, even inside a boundary, are absolute.
2. Carry the returned source revision as levels.expected on subsequent reads. Keep the same settings and path. Read checks, allChecks, definitions, allDefinitions, shown, internal and boundary separately. The limit counts visible points. It cannot be below minimum. It does not limit simulated variables.
3. Use priority checks (default), links or manual in settings. The first two maximize measured checks or locally defined connections, then the other count, then expanded systems. Manual opens only pinned paths. A pin opens ancestors. A fold keeps the named system closed. Release contradictory choices first.
4. Page levels.section branches for paths, costs and open, folded or inside status. Section profile returns outcomes by point limit from the required minimum. Keep limit small and pass offset at the top level. Avoid downloading the entire book.
5. Read section points for IDs. Request section links with levels.point set to an exact visible path. Use section connections with levels.bundle set to a returned link ID to inspect its original wires. IDs are local to this revision, boundary and view. Keep delayed, shared and initial connections distinct.
6. Request section mermaid only when a diagram is required. Inspect names and labels before sharing them. Reduce the point limit if needed. A folded path can contain many other dependencies.

## Done when

Report the revision, boundary, priority, point budget, pins, folds and supporting addresses. Explain omitted detail. This operation cannot change the system or authorize actions.
