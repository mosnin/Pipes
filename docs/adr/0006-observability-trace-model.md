# ADR 0006: Observability as a layer of the system graph

Status: proposed (2026-12-08). Part of ADR 0005.

## Context

Pipes already journals every run step (docs/run_journal.md) and Admetos
publishes OpenTelemetry spans with a closed attribute list (Admetos ADR 0029)
and carries cause and correlation on every bus event (Admetos ADR 0024).
Agents also run outside Pipes, traced by tools such as Langfuse, whose data
model is observations nested in traces, grouped in sessions, with scores and
ten observation types, and whose agent graph is inferred from nesting and
timing. The system graph needs a single trace model that maps any of these
onto its nodes and edges.

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **One trace model.** A **trace** is one execution; an **observation** is one step in it, with `id`, `traceId`, `parentId?`, `type`, `name`, `start`, `end`, `status`, `cost?` (integer micro-dollars), `usage?`, and Pipes binding attributes. Sessions group traces. **Scores** attach to exactly one trace, observation or session. This is Langfuse's model, and it maps one to one onto OpenTelemetry spans. | Adopting the common shape lets any trace source feed the graph with a thin adapter. |
| 2 | **Observation types are Langfuse's ten**: event, span, generation, agent, tool, chain, retriever, evaluator, embedding, guardrail. Each maps to a node kind for display and to a loop operation for agent loop levels (spec 5.2). | The level of an agent loop is read from which types appear inside and outside its loop span. |
| 3 | **Binding to the graph** is by attributes on the observation: `pipes.system.id`, `pipes.node.id`, `pipes.version.id`, `pipes.loop.id`, `pipes.iteration`. Pipes sets them on its own runs; external sources set them, or a person maps observation names to nodes once and the mapping is stored. These attributes are Pipes' ingest vocabulary, not additions to Admetos' span attribute list. | Binding by explicit id is exact; binding by name is a fallback that a person confirms. |
| 4 | **Three kinds of edge evidence, ranked.** Observed in a trace (parent and child); observed on the bus (an event's `causationid` names the event that caused it, ADR 0024); inferred by causal discovery (spec section 9), shown only as suggestions. | Observed edges are facts; inferred edges are hypotheses with a false discovery rate. |
| 5 | **The aggregated view** of a system is the union of its traces' observation graphs, with counts, durations and costs on nodes and edges. It is compared with the designed graph: designed but never observed, and observed but never designed, are both reported. | The gap between design and behaviour is the first thing an owner needs to see. |
| 6 | **Operational laws are checks**: Little's law, utilisation, bottleneck and waiting time (spec section 10) per node that queues work. A violation beyond its bound flags the node's data or its stationarity. | A conservation law that fails is a cheap, reliable detector of broken instrumentation. |
| 7 | **Ingest is idempotent and privacy-preserving.** Observation id is the key; a repeat is a no-op. Payload content (prompts, outputs, arguments) is not stored by the graph layer; only types, names, timings, costs, statuses and binding attributes. Content stays in the source system, linked. | Admetos' rule (ADR 0020, 0029): ids and numbers travel, content does not. |
| 8 | **Ingest sources**: Pipes' own run journal (native), OTLP over HTTP with JSON (Admetos services and any OpenTelemetry source), and a Langfuse export adapter. Each is a port in `src/domain/observability/sources/`. | No hosted vendor is required; each source is optional. |

## Consequences

- `src/domain/observability/` (trace types, ingest, aggregation, operations)
  in slices S4 and S5.
- Property tests: aggregation is invariant under reordering of observations;
  ingesting a trace twice equals ingesting it once; every observation binds to
  at most one node; Little's law holds exactly on closed windows.
- Retention follows the workspace's settings; aggregated counts outlive raw
  observations.

## Rejected

- **Storing full prompts and outputs in the graph.** Privacy and cost, and the
  graph does not need them.
- **Inferring the call graph statistically.** Traces already record it.
- **Requiring Langfuse.** It is one source among several.
