# Observed map and replay

A workflow is a design. Its runs are what actually happened. The observed map
puts the two side by side, and a replay asks how a changed design would have
done on the same history before anyone releases it.

## The observed map

`/systems/{id}/observed`, `GET /api/systems/{id}/observed`, and the MCP tool
`get_observed_map` (`systems:read`). Built by `observedMap` in
`src/domain/observed/map.ts` from the run journal: the newest 500 runs of the
workflow, whatever version they ran.

- **Steps**: every step in the design now, with how often runs entered it, how
  many runs did, and how many failed runs stopped there. A step no run entered
  is listed in `unseenSteps` ("never seen" on the page).
- **Routes**: every route in the design with the number of times a run took
  it. `unseenRoutes` lists those never taken.
- **Not in the design**: hops runs made that the design has no route for. A
  person sending work back (`sent_back`), or a route a run took under an older
  version that the design no longer has (`not_in_design`). Steps runs entered
  that the design no longer has are `retiredSteps`.
- With no runs, the unseen lists are empty and the page says it shows the
  design only. Annotation and reference nodes are not steps and are left out.

### Other apps (the Admetos Graph)

When the workspace mirrors an Admetos org and the bus settings are present
(docs/admetos.md), the map also reads the Admetos Graph
(`GET /v1/graph/neighbours`, Admetos ADR 0067) around the workflow's URN, two
hops deep, with a machine token scoped `events:read`
(`src/lib/admetos/graph.ts`, the same client shape as Scalar's signals reader).
Records from other apps that link to the workflow are listed with their app and
relation; Pipes' own records and `same_as` links are left out.

- Not configured: the map is Pipes' own runs only, and says so.
- Configured but the Graph does not answer, refuses or answers in a shape Pipes
  cannot read: the page says other apps are not shown and why. The map itself
  never fails because of the Graph.

## Replay

`POST /api/systems/{id}/replays` (`workflows.edit`), the page's "Replay the
design" button, and the MCP tool `replay_workflow_version` (`systems:write`).
Body: `{ loopVersionId }` to replay a loop version's pinned workflow,
`{ versionId }` for a stored workflow version, or nothing for the design as it
stands.

`src/domain/observed/replay.ts` replays the newest 200 finished runs through
the candidate with the real run engine, in memory, with no external calls:

- Each replay starts at the step the recorded run started at (a run can be
  started at a later step). If the candidate no longer has that step, the
  replay stops as **stuck** with `start_step_removed`.
- Each recorded step's outcome, output, route choice, cost and time are fed
  back in order. A step the history never reached under the candidate has no
  recorded outcome, so that replay ends **stuck** with `no_recorded_outcome`.
- A step a rail closed (a timeout, a deadline or a step budget) was never answered: its
  recorded "failure" was written by the engine. Its timing can trip the
  candidate's rails; when they do not close it, the replay stops with
  `no_recorded_outcome`. When the candidate's output contract turns a recorded
  success into a failure, the failure picks the route, not the recorded one.
  The table at the top of `src/domain/observed/replay.ts` lists every field of
  a recorded step and whether replay may reuse it.
- An approval counts only when a person's decision is on record, and a
  person's decision is never replayed as a performer's completion. A step that is
  a human approval in the candidate but was not when the run happened has none,
  so the replay stops as stuck rather than assuming it was approved.
- The candidate's rails apply through the same functions the run service uses
  (`src/domain/rails/gate.ts`): `expire` for step timeouts and the run deadline,
  `gateComplete` for allowed outcomes, output contracts and cost limits, and
  `enforceStepBudget` for the step budget. A completion the rails refuse leaves
  the replay stuck with the rail's code, as it would leave the real run waiting.
- The baseline is replayed the same way, so the comparison is like for like:
  for a loop version, the loop's active version; otherwise the version the
  newest finished run used ("Running now").

The comparison (`compareReplays`) is **improved** when nothing got worse and
something got better (more completed, fewer failed or stuck, lower cost when
costs are declared, higher throughput), **regressed** when anything got worse,
**unchanged** otherwise, and **no history** with nothing to replay. Cost is
compared only when the history reports costs or the version sets a cost budget.

A replay's id is `<systemId>.rpl_<hash>` over the candidate, the baseline and
the runs replayed, so the same request returns the stored replay instead of a
second one. Replays are stored as `workflow_replay` documents (no migration).
`GET /api/systems/{id}/replays` lists them; `get_replay` reads one over MCP.

### Grading with Poggle

When `POGGLE_URL`, `POGGLE_API_TOKEN` and `POGGLE_REPLAY_SUITE` are set
(`src/lib/poggle.ts`), the replay is sent to Poggle's `POST /api/v1/verify`
with the replay's URN, the suite, and its outputs (verdict and deltas, counts
only). Poggle's pass, hold or fail is stored with the replay. Unset, or when
Poggle does not answer, refuses, or answers in a shape Pipes cannot read, the
replay is recorded **ungraded** with the reason. A replay is never blocked by
grading.

| Variable | Notes |
|---|---|
| `POGGLE_URL` | Optional. Poggle's base URL; https, or http on localhost. |
| `POGGLE_API_TOKEN` | Optional. A Poggle token with `evals:write`. |
| `POGGLE_REPLAY_SUITE` | Optional. The Poggle suite that judges replays. |

### Event

Each new replay publishes `com.admetos.pipes.simulation.result` through the
outbox, in the same commit that stores it. Subject
`urn:admetos:pipes:simulation:<id>`, card `{is: "run", title: "Replay of
<workflow>", state: "succeeded"}`, links `about` the workflow and, for a loop
version, the loop version. Data is counts, the verdict and the grade; never a
run's inputs, outputs or notes. `/o/simulation/<id>` opens the replay on the
observed page.

## The release gate (opt in)

Activating a loop version (`POST /api/loops/{loopId}` with `action` `activate`)
takes `requireReplay: true`. With it, a version whose workflow differs from the
active one is activated only if a replay exists of that loop version, measured
against what the loop runs now (its active version, or with none, the version
of the newest finished run), and that replay is **improved** with no
verification gate **failing** it; otherwise the request answers 409
`release_gate` with the reason. A replay against an older active version, or
one made for another loop pinning the same workflow, is not evidence for this
release. Without `requireReplay`, activation behaves exactly as before: nothing
existing is blocked.

## Tests

`tests/unit/observed.test.ts` covers the map, the replay and comparison, the
Graph layer and its HTTP reader against a fake, the Poggle grader against a
fake, the stored replay and its event, and the release gate.
