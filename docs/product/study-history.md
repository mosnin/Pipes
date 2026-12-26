# Recheck a design decision

[Open the standby drivetrain](https://docs.admetos.si/pipes/lab#/studio?example=standby&view=scenarios) or [go straight to the comparison](https://docs.admetos.si/pipes/lab#/studio?example=standby&view=experiment). The preview keeps each workspace in the current tab. Export any data you need before a reload. A connected installation stores the version and study in the authorized workspace.

## A system that can lose both channels

The example uses 23 system instances. Two instances of the same drive channel have independent energy, electrical and thermal state. A common speed controller and a common load couple them. A thermal trip transfers the drive request to the reserve. A trip on the reserve while it is in use isolates both channels. The selector records the request. Inspect `backup` for engagement and `shaft.rpm` for the actual response. Setting `available` to zero removes backup torque without removing the transfer decision.

```mermaid
flowchart LR
  C[Speed controller] --> P[Primary channel]
  C --> R[Reserve channel]
  P --> S[Shared shaft]
  R --> S
  S --> C
  P -->|Temperature| I[Transfer and restart logic]
  R -->|Temperature| I
  I -->|Enable| P
  I -->|Enable| R
```

Choose **Repeated trips and recovery**. The default case trips three times and blocks three restart attempts while the primary is hot. The separate finite state check finds 13 reachable states and all six requirements pass. It has no equations for heat or torque. Read the temperature trace and numerical criteria separately.

The scenario clock is 25 ms. The software samples sensors at the same rate during both 25 ms and 12.5 ms integration. The plant assumes ideal switching and simplified decoupled windings. Both channels share the same controller. This educational simulation cannot validate installation safety, transfer transients or equipment reliability.

## Challenge the assumption

Run `node scripts/verify-standby.mjs` to rebuild the [paired challenge](review/standby.json). The first six groups contain 360 integrations across 6 resistances, 5 loads, 3 scenarios, 2 availability settings and 2 step sizes. Two additional integrations force a low thermal capacity of 10 J/K on the reserve. They expose a loss of final speed and tracking after reserve trips.

| Trip policy | Without standby torque | With standby torque |
| --- | ---: | ---: |
| One injected trip | 30/30 | 30/30 |
| One measured trip | 4/30 | 30/30 |
| Repeated measured trips | 0/30 | 8/30 |

Counts require all numerical targets and event expectations at both steps. The check also requires the same order and outcomes, time differences within 25 ms, no forbidden modes or negative stocks and relative drift at most 1% across readings. The recurring case with standby missed tracking in 21 conditions, final speed in 12, command expectations in 7 and drift in 1. Criteria overlap. A single successful recovery can hide reserve heating over subsequent cycles. These cases are a fixed challenge grid with no probability weights. Reusing this grid for tuning consumes its value as independent evidence.

## Record, replay and review

1. Choose **Transfer on a measured trip**, then **Compare designs**. The default suggestion removes standby torque and minimizes the worst tracking error after feasibility checks. Review the two reserved load cases. Run the comparison. The baseline remains selected, so this is evidence against a change.
2. Under **Export evidence**, save the source version and choose **Record experiment**. The system repeats the study from the saved source. Repeating the same request returns the same record. Select **Recheck results** to recompute it without writing.
3. Choose **View evidence in graph**. Follow **evaluates** to the source assembly. **selects** appears when the content of an improved design matches a saved version in the current window. The edge alone grants no approval. A draft can still fail reserved cases.
4. To explore reuse, change the objective or grid, keep a reserved condition and record a second study on the same version. The source now counts both studies, but counts the shared condition once under distinct conditions. If that condition appears in design in either study, the graph flags that too. Test fresh cases before claiming improvement.

## Contracts and limits

The [ledger](../../src/domain/studio/ledger.ts) binds a study ID to its workspace, engine, source digest and normalized specification. The [service](../../src/domain/studio/service.ts) recomputes the evidence before recording. It stores a compact index with per-condition fingerprints. Within a source version and scenario, setting a parameter to its default or reordering the keys does not change a condition. The public graph response omits the fingerprints, parameters and raw series. The graph covers the latest 80 records of each kind by default. Older experiments can lack condition tracking. Counts do not detect correlations or equivalent settings on renamed or modified models.

A signed-in reader can POST `{"recheck":"<study ID>"}` to `/api/studio`. A studio agent uses `inspect_experiment` with the study ID and `view` set to `replay`. A result of `matched` means the saved source, experiment identity, trial values, event tuples, candidate list, verification and decision reproduce. Compare `issues`, `differences` and the zero-based `first` index for a mismatch. An unsupported engine prevents reproduction. The server applies a compute limit. Storage permissions are separate from read access. A replay uses the same engine and cannot detect a shared modeling error.

The [review procedure](../../src/skills/review-experiment/SKILL.md) uses a workspace grant with `systems:read` for replay and both `systems:read` and `runs:read` for graph inspection. Through Admetos prefix tool names with `pipes_`. Local [MLflow](../../connectors/mlflow/README.md) imports are optional. The graph never sends data to a tracker on its own.
