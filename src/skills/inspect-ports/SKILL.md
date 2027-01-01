---
name: inspect-ports
version: 1.0.0
description: Check how the surrounding system changes a component’s port connections across installations and reuse requirements on a compatible interface.
triggers:
  - compare the same component in two installations
  - find the smallest enclosing system that introduces feedback
  - check reusable interface rules for a subsystem
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Inspect ports

## When to use

Check structural paths in a proposed assembly or installed revision. The analysis reads the model only. Use the saved revision if available. Use the outermost relevant system as path and absolute component paths as focus.

## Steps

1. Call inspect_assembly once for the summary. This example asks whether a tank's level can affect storage by going through a surrounding system.

```json
{"source":"water","view":"structure","limit":4,"structure":{"ports":{"focus":"delivery","fromPort":"depth","toPort":"stored","rules":[{"from":"depth","to":"stored","expect":"no-return"}]}}}
```

2. Keep the request. Copy source to structure.expected and study to structure.expectedStudy. Read section exceptions for failed or unknown copies. Use outside for an ordered path via the nearest enclosing system and inside for the local path. Use top-level offset from next for another page. For exclusions, local-cut or host-cut lists the closed reachable set through the reported cap. Skip matrix downloads unless needed.
3. For nextCopy, set ports.first to it, retain expected, remove expectedStudy and request a fresh summary. Each page has its own study. Check every page. An incomplete family cannot pass from one page. Choose a failed copy as focus and repeat the summary for its own evidence.
4. For another rule, choose from and to IDs from section bindings. Each pair may require inside, through, either, neither, no-return, same or separate. The first five refer to positive directed walks, the last two to physical binding identity. Default direction is influence. Choose wiring for physical link direction.
5. To reuse, read section contract. Submit the returned contract as structure.contract with ports.rules omitted on the target. Start with a fresh summary. The interface must have identical IDs, kinds and units. For a large contract project bindings to id, kind, unit sorted by ID and checks to from, to, expect in order. Include format fabric1.port-rules.v1, direction and external_action_authorized false.

## Done when

Report revision, boundary, direction, coverage, failed or unknown copies, nearest level and witness ranks. Outside means a binding falls beyond the selected scope when returned as a relation. Widen the scope. A path can begin at a redirected stock. Inspect exit and return phases before claiming feedback. A path alone does not establish gain, causality or stability.
