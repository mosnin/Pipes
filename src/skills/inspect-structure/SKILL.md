---
name: inspect-structure
version: 1.0.0
description: Inspect nested systems, trace crossings through any boundary and compare occurrences of a reusable part. Recover the wires behind a diagram link.
triggers:
  - inspect a hierarchy of installed systems
  - distinguish physical wiring from potential influence
  - compare the same part in two installations
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Inspect structure

## When to use

Work on one approved source. Use a read grant. Ask for a compact summary first, then request only the rows necessary to answer the question. Keep installation addresses and labels private.

## Steps

1. Call inspect_assembly with `{"source":"drive","view":"structure","structure":{"depth":1,"focus":"cooling.pack.coil.temperature"}}`. Substitute the supplied source and absolute focus. Set path outside structure to a containing system for a smaller diagram.
2. Carry the returned source digest as structure.expected on the next reads. Preserve path, depth, focus and direction. Restart from the summary after a revision change. Never mix item IDs from different revisions.
3. Use section ancestors for containment, children for the next layer and occurrences for other installations of the same definition or local part. Occurrences may be outside the current boundary. Compare the full paths. An occurrence is different from its definition.
4. Request incoming, outgoing or inside for actual resolved connections at focus. Wiring follows material movement. Direction influence follows the impact model. It excludes material endpoints at the environment and directs withdrawals from the flow to the affected stock. Follow shared references to the owner. Do not infer response strength or failure probability.
5. For a diagram, use section display for half-open leaf intervals and links for the directed pairs. Section wires requires link set to a returned link ID. Copy next into the top-level offset when present. Reduce limit to bound individual pages. A deeper focus opens only its ancestors beyond depth. A folded link remains inside a terminal interval.

## Done when

Report the revision, exact scope, focus, direction, relevant connections and uncertainty. Check that drawn plus folded equals boundary.inside. Each leaf position is one terminal occurrence including empty systems. Width does not measure cost or physical size. Use another study to check actual dynamics.
