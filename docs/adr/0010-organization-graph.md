# ADR 0010: The organization graph and its map

Status: withdrawn (2026-12-14). The map and its graph library were removed; see the status line of the spec. Was: proposed (2026-12-08). Part of ADR 0005. Spec:
[docs/specs/org-graph-theory.md](../specs/org-graph-theory.md). Extends
[system-graph-admetos.md section 6](../specs/system-graph-admetos.md).

## Context

Each app's inside is an S3 system graph, but nothing shows how the whole
organization interlinks: which apps, teams, people and agents hand work to
each other, which loops run across them, where the bottlenecks and single
points of failure are. A team needs a map of how its agents run, and that map
has to be true (built from what the platform already records), readable by a
person, and safe to show (one workspace only).

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **One graph per workspace, built on S2 and S3.** System nodes, wires and nesting are the apps' published S3 graphs, addressed `urn:admetos:pipes:system_node:<sgv id>.<path>`. The org level adds only apps, teams, people, mandates and claims. Every wire is an S2 wire and passes rule P1 or is refused with a reason. | One model, not two; an address that never changes under a published version. |
| 2 | **Sources behind one interface.** `OrgGraphSource.load(workspaceId)` returns manifests, structure, systems and counts; a fixture backs mock mode, an empty source the provider until the bus feed exists. Only counts are read from the bus. | Provider-neutral, deterministic offline tests, no event data stored. |
| 3 | **A pure graph library** (`src/domain/graph`): components, cycles, feedback sets, dominators, cut points, centralities, communities, max flow, critical path, motifs, reach. Deterministic, property-tested against brute force with a fixed seed. | The questions people ask of an organization are graph questions with known answers. |
| 4 | **Views chosen by question.** Thirteen layouts from the reference sheet, each answering one question with one algorithm, computed on the server as plain data and drawn with tokens. Circled Globe and Sphere are skipped (3D, ADR 0009). | A layout without a question is decoration. |
| 5 | **Loops drawn the system dynamics way**: R and B by sign product, `+` and `-` on each hop, two bars across a delay, and a suggested place to break each loop from the feedback arc set. | People read loops this way already (Sterman). |
| 6 | **Text first.** Every view has a summary, a node table and a loop table; nodes are links with names; phones get a compact drawing and the same tables. | Keyboard and screen reader users get the same answers. |
| 7 | **The map reads only.** It never promotes, grades or approves; evals and promotions stay where ADR 0007 and Govern put them. | Governance stays outside the loop it governs. |

## Consequences

- `src/domain/orggraph`, `src/domain/graph`, `src/components/orgmap`, the
  `/map` route and a nav entry.
- The provider source returns an empty graph until manifests and bus counts
  are wired (roadmap S13).
- Cycle finding is capped (400 loops, 12 hops); the map says when it was.

## Rejected

- **A separate org model beside S3.** Two models drift.
- **Client-side force layouts.** Not deterministic between renders, and slow on phones.
- **Colour for polarity or kind alone.** Shapes, dashes and labels carry them; colour adds to them.
