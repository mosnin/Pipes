# ADR 0006: Observability as a layer of the system graph

Status: proposed (2026-12-08). Part of ADR 0005.

## Context

Pipes already journals every run step (docs/run_journal.md) and Admetos
publishes OpenTelemetry spans with a closed attribute list (Admetos ADR 0029)
and carries cause and correlation on every bus event (Admetos ADR 0024).
Agents also run outside Pipes, traced by tools such as Langfuse, whose data
model (read directly, dossier §1.3) is observations nested in traces, traces
optionally grouped in sessions, ten observation types, four log levels, and
scores attached to exactly one trace, observation, session or dataset run.
Langfuse infers an agent graph from nesting and timing and draws it per trace
in two views: aggregated (one node per step name, loops as cycles) and
expanded (one node per call, unrolled into a DAG). The system graph needs a single trace model that maps any of these
onto its nodes and edges.

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **One trace model, with Langfuse's field names.** A **trace** is one execution; an **observation** is one step in it, with `id`, `traceId`, `parentObservationId?`, `type`, `name`, `startTime`, `endTime`, `level` (`DEBUG`, `DEFAULT`, `WARNING` or `ERROR`; Langfuse has no separate status field, so a failed step is `ERROR`), `statusMessage?`, `sessionId?`, `usageDetails?` (token counts by kind), `costMicroUsd?` (integer micro-dollars; Pipes' one departure, since Langfuse's `costDetails` are decimal dollars and money here is never a float) and Pipes binding attributes. Sessions group traces; a session id is US-ASCII under 200 characters, as in Langfuse. **Scores** attach to exactly one of a trace, an observation, a session or an eval run (Langfuse's dataset run), with `name`, `value?`, `stringValue?`, `dataType` (`NUMERIC`, `CATEGORICAL`, `BOOLEAN`, `TEXT`), `source` (`API`, `EVAL`, `ANNOTATION`), `comment?` and `configId?`. Langfuse is built on OpenTelemetry, so the model maps onto OpenTelemetry spans. | Adopting the common shape lets any trace source feed the graph with a thin adapter, and a Langfuse export maps field for field. |
| 2 | **Observation types are Langfuse's ten**: event, span, generation, agent, tool, chain, retriever, evaluator, embedding, guardrail. Each maps to a node kind for display and to a loop operation for agent loop levels (spec 5.2). As in Langfuse, a trace is treated as agentic, and gets an agent graph, when it holds a type other than span, event or generation. | The level of an agent loop is read from which types appear inside and outside its loop span. |
| 3 | **Binding to the graph** is by attributes on the observation: `pipes.system.id`, `pipes.node.id`, `pipes.version.id`, `pipes.loop.id`, `pipes.iteration`. Pipes sets them on its own runs; external sources set them, or a person maps observation names to nodes once and the mapping is stored. These attributes are Pipes' ingest vocabulary, not additions to Admetos' span attribute list. | Binding by explicit id is exact; binding by name is a fallback that a person confirms. |
| 4 | **Three kinds of edge evidence, ranked.** Observed in a trace (parent and child); observed on the bus (an event's `causationid` names the event that caused it, ADR 0024); inferred by causal discovery (spec section 9), shown only as suggestions. | Observed edges are facts; inferred edges are hypotheses with a false discovery rate. |
| 5 | **Two views, as Langfuse draws them, and one more.** For one trace: **expanded** (one node per call, loops unrolled into a DAG in execution order) and **aggregated** (one node per bound graph node, or per step name when unbound, with repeat counts and loops drawn as cycles). For a system: the aggregated view taken over every trace in a window, with counts, durations and costs on nodes and edges, compared with the designed graph; designed but never observed, and observed but never designed, are both reported. | Langfuse's two views answer "what ran" and "what shape is it"; the window view, which Langfuse does not draw, answers "does the system behave as designed", the first thing an owner needs to see. |
| 6 | **Operational laws are checks**: Little's law, utilisation, bottleneck and waiting time (spec section 10) per node that queues work. A violation beyond its bound flags the node's data or its stationarity. | A conservation law that fails is a cheap, reliable detector of broken instrumentation. |
| 7 | **Ingest is idempotent and privacy-preserving.** Observation id is the key; a repeat is a no-op. Payload content (prompts, outputs, arguments) is not stored by the graph layer; only types, names, timings, costs, levels and binding attributes. Content stays in the source system, linked. | Admetos' rule (ADR 0020, 0029): ids and numbers travel, content does not. |
| 8 | **Ingest sources**: Pipes' own run journal (native), OTLP over HTTP with JSON (Admetos services and any OpenTelemetry source), and a Langfuse export adapter that reads the export's `core`, `basic` and `usage` field groups (snake case: `parent_observation_id`, `start_time`, `status_message`, `cost_details` and so on) and converts `cost_details` to integer micro-dollars. Each is a port in `src/domain/observability/sources/`. | No hosted vendor is required; each source is optional. |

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
