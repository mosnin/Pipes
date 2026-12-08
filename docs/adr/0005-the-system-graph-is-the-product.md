# ADR 0005: The system graph is the product

Status: proposed (2026-12-08). Builds on ADR 0004 (system dynamics graphs).
Thesis: [docs/vision/system-graph.md](../vision/system-graph.md). Formal model:
[docs/specs/system-graph-math.md](../specs/system-graph-math.md).

## Context

Pipes stores workflows that agents walk and loops that pursue objectives.
ADR 0004 adds system dynamics models: stocks, flows, feedback loops and
simulation. Each of these is a picture of part of how a company works, and
none of them can be placed inside another, observed against what actually
ran, or improved on evidence. The owner's direction is that Pipes turns many
independent, interconnected systems into one system graph with observability
and evals, in which every node is a system or a repeatable process, systems
nest without limit, and systems improve themselves through loop evals and
system evals.

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **The system graph is Pipes' central object.** A node is a system with typed ports (material, information, control, evaluation; with units) and either a primitive behaviour or an expansion into a system graph. Workflows, loops, dynamics models, agents and external products are kinds of primitive behaviour. | One object that everything else is an instance of is what lets the parts compose. |
| 2 | **Composition follows the operad of wiring diagrams** (Spivak; Vagner, Spivak and Lerman), with shared stocks for undirected composition (Baez et al.). The laws in the spec (L1 to L7) are property-tested. Details: ADR 0008. | "A system of systems is itself a system" must be a theorem the code obeys, not a drawing convention. |
| 3 | **Observability is a layer of the graph, not a separate product.** Runs map onto nodes and edges; operational laws are checked against them. Details: ADR 0006. | A system graph that does not show what happened is a diagram. |
| 4 | **Evals are nodes, and improvement is a governed loop.** Details: ADR 0007. | Improvement without held-out evidence and outside governance degrades by Goodhart's law. |
| 5 | **Science is labelled.** Every analysis ships with its status from the research dossier (established, emerging, speculative). Speculative ideas ship only as features labelled exploratory, and never as inputs to a promotion decision. | The owner asked for rigour; a label is how a reader tells a theorem from an analogy. |
| 6 | **Existing records keep their meaning.** A Pipes `system` (a workflow design) stays a system node whose behaviour is a workflow; `loop` and `loop_version` stay as they are (docs/loops.md); ADR 0004's `system_model` is a system node whose behaviour is a dynamics model. Nothing is migrated in place. | The graph is a superset; existing runs, versions and links remain valid. |
| 7 | **No new Admetos universal kind.** Systems are `document`, runs `run`, eval outcomes `claim` (ADR 0030 in Admetos). Details: [system-graph-admetos.md](../specs/system-graph-admetos.md). | Kinds are closed in Admetos for good reason; the graph needs none. |

## Consequences

- A new domain area, `src/domain/systemgraph/`, with `observability/`,
  `evals/`, `improvement/`, `stability/`, `discovery/` and `scaling/` beside it,
  built in the slices of [docs/roadmap/system-graph.md](../roadmap/system-graph.md).
- Every slice proves its laws with fast-check property tests, seed 20261208.
- The editor gains semantic zoom across levels (ADR 0009).
- Pipes' product description changes from "workflows and loops" to "the
  system graph of a company, with its workflows and loops inside it". The
  marketing and docs change when the first visible slice ships, not before.

## Rejected

- **A knowledge graph with metrics attached.** It cannot simulate, has no
  notion of feedback or delay, and cannot tell whether a change helped.
- **One flat graph per workspace.** Without nesting, a company's graph is
  unreadable past a few hundred nodes and cannot express that a team is made of
  agents.
- **Adopting a general graph database as the store.** Composition laws are
  about typed ports and substitution, which a graph database does not enforce;
  the store stays Pipes' documents with content-hashed versions.
