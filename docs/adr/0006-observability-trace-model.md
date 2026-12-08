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
- **As built:** the window is `observationRetentionDays` in the trust
  settings' retention policy (default 30 days, allowed 1 to 400; anything
  unreadable reads as the default). Rows are ordered by (start time, id); the
  expired rows are a prefix of that order, so the sweep finds the cut by binary
  search and deletes that range. It runs from `/api/cron/observations` and
  before every ingest; reads ignore expired rows even before the sweep, and a
  row that arrives already expired is counted and not stored. A system keeps
  at most 50,000 observations whatever the window.
- **Rollups, as built:** before a row is deleted it is rolled into its UTC
  day (`src/domain/observability/rollup.ts`). A trace is rolled whole, into the
  day its first observation started; a bus event into the day it happened. The
  cutoff is the start of a UTC day, so each day is rolled whole and once, and
  ingest refuses a row of a rolled trace, event or day (even after the window
  is lengthened). A day holds its node stats and edges (what `aggregate` gives
  for those traces and events), each event's node key so later effects still
  find their cause, and per node the exact sums behind the S5 figures: visits,
  sum and sum of squares of durations, and the same for interarrival gaps
  within the day (squares as BigInt). The rollup is written before the rows
  are removed; an interrupted pass is finished by the next, which finds the
  rows already rolled and only deletes them. The observed graph reads
  rollups plus the raw rows no rollup covers, so nothing is counted twice; it
  covers whole UTC days of trace start, and its figures (service time,
  utilisation over the days' span, both coefficients of variation, Kingman,
  the bottleneck) come from the summed sums. The exact S5 operations, with
  Little's law and its edge bound, stay computed over raw rows. Rollups have
  no expiry of their own yet; they go with their system.

## How it is built (S4)

- **Payload never enters.** Every source reader ends in
  `normalizeObservation`, which copies the fields of decision 1 and nothing
  else, so a prompt, output or argument passed along is dropped rather than
  filtered. A status message is kept only as a short reason (300 characters).
  Bus events keep id, type, source, time, cause, correlation and binding; their
  data is never read. A test ingests fixtures carrying a planted prompt and
  output and reads the persisted rows.
- **Node keys.** An observation bound to a node is keyed by it
  (`node:<id>`), an unbound one by its name (`name:<name>`), and an unbound
  trace root by `trace:<name>`: a root stands for the whole execution, so it is
  left out of the designed-versus-observed comparison. Each observation lands
  on exactly one key.
- **Edges from the trace** are Langfuse's: nesting (parent to child) and
  timing (a child to the next sibling it finished before). A step repeating
  under one parent draws a self edge.
- **A reused id with different content** keeps the first copy and is
  reported as a conflict, so a source that reuses ids cannot rewrite history.
- **Cost.** Langfuse's decimal `cost_details` are summed exactly in integer
  picodollars and rounded once, half up, to micro-dollars.
- **Binding by name.** A person's confirmed mapping (`PUT /api/observations`)
  applies to observations ingested afterwards; an explicit `pipes.node.id`
  always wins. An observation naming another system is refused, not re-bound.
- **The journal source** emits one `chain` root per run and one observation
  per completed or timed out step, typed from the node (Agent to agent, Tool
  to tool, Model to generation, Memory to retriever, routing nodes to chain).

## Rejected

- **Storing full prompts and outputs in the graph.** Privacy and cost, and the
  graph does not need them.
- **Inferring the call graph statistically.** Traces already record it.
- **Requiring Langfuse.** It is one source among several.
