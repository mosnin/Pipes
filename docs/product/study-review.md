# Independent experiment reviews

[Open the drivetrain comparison](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=experiment) and select **Compare designs**. Open **Export evidence**, save the system and record the experiment. **Create review system** replays the cases and opens a draft. In the lab the projects, workers and approvals stay in this tab.

## Decision record

An experiment is a comparison of model behavior. A system version here is a reusable plan for a team. A project is an execution of the plan. The plan can pass its scheduling tests while the candidate design is still on hold.

| Evidence from the replay | Work proposed |
| --- | --- |
| Unsupported engine, changed model or divergent cases | Stop before drafting and inspect the mismatch |
| Calculation errors, failed criteria, protocol failure, timing or drift discrepancy, regression or unchanged baseline | Investigate and document the failures |
| Missing confirmation, refinement, reserved conditions or recent coverage, including known reuse | Propose an independent replication |
| Incomplete architecture search, ambiguous calibration or unstable omitted-condition results | Challenge the design on fresh evidence |
| Confirmed result with no known overlap in recent records | Review the evidence and remaining risks |

[Architecture comparisons](architectures.md) add independent checks for affordable configurations, unexplored alternatives and common failures. [Calibrations](calibration.md) add trace provenance and parameter identification. Repeated reserved traces, indistinguishable settings, missing folds and unstable choices require further tests. The brief carries counts, references and summary error metrics. It excludes readings, equations and model labels.

The first matching row determines the action. A confirmed comparison never implies equipment safety or permission to deploy. The system records every applicable concern. It keeps the exact study ID, source, selected revision when available, engine, case counts, review action, history window and SHA-256 of the canonical study tuple. The digest detects changed evidence. It is not a signature.

Recent history is bounded to 100 records on this version in a connected workspace. The tab holds at most 80 experiments. Overlap keys use effective parameter overrides for the same source and event scenario. Missing history weakens the evidence. Reusing a condition can change a later review without changing the earlier plan. Repeating an identical request with identical evidence and policy resolves to the same stored version, even when its publication state has changed.

## What a project does

Four read-only roles check provenance, selection, validation independence and numerical stability. Studies with resource reservations add a capacity audit. An event scenario adds a protocol trace. The lead receives the independent reports and writes the requested investigation plan, replication plan or evidence report. A human reviews that document. The project cannot change a model, approve the underlying candidate, operate an actuator or launch an external workflow.

A worker gets a fixed question, a reference and scoped facts. Names, parameter paths, user notes, negative stock labels and solver errors do not become instructions. Source data stays behind the original workspace checks. Workers should cite the inspected case or report insufficient evidence. The sample team produces simulated replies.

An authorized person separately reviews publication of the team's plan. A published plan may be a pinned child in [a nested system](nested-execution.md). The project retains the approval task. The parent can have other actions and must be reviewed in full. For isolation use a wait link. A flat export contains the task descriptions but carries no verified association. Avoid sharing it if reference IDs or counts are sensitive.

## Agent contract

Use the [commission-review procedure](../../src/skills/commission-review/SKILL.md) with a workspace grant for systems read and write. In the designer profile send this object to `draft_system`, substituting the recorded study ID.

```json
{"experiment":"sx_0123456789abcdef0123456789abcdef","policy":{"parallelism":3,"budgetMicros":180000}}
```

- Only an ID and optional policy are accepted in this mode. The backend retrieves the original and repeats the study under a solver quota.
- Keep the returned version and reviewing record. Use `get_system` with an empty envelope to inspect the [route limits](route-limits.md) before spending the effort to evaluate a policy. Use a reproducible seed for `evaluate_system`.
- Separate access to a study and a project. A caller with only run read access gets project status without a review receipt. The graph places a reviews edge between the version and visible experiment. Publication links the version to the experiment in the Admetos outbox.
- Preserve both the project outcome and the original study result. A positive decision about a report does not clear a failed check. Validate a change on new conditions and record another experiment.

## Checks

The [service tests](../../tests/unit/study-review.test.ts) cover scope, identity, immutable history, counterexamples, parallel execution and the review gate. The [MCP test](../../tests/unit/cloud-mcp.test.ts) commissions a study, publishes through a human context and checks project visibility. The [sample browser test](../../tests/e2e/study-review.spec.ts) follows a failed drivetrain study through approval and returns to the original experiment. The [workspace test](../../tests/e2e/studio-workspace.spec.ts) also reloads the page and verifies the server binding.
