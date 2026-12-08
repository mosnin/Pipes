# ADR 0008: Fractal recursion and the composition algebra

Status: proposed (2026-12-08). Part of ADR 0005. Formal model: spec sections
1 to 4.

## Context

The owner describes an autonomous company as a network of recursive systems,
like a fractal. Beer's Viable System Model gives the management meaning: every
operational unit of a viable system is itself a viable system with the same
five functions. Category theory gives the mathematical meaning: open dynamical
systems form an algebra on the operad of wiring diagrams, so wiring systems
together yields a system, and wiring in stages equals wiring at once. Pipes'
schema already has `Subsystem` nodes, ports and `parentSubsystemNodeId`, and
ADR 0004 has system nodes with ports and a `flatten` analysis, but no stated
laws.

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **Every primitive system is a Moore machine**: its outputs depend on its state, not on its current input. | It is the condition under which feedback wiring is well defined; the alternative is the algebraic loop ADR 0004 already refuses. |
| 2 | **Directed composition is by wiring diagrams**; each inner input has exactly one source; ports are typed by kind, unit and schema; material does not fan out. | Typing and single sources make composition a function, not a negotiation. |
| 3 | **Undirected composition is by shared stocks**, drawn on the common parent's boundary. | Systems that draw on one budget are coupled by a stock, not a message. |
| 4 | **Laws L1 to L7** (identity, associativity, equivariance, nested equals flattened, typing preserved, material conserved, shared-stock equations add) are property-tested with fast-check, seed 20261208, on random diagrams and systems. | The laws are the product's promise that opening a node never contradicts the level above. |
| 5 | **Recursion is unbounded in depth and well founded**: the expansion relation is a finite tree; self-similar structure is expressed by templates instantiated at many levels, and a self-instantiating template carries a strictly decreasing depth. | Infinite regress cannot be stored or simulated; fractal structure can. |
| 6 | **The VSM is a typed role on nodes**, with a completeness lint labelled heuristic, and one enforced rule: a policy (`s5`) node is never inside the expansion of what it governs. | The design model is useful; only the governance rule is load-bearing enough to enforce. |
| 7 | **"Fractal" means structural self-similarity only.** No biological scaling law is assumed of organisations. | The evidence does not support it (research dossier §6). |
| 8 | **Plan level is a property of recursion level** (spec section 12): strategic plans belong to VSM Systems 5 and 4, tactical to System 3, operational to System 1, relative to the parent being viewed. Review cadences obey time scale separation (rules PC1, PC2); each cascade step states an expectation the level above grades; only persistent misses escalate (CUSUM and confidence-sequence triggers with dead bands). | Anthony's three levels and Beer's systems describe the same division of labour; singular perturbation theory says nested loops stay stable when far enough apart in speed. The mapping itself is a design choice, argued in the spec. |

## Consequences

- `src/domain/systemgraph/` (ports, system, wiring, compose, recursion,
  vsm) in slices S2, S3 and S16.
- ADR 0004 models plug in as primitive systems through an adapter; their
  `flatten` analysis becomes an instance of the general flatten, and must
  agree with it (a test).
- Performance budget: L-system generated graphs of depth 12 and 10,000
  primitives flatten in under one second.

## Rejected

- **Mealy machines as primitives** (outputs depending on current input): they
  make feedback composition partial.
- **Free-form nesting without port typing**: it cannot guarantee conservation
  or nested-equals-flattened.
- **Depth limits as the answer to recursion**: a fixed limit is arbitrary; well
  foundedness is the real requirement.
