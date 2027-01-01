# Fabric1 · blueprint 20

How can people and agents model a system, test a change and reuse a reviewed result?

## Record and replay a reviewed run. · Workflow owner

**first_run** · A procedure needs a repeatable result.

~~~mermaid
flowchart TD
  scope["Engineering review · Organization rollout pending"]
  scope -.-> n0
  n0["Admetos Accounts · Organization and identity"]
  n1["Fabric1 · Templates and exchange"]
  n0 --> n1
  n2["Fabric1 · Workflow editor"]
  n1 --> n2
  n3["Fabric1 · Workflow controls"]
  n2 --> n3
  n4["Fabric1 · Workflow runs"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n6["Fabric1 · Observed paths and replay"]
  n5 --> n6
  n6 --> q{"Did the reviewer approve?"}
  q -->|"Yes"| b0["Continue the selected branch"]
  q -->|"No"| b1["Stop or return for changes"]
~~~

**Interruption** · A reviewer goes offline. Wait at the approval. Return to the same run from the inbox.

**Proof** · The run retains its input, version and decision.

**Yes** · An approved event names the run → Continue the selected branch

**No** · A rejection or no decision → Stop or return for changes

**Admetos Accounts** · PKCE, state and a local return path → Workflows. Sign in again through Accounts.

## Reuse a working graph across jobs. · Builder

**compose** · A team wants to turn an existing procedure into a system.

~~~mermaid
flowchart TD
  n0["Fabric1 · Templates and exchange"]
  n1["Fabric1 · Agent builder"]
  n0 --> n1
  n2["Fabric1 · Workflow editor"]
  n1 --> n2
  n3["Fabric1 · Reusable systems"]
  n2 --> n3
  n4["Fabric1 · Agent design"]
  n3 --> n4
  n5["Fabric1 · Scheduling simulations"]
  n4 --> n5
  n5 --> q{"Do all required tests have evidence?"}
  q -->|"Yes"| b0["Offer the candidate for review"]
  q -->|"No"| b1["Inspect failing cases and keep the baseline"]
~~~

**Interruption** · A referenced version changes. Keep the original version. Review the change and run the suite again.

**Proof** · A tested candidate references the right sources.

**Yes** · Held-out checks and budgets pass → Offer the candidate for review

**No** · A regression, unknown answer or overspend → Inspect failing cases and keep the baseline

## Complete work within a scoped grant. · External agent

**delegate** · An authenticated client asks for the next task.

~~~mermaid
flowchart TD
  n0["Admetos · MCP gateway"]
  n1["Fabric1 · Admetos MCP and skills"]
  n0 --> n1
  n2["Fabric1 · Agent design"]
  n1 --> n2
  n3["Fabric1 · Fleet dispatch"]
  n2 --> n3
  n4["Fabric1 · Workflow runs"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n5 --> q{"Is this performer still authorized?"}
  q -->|"Yes"| b0["Complete the task once"]
  q -->|"No"| b1["Return control to the operator"]
~~~

**Interruption** · A request times out. Do not repeat the external action. Read the committed task and reconcile its receipt.

**Proof** · A receipt records the task and its effects.

**Yes** · Current lease and valid workspace grant → Complete the task once

**No** · Revocation or a stale attempt → Return control to the operator

**Admetos** · Organization, agent token and tool name → Project status. Check the installed manifest and scopes.

## Distinguish measured outcomes from predictions. · Operator

**observe** · A team sees a changed success rate.

~~~mermaid
flowchart TD
  n0["Fabric1 · System models"]
  n1["Fabric1 · Telemetry and traces"]
  n0 --> n1
  n2["Fabric1 · Graph of work"]
  n1 --> n2
  n3["Fabric1 · Observed paths and replay"]
  n2 --> n3
  n4["Fabric1 · Scheduling simulations"]
  n3 --> n4
  n4 --> q{"Are the cohorts comparable?"}
  q -->|"Yes"| b0["Inspect the outcome change"]
  q -->|"No"| b1["Gather matching evidence first"]
~~~

**Interruption** · A trace arrives late. Hold conclusions on incomplete data. Reopen the run from its recorded id.

**Proof** · Comparable versions, coverage and unknowns are visible.

**Yes** · Matching versions and case definitions → Inspect the outcome change

**No** · Different inputs or missing data → Gather matching evidence first

## Set the limits and share a reviewed design. · Workspace administrator

**govern** · A new team needs a safe operating envelope.

~~~mermaid
flowchart TD
  n0["Fabric1 · Workspace and plans"]
  n1["Fabric1 · Workflow controls"]
  n0 --> n1
  n2["Fabric1 · Agent builder"]
  n1 --> n2
  n3["Fabric1 · Reviewed handoff"]
  n2 --> n3
  n3 --> q{"Does this role permit the action?"}
  q -->|"Yes"| b0["Export the handoff"]
  q -->|"No"| b1["Request a new review"]
~~~

**Interruption** · A package changes after review. Invalidate the decision. Compare and export the current reviewed package.

**Proof** · The chosen role and policy restrict changes.

**Yes** · Current role and a matching review → Export the handoff

**No** · An expired grant or superseded version → Request a new review

## Recover a task without repeating an action. · Operator

**recover** · A worker stopped returning updates.

~~~mermaid
flowchart TD
  n0["Fabric1 · Fleet dispatch"]
  n1["Fabric1 · Reconcile interrupted work"]
  n0 --> n1
  n2["Fabric1 · Telemetry and traces"]
  n1 --> n2
  n3["Fabric1 · Approvals and recovery"]
  n2 --> n3
  n3 --> q{"Is there a receipt?"}
  q -->|"Yes"| b0["Record its reference and continue"]
  q -->|"No"| b1["Hold until a person verifies"]
~~~

**Interruption** · The lease expires. Hold uncertain work. Confirm whether an external effect occurred.

**Proof** · One committed result per attempt and an attributed review.

**Yes** · The provider confirms the effect → Record its reference and continue

**No** · No reliable outcome → Hold until a person verifies

## Recover the source run even if the projection is unavailable. · On-call operator

**respond** · A new interruption needs attention.

~~~mermaid
flowchart TD
  n0["Fabric1 · Live updates and notifications"]
  n1["Fabric1 · Telemetry and traces"]
  n0 --> n1
  n2["Fabric1 · Graph of work"]
  n1 --> n2
  n3["Fabric1 · Private graph projection"]
  n2 --> n3
  n4["Fabric1 · Workflow runs"]
  n3 --> n4
  n4 --> q{"Is the displayed information current?"}
  q -->|"Yes"| b0["Inspect the run and respond"]
  q -->|"No"| b1["Refresh from the workspace"]
~~~

**Interruption** · The projection lags. Ignore stale derived state. Reopen from the native record.

**Proof** · State and version are confirmed from the authoritative store.

**Yes** · Source record and revision match → Inspect the run and respond

**No** · A stale or absent projection → Refresh from the workspace

## Reuse a published component and control which result crosses its boundary. · System designer

**handoffs** · Two services depend on the same reviewed result.

~~~mermaid
flowchart TD
  n0["Fabric1 · Reusable systems"]
  n1["Fabric1 · Nested execution"]
  n0 --> n1
  n2["Fabric1 · Decisions and routes"]
  n1 --> n2
  n3["Fabric1 · Route limits"]
  n2 --> n3
  n4["Fabric1 · Projects and tasks"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n5 --> q{"Can both instances finish inside the limit?"}
  q -->|"Yes"| b0["Submit the composed version for review."]
  q -->|"No"| b1["Keep the old release in use."]
~~~

**Interruption** · An exit is ambiguous or exceeds a cap. Do not substitute the most recent draft. Resolve the port or budget conflict and evaluate a new composition.

**Proof** · Pinned versions, exact ports and per-instance costs.

**Yes** · All active paths have compatible ports and budget. → Submit the composed version for review.

**No** · An exit is ambiguous or exceeds a cap. → Keep the old release in use.

## Choose between an agent, a majority and a typed rule. · Service lead

**routing_review** · A classification agent disagrees with reviewed outcomes.

~~~mermaid
flowchart TD
  n0["Fabric1 · Reusable systems"]
  n1["Fabric1 · Decisions and routes"]
  n0 --> n1
  n2["Fabric1 · Field rules"]
  n1 --> n2
  n3["Fabric1 · Answer tests"]
  n2 --> n3
  n4["Fabric1 · Bounded test access"]
  n3 --> n4
  n5["Fabric1 · Repeated decisions"]
  n4 --> n5
  n6["Fabric1 · Evaluate rule changes"]
  n5 --> n6
  n7["Fabric1 · Observed outcomes"]
  n6 --> n7
  n8["Fabric1 · Scheduling simulations"]
  n7 --> n8
  n8 --> q{"Does the change improve the service?"}
  q -->|"Yes"| b0["Request a release decision."]
  q -->|"No"| b1["Retain the control and isolate the affected cases."]
~~~

**Interruption** · A policy changed while testing or an important group regressed. Stop when a grant expires. Get a new test decision and use independent cases.

**Proof** · Held-back score and a separate fresh-case result.

**Yes** · Fresh gains cover regressions and added cost. → Request a release decision.

**No** · A policy changed while testing or an important group regressed. → Retain the control and isolate the affected cases.

## Check that a schedule fits role limits. · Fleet operator

**load_review** · A team has a queue of repeated objectives.

~~~mermaid
flowchart TD
  n0["Fabric1 · Memory and decisions"]
  n1["Fabric1 · Schedules and webhooks"]
  n0 --> n1
  n2["Fabric1 · Standing objectives"]
  n1 --> n2
  n3["Fabric1 · Projects and tasks"]
  n2 --> n3
  n4["Fabric1 · Fleet dispatch"]
  n3 --> n4
  n5["Fabric1 · Fleet sizing"]
  n4 --> n5
  n6["Fabric1 · Schedule replay"]
  n5 --> n6
  n7["Fabric1 · Observed outcomes"]
  n6 --> n7
  n7 --> q{"Can the team meet its deadline?"}
  q -->|"Yes"| b0["Pilot a limited release and measure it."]
  q -->|"No"| b1["Reduce concurrency or reschedule the work."]
~~~

**Interruption** · A burst lacks enough reviewers. Pause future dispatch. Check stale leases, reproduce the workloads and confirm the new timing evidence.

**Proof** · A repeatable workload, pool settings, limitations and observed outcomes.

**Yes** · The modeled pool fits the target and cost ceiling. → Pilot a limited release and measure it.

**No** · A burst lacks enough reviewers. → Reduce concurrency or reschedule the work.

## Rebuild a reviewed draft in the receiving workspace. · Procedure owner

**interchange** · A procedure exists in another tool.

~~~mermaid
flowchart TD
  n0["Fabric1 · Checklists and approvals"]
  n1["Fabric1 · System import and export"]
  n0 --> n1
  n2["Fabric1 · Reviewed handoff"]
  n1 --> n2
  n3["Fabric1 · Reusable systems"]
  n2 --> n3
  n4["Fabric1 · Scheduling simulations"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n5 --> q{"Did the translation preserve the intended controls?"}
  q -->|"Yes"| b0["Publish only after evaluation."]
  q -->|"No"| b1["Map it to a manual step or leave it outside the system."]
~~~

**Interruption** · A step has no supported equivalent. Never execute an imported claim of approval. Check references and re-evaluate in the receiving workspace.

**Proof** · A validated plan, mapped bindings and human review.

**Yes** · The task owner verifies all gates and inputs. → Publish only after evaluation.

**No** · A step has no supported equivalent. → Map it to a manual step or leave it outside the system.

## Follow a component through continuous and discrete changes. · System engineer

**modeling** · A coupled process has unexplained transitions.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · State machines"]
  n0 --> n1
  n2["Fabric1 · System scenarios"]
  n1 --> n2
  n3["Fabric1 · Simulation studies"]
  n2 --> n3
  n4["Fabric1 · Experiment history"]
  n3 --> n4
  n5["Fabric1 · Independent experiment reviews"]
  n4 --> n5
  n5 --> q{"Can the proposed change be defended?"}
  q -->|"Yes"| b0["Derive a candidate for review."]
  q -->|"No"| b1["Retain the event and its counterexample."]
~~~

**Interruption** · The design fails a reserved condition. Keep the last validated design. Replay both steps, isolate the first divergence and commission review.

**Proof** · Versions, units, traces, reserved cases and the original failed assertions.

**Yes** · The reserved conditions and both step sizes agree. → Derive a candidate for review.

**No** · The design fails a reserved condition. → Retain the event and its counterexample.

## Choose an architecture and price shared obligations. · Architect

**design_trade** · Several installations share a capacity limit.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System reliability"]
  n0 --> n1
  n2["Fabric1 · Architecture search"]
  n1 --> n2
  n3["Fabric1 · Simulation studies"]
  n2 --> n3
  n4["Fabric1 · Nested execution"]
  n3 --> n4
  n5["Fabric1 · Route limits"]
  n4 --> n5
  n6["Fabric1 · Resource proof"]
  n5 --> n6
  n6 --> q{"Does the proposal fit?"}
  q -->|"Yes"| b0["Record a candidate and its operating assumptions."]
  q -->|"No"| b1["Find the limiting route or rework the design."]
~~~

**Interruption** · One cause or coupled obligation exceeds its limit. Do not substitute an unvalidated design. Recheck the fixed selection against reserved demand.

**Proof** · Named shared causes, selected design, reserve totals and risk assumptions.

**Yes** · Reliability and resource checks both clear their declared limits. → Record a candidate and its operating assumptions.

**No** · One cause or coupled obligation exceeds its limit. → Find the limiting route or rework the design.

## Identify one action every remaining model can support. · Trial reviewer

**measure** · Several explanations fit the same observations.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Model calibration"]
  n0 --> n1
  n2["Fabric1 · Measurement planning"]
  n1 --> n2
  n3["Fabric1 · Measurement projects"]
  n2 --> n3
  n4["Fabric1 · Fleet dispatch"]
  n3 --> n4
  n5["Workspace evidence owner · Private trial reader"]
  n4 --> n5
  n6["Fabric1 · Approvals and recovery"]
  n5 --> n6
  n7["Fabric1 · Result merge"]
  n6 --> n7
  n8["Fabric1 · Nested execution"]
  n7 --> n8
  n8 --> q{"Is the reading explained and verified?"}
  q -->|"Yes"| b0["Return the note to the parent."]
  q -->|"No"| b1["Stop without changing equipment."]
~~~

**Interruption** · No model explains a reading or a trial cannot be verified. Keep conflicting evidence in the ledger. Validate resets and units before considering a new project.

**Proof** · Digest, conditions, original trial references and a separately reviewed note.

**Yes** · An admissible action remains and a person accepts the original records. → Return the note to the parent.

**No** · No model explains a reading or a trial cannot be verified. → Stop without changing equipment.

**Workspace evidence owner** · Assigned request, project slot and conditions → project observation receipt. Report missing evidence or use a separately authorized manual record.

## Transfer a chosen run without exporting the whole project. · Experiment owner

**tracking** · An independent reviewer needs study measurements.

~~~mermaid
flowchart TD
  n0["Fabric1 · Simulation studies"]
  n1["Fabric1 · Experiment history"]
  n0 --> n1
  n2["Tracking operator · MLflow study export"]
  n1 --> n2
  n3["Fabric1 · Independent experiment reviews"]
  n2 --> n3
  n3 --> q{"May this evidence leave the workspace?"}
  q -->|"Yes"| b0["Use the selected local connector."]
  q -->|"No"| b1["Keep the original record local."]
~~~

**Interruption** · The destination or data classification is unclear. Withhold unapproved fields. Check the source, destination and row counts before another import.

**Proof** · One source version, reviewed numerical export and import receipt.

**Yes** · An authorized recipient and permitted data are identified. → Use the selected local connector.

**No** · The destination or data classification is unclear. → Keep the original record local.

**Tracking operator** · Reviewed evidence file and local manifest → experiment comparison. Use the original study and review the recipient.

## Confirm the identity boundary and operational evidence. · Organization administrator

**rollout** · A workspace asks to enable dispatch.

~~~mermaid
flowchart TD
  n0["Admetos Accounts · Organization and identity"]
  n1["Fabric1 · Workspace and plans"]
  n0 --> n1
  n2["Fabric1 · Policies and audit"]
  n1 --> n2
  n3["Fabric1 · Audit export"]
  n2 --> n3
  n4["Fabric1 · Operator console"]
  n3 --> n4
  n5["Fabric1 · Admetos event delivery"]
  n4 --> n5
  n5 --> q{"Can this workspace safely enable service?"}
  q -->|"Yes"| b0["Record the owner decision for the exact deployment."]
  q -->|"No"| b1["Retain the last known working configuration."]
~~~

**Interruption** · The public or authenticated evidence is incomplete. Keep new dispatch disabled on a mismatch. Repeat the operator review on the intended deployment.

**Proof** · Organization selection, grant limits, operator report and delivery receipt.

**Yes** · Accounts, grants, storage and delivery are verified. → Record the owner decision for the exact deployment.

**No** · The public or authenticated evidence is incomplete. → Retain the last known working configuration.

**Admetos Accounts** · Organization choice and validated sign-in response → selected workspace release review. End the session and restart at Accounts.

## Check a shared task and withdraw the reference. · Workspace owner

**share** · A partner needs to inspect a task.

~~~mermaid
flowchart TD
  n0["Fabric1 · Projects and tasks"]
  n1["Fabric1 · Shared stocks"]
  n0 --> n1
  n2["Fabric1 · Graph of work"]
  n1 --> n2
  n3["Fabric1 · Admetos event delivery"]
  n2 --> n3
  n4["Fabric1 · Telemetry and traces"]
  n3 --> n4
  n5["Fabric1 · Private graph projection"]
  n4 --> n5
  n5 --> q{"Does a current grant allow this relationship?"}
  q -->|"Yes"| b0["Use the scoped link."]
  q -->|"No"| b1["Return to the authoritative project."]
~~~

**Interruption** · The reference was withdrawn or delivery is incomplete. Suspend publication on a scope difference. Reconcile the original task and the latest generation.

**Proof** · Allowed metadata, destination acknowledgment and withdrawal state.

**Yes** · The target and source agree on the allowed reference. → Use the scoped link.

**No** · The reference was withdrawn or delivery is incomplete. → Return to the authoritative project.

## Limit the agent context and honor a revoked grant. · Fleet lead

**dispatch** · An external agent needs one assignment.

~~~mermaid
flowchart TD
  n0["Admetos · MCP gateway"]
  n1["Fabric1 · Admetos MCP and skills"]
  n0 --> n1
  n2["Fabric1 · Policies and audit"]
  n1 --> n2
  n3["Fabric1 · Fleet dispatch"]
  n2 --> n3
  n4["Fabric1 · Dedicated fleet worker"]
  n3 --> n4
  n5["Fabric1 · Reconcile interrupted work"]
  n4 --> n5
  n5 --> q{"Can the caller claim the task?"}
  q -->|"Yes"| b0["Return the current packet only."]
  q -->|"No"| b1["Back off or ask the operator to review access."]
~~~

**Interruption** · No lease is available or the grant expired. Stop on a failed authorization. Check the grant, original key and ledger before retrying.

**Proof** · The assignment, current lease and one receipt.

**Yes** · The worker is authorized and the lease is current. → Return the current packet only.

**No** · No lease is available or the grant expired. → Back off or ask the operator to review access.

**Admetos** · Installed application, exact tool and mandate when required → claim response in the assigned project. Return an authorization or capacity hold.

## Find the smallest acceptable change among the ranked designs. · Reliability engineer

**challenge** · One disturbance changes many internal states.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Shock response"]
  n0 --> n1
  n2["Fabric1 · Resilience search"]
  n1 --> n2
  n3["Fabric1 · Regression proof"]
  n2 --> n3
  n4["Fabric1 · Experiment history"]
  n3 --> n4
  n5["Fabric1 · Independent experiment reviews"]
  n4 --> n5
  n5 --> q{"Does the final choice survive confirmation?"}
  q -->|"Yes"| b0["Submit the evidence for separate review."]
  q -->|"No"| b1["Hold the design and preserve the failed case."]
~~~

**Interruption** · The choice fails on a new case or the check is incomplete. Keep newly discovered failures. Reopen the pinned study, run every candidate on the same cases and reserve a fresh combination.

**Proof** · Version, targets, test signs, rejected set, confirmation results and the exact finite proof.

**Yes** · Independent combinations and numerical step checks agree. → Submit the evidence for separate review.

**No** · The choice fails on a new case or the check is incomplete. → Hold the design and preserve the failed case.

## Identify a hidden change and commission a channel review. · Instrumentation lead

**instrument** · Several nested stocks share a single reading.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Shock response"]
  n0 --> n1
  n2["Fabric1 · Channel placement"]
  n1 --> n2
  n3["Fabric1 · Channel review team"]
  n2 --> n3
  n4["Fabric1 · Projects and tasks"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n5 --> q{"Does the proposed panel justify further review?"}
  q -->|"Yes"| b0["Commission an independent review."]
  q -->|"No"| b1["Keep the witness and revise the allowed locations."]
~~~

**Interruption** · An invisible direction remains or the search is incomplete. Retain the hidden direction and its conditions. Reopen the same model and repeat the affected channel tests.

**Proof** · State order, channel costs, matching, local rank, replay, outages and model revision.

**Yes** · The required graph, numerical and outage checks support a proposal. → Commission an independent review.

**No** · An invisible direction remains or the search is incomplete. → Keep the witness and revise the allowed locations.

## Propose a change without hiding the original timing failure. · Test engineer

**deadline** · Aggregate limits pass despite a late recovery.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System scenarios"]
  n0 --> n1
  n2["Fabric1 · Timing contracts"]
  n1 --> n2
  n3["Fabric1 · Simulation studies"]
  n2 --> n3
  n4["Fabric1 · Experiment history"]
  n3 --> n4
  n5["Fabric1 · Independent experiment reviews"]
  n4 --> n5
  n5 --> q{"Can the reviewer repeat the timing improvement?"}
  q -->|"Yes"| b0["Request review of the candidate."]
  q -->|"No"| b1["Retain the counterexample and hold the design."]
~~~

**Interruption** · A response fails, a trigger disappears or the clock changes the decision. Keep inconclusive prefixes separate from violations. Extend the trace or rerun the same trial and clock.

**Proof** · Per-instance signals, clock, trace origin, deciding samples and exposure in both designs.

**Yes** · Independent cases and clock checks agree without lost activation. → Request review of the candidate.

**No** · A response fails, a trigger disappears or the clock changes the decision. → Retain the counterexample and hold the design.

## Upgrade just one occurrence while protecting sibling projects. · System owner

**replace** · A released child changes which teams can receive a finding.

~~~mermaid
flowchart TD
  n0["Fabric1 · Nested execution"]
  n1["Fabric1 · Component change impact"]
  n0 --> n1
  n2["Fabric1 · Route limits"]
  n1 --> n2
  n3["Fabric1 · Scheduling simulations"]
  n2 --> n3
  n4["Fabric1 · Answer tests"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n6["Fabric1 · Projects and tasks"]
  n5 --> n6
  n6 --> q{"Does this parent qualify for publication?"}
  q -->|"Yes"| b0["Submit the immediate parent for a human decision."]
  q -->|"No"| b1["Hold the change at this boundary."]
~~~

**Interruption** · A recipient, test, resource limit or revision is unresolved. Keep the existing parent and active projects pinned. Rerun impact on current versions and recheck the selected ports.

**Proof** · Old and new pin, root projections, result routes, limits and parent evaluations.

**Yes** · Responsibilities, permitted results, answers and limits have been reviewed. → Submit the immediate parent for a human decision.

**No** · A recipient, test, resource limit or revision is unresolved. → Hold the change at this boundary.

## Compare matched starts and follow the admitted work. · Operations owner

**verify_loop** · A standing procedure has a proposed replacement.

~~~mermaid
flowchart TD
  n0["Fabric1 · Standing objectives"]
  n1["Fabric1 · Observed paths and replay"]
  n0 --> n1
  n2["Fabric1 · Activation review"]
  n1 --> n2
  n3["Fabric1 · Workflow runs"]
  n2 --> n3
  n4["Fabric1 · Observed outcomes"]
  n3 --> n4
  n5["Fabric1 · Telemetry and traces"]
  n4 --> n5
  n5 --> q{"Is the observed comparison interpretable?"}
  q -->|"Yes"| b0["Review the observed difference with its limitations."]
  q -->|"No"| b1["Withhold a performance conclusion."]
~~~

**Interruption** · The cohort is incomplete or the trigger mix has no support. Keep the activated cohort separate from later runs. Resume with the activation identifier and check missing outcomes.

**Proof** · Rehearsal pair, approval, immutable activation, trigger mix, costs and recorded outcomes.

**Yes** · Both windows are complete with comparable triggers. → Review the observed difference with its limitations.

**No** · The cohort is incomplete or the trigger mix has no support. → Withhold a performance conclusion.

## Bound the longest gap for every team in a nested system. · Systems engineer

**coordinate** · A shared device returns to the same physical state after service.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · State machines"]
  n0 --> n1
  n2["Fabric1 · Local service register"]
  n1 --> n2
  n3["Fabric1 · Recurring checkpoints"]
  n2 --> n3
  n4["Fabric1 · Service cycles"]
  n3 --> n4
  n5["Fabric1 · System scenarios"]
  n4 --> n5
  n6["Fabric1 · Timing contracts"]
  n5 --> n6
  n6 --> q{"Can the revised order be applied to a draft?"}
  q -->|"Yes"| b0["Keep a separate version for review."]
  q -->|"No"| b1["Keep the first failing path and its trace."]
~~~

**Interruption** · A goal starves, an external action changes or a command misses. Preserve the original team contracts. Return to the original and compare another order against the same schedule.

**Proof** · Source, occurrence order, controls, wait witnesses, command expectations and capacity.

**Yes** · The exact transitions, individual conditions and requested handover pass. → Keep a separate version for review.

**No** · A goal starves, an external action changes or a command misses. → Keep the first failing path and its trace.

## Separate a change in review cost from its effect on delivered answers. · Fleet evaluator

**challenge_cutoff** · An earlier acceptance rule appears to improve a reviewed team.

~~~mermaid
flowchart TD
  n0["Fabric1 · Nested execution"]
  n1["Fabric1 · Feedback systems"]
  n0 --> n1
  n2["Fabric1 · Route limits"]
  n1 --> n2
  n3["Fabric1 · Answer tests"]
  n2 --> n3
  n4["Fabric1 · Review cutoffs"]
  n3 --> n4
  n5["Fabric1 · Scheduling simulations"]
  n4 --> n5
  n6["Fabric1 · Approvals and recovery"]
  n5 --> n6
  n6 --> q{"Should a person consider the change for release?"}
  q -->|"Yes"| b0["Send the evidence for human review."]
  q -->|"No"| b1["Keep the case and withhold the change."]
~~~

**Interruption** · An answer regresses, a needed round is absent or the test boundary changed. Leave the released threshold unchanged. Resume at the original trial or authorize a fresh test for the exact draft.

**Proof** · Parent and draft pins, decisions by round, unobserved cases, cost and fresh paired grades.

**Yes** · The independent comparison supports the stated objective and the operating limits hold. → Send the evidence for human review.

**No** · An answer regresses, a needed round is absent or the test boundary changed. → Keep the case and withhold the change.

## Determine which past events a reused subsystem needs to remember. · Control designer

**distinguish_visits** · One shift needs the same decision to change on a later visit.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Service cycles"]
  n0 --> n1
  n2["Fabric1 · Required scenarios"]
  n1 --> n2
  n3["Fabric1 · Event memory"]
  n2 --> n3
  n4["Fabric1 · System scenarios"]
  n3 --> n4
  n5["Fabric1 · Schedule comparison"]
  n4 --> n5
  n5 --> q{"Does the revised controller cover the selected demands?"}
  q -->|"Yes"| b0["Keep the evidence and reserve a fresh order."]
  q -->|"No"| b1["Retain the failure and revise a separate draft."]
~~~

**Interruption** · Two demands remain indistinguishable or a fresh burst misses. Keep the unmodified machine and its histories. Reopen the missed visit and compare a local count with a shared count.

**Proof** · Fixed service order, conflict witnesses, memory lower bound, observed events and all held-out results.

**Yes** · Every required exposure and response passes, and the service check holds. → Keep the evidence and reserve a fresh order.

**No** · Two demands remain indistinguishable or a fresh burst misses. → Retain the failure and revise a separate draft.

## Keep the widest choice of tested orders within the agreed permissions. · Scheduling engineer

**reserve_turns** · The operator can intervene at only two points in a shift.

~~~mermaid
flowchart TD
  n0["Fabric1 · Schedule comparison"]
  n1["Fabric1 · Dispatch policies"]
  n0 --> n1
  n2["Fabric1 · Reusable dispatch machine"]
  n1 --> n2
  n3["Fabric1 · State machines"]
  n2 --> n3
  n4["Fabric1 · Recurring checkpoints"]
  n3 --> n4
  n5["Fabric1 · Experiment history"]
  n4 --> n5
  n5 --> q{"Can another team reuse the machine under this agreement?"}
  q -->|"Yes"| b0["Save a pinned proposal for review."]
  q -->|"No"| b1["Keep the branch and defer transfer."]
~~~

**Interruption** · A forced loss, uncertain outcome or missing child obligation remains. Leave external turns unchanged. Replay the earliest uncontrollable branch or seek approval for different turns.

**Proof** · Tested orders, reserved turns, rejected branches, folded states and the nested replay.

**Yes** · All outside choices remain possible and the enclosing system meets its obligations. → Save a pinned proposal for review.

**No** · A forced loss, uncertain outcome or missing child obligation remains. → Keep the branch and defer transfer.

## Record and independently review four orders without mixing their evidence. · Cell supervisor

**run_cells** · Two plants use the same press policy twice each.

~~~mermaid
flowchart TD
  n0["Fabric1 · Experiment history"]
  n1["Fabric1 · Turn projects"]
  n0 --> n1
  n2["Fabric1 · Fleet dispatch"]
  n1 --> n2
  n3["Fabric1 · Projects and tasks"]
  n2 --> n3
  n4["Fabric1 · Order reconstruction"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n6["Fabric1 · Nested execution"]
  n5 --> n6
  n6 --> q{"May the enclosing system use the order?"}
  q -->|"Yes"| b0["Release only the declared output."]
  q -->|"No"| b1["Hold that output and show the exact stopping point."]
~~~

**Interruption** · A receipt is missing, a choice does not replay or a reviewer declines. Keep failed and pending receipts local. Reopen the named occurrence at its last accepted turn and reconcile pending work.

**Proof** · Study identity, policy, task receipt, occurrence, role, prefix and reviewer decision for each order.

**Yes** · Each selected receipt replays and a separate review accepts the transcript. → Release only the declared output.

**No** · A receipt is missing, a choice does not replay or a reviewer declines. → Hold that output and show the exact stopping point.

## Authorize only a plan the cells can follow as requests arrive. · Plant scheduler

**share_machine** · Several cells need the same limited equipment.

~~~mermaid
flowchart TD
  n0["Fabric1 · Reusable dispatch machine"]
  n1["Fabric1 · Shared capacity"]
  n0 --> n1
  n2["Fabric1 · Coordinated dispatch"]
  n1 --> n2
  n3["Fabric1 · Turn projects"]
  n2 --> n3
  n4["Fabric1 · Order reconstruction"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n5 --> q{"Can the cells share equipment under every declared request?"}
  q -->|"Yes"| b0["Return the approved local result."]
  q -->|"No"| b1["Keep that request and redesign the commitment."]
~~~

**Interruption** · The peak is excessive or an outside request makes the plan impossible. Pause at the first conflict. Reopen the affected prefix with the same observed requests and limits.

**Proof** · Proposed offsets, peak, observable history, winning responses and each accepted report.

**Yes** · Each branch meets its target and the review accepts the reported order. → Return the approved local result.

**No** · The peak is excessive or an outside request makes the plan impossible. → Keep that request and redesign the commitment.

## Locate the limiting component without exceeding the agreed allowance. · Study coordinator

**test_fleet** · A proposed policy has to serve a parent and several pinned components.

~~~mermaid
flowchart TD
  n0["Fabric1 · Agent permissions"]
  n1["Fabric1 · Operating range"]
  n0 --> n1
  n2["Fabric1 · Agent studies"]
  n1 --> n2
  n3["Fabric1 · Study batches"]
  n2 --> n3
  n4["Fabric1 · Study evidence"]
  n3 --> n4
  n4 --> q{"Does every required component meet the service target under the agreed assumptions?"}
  q -->|"Yes"| b0["Submit the bounded comparison for review."]
  q -->|"No"| b1["Return the failed path or the missing comparison."]
~~~

**Interruption** · A target failed or the allowance expired. Record a checkpoint and pending scope. Recheck versions and remaining calls before resuming outstanding studies.

**Proof** · Identity, permitted operations, pinned versions, call receipts, case counts and first shortfall.

**Yes** · Every assessment is complete and its margin meets the target. → Submit the bounded comparison for review.

**No** · A target failed or the allowance expired. → Return the failed path or the missing comparison.

## Find the original and repeated measurement without exporting workspace text. · Evidence reviewer

**repeat_study** · Another team wants to reproduce a scheduling result.

~~~mermaid
flowchart TD
  n0["Fabric1 · Study batches"]
  n1["Fabric1 · Study evidence"]
  n0 --> n1
  n2["MLflow operator · MLflow study history"]
  n1 --> n2
  n3["Fabric1 · Telemetry and traces"]
  n2 --> n3
  n3 --> q{"Do the measures refer to the same cases?"}
  q -->|"Yes"| b0["Retain the tracking reference."]
  q -->|"No"| b1["Keep the original evidence and investigate."]
~~~

**Interruption** · A case is absent, a timing basis differs or the store is unavailable. Keep the local record. Compare the received metrics to the record and retry the same import only after review.

**Proof** · Numeric record, recomputed totals, selected experiment, run identity and repeat import counts.

**Yes** · All case totals match and each acknowledged record appears once. → Retain the tracking reference.

**No** · A case is absent, a timing basis differs or the store is unavailable. → Keep the original evidence and investigate.

**MLflow operator** · Approved numerical evidence and the target experiment. → study_tracking. Review the verified local file while the external store is unavailable.

## Track a quantity across nested storage and bound what could have reached a selected exit. · Process engineer

**account_material** · Two subsystems claim the same inventory.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Shared stocks"]
  n0 --> n1
  n2["Fabric1 · Material balance"]
  n1 --> n2
  n3["Fabric1 · Material origins"]
  n2 --> n3
  n4["Fabric1 · Independent experiment reviews"]
  n3 --> n4
  n4 --> q{"Is the claimed origin supported by all feasible histories?"}
  q -->|"Yes"| b0["Retain the bounded statement."]
  q -->|"No"| b1["Retain both extremes or correct the missing flow."]
~~~

**Interruption** · A feasible history violates the claim or the ledger fails to reconcile. Hold an incomplete claim. Return to the first unreconciled interval and inspect each physical store.

**Proof** · Storage groups, opening and closing inventories, transfer intervals, feasible allocations and limiting cuts.

**Yes** · The lower bound covers the claim and the two witnesses replay. → Retain the bounded statement.

**No** · A feasible history violates the claim or the ledger fails to reconcile. → Retain both extremes or correct the missing flow.

## Spread a fixed search across workers while preserving an independent test. · Design lead

**search_designs** · The team needs to compare coupled equipment and settings.

~~~mermaid
flowchart TD
  n0["Fabric1 · Architecture search"]
  n1["Fabric1 · Joint design"]
  n0 --> n1
  n2["Fabric1 · Agent permissions"]
  n1 --> n2
  n3["Fabric1 · Distributed design search"]
  n2 --> n3
  n4["Fabric1 · Search group receipt"]
  n3 --> n4
  n5["Fabric1 · Simulation studies"]
  n4 --> n5
  n6["Fabric1 · Independent experiment reviews"]
  n5 --> n6
  n6 --> q{"Did the frozen choice reproduce on the agreed cases?"}
  q -->|"Yes"| b0["Prepare a separate draft and its assumptions."]
  q -->|"No"| b1["Keep the failed case and do not promote the result."]
~~~

**Interruption** · Coverage is incomplete or a replay or reserved case fails. Pause claims and preserve outstanding groups. Recover receipts, reassign expired claims and replay the named rank.

**Proof** · Pinned design and case order, ranks, committed groups, frozen decision, paired results and held cases.

**Yes** · Every group is complete and the retained comparison passes independent review. → Prepare a separate draft and its assumptions.

**No** · Coverage is incomplete or a replay or reserved case fails. → Keep the failed case and do not promote the result.

## Price a feasible installation and test the weakest subsystem against fresh demand. · Capacity planner

**size_network** · A regional design failed even though its total power was below the ceiling.

~~~mermaid
flowchart TD
  n0["Fabric1 · Architecture search"]
  n1["Fabric1 · System sizing"]
  n0 --> n1
  n2["Fabric1 · Ranked installation"]
  n1 --> n2
  n3["Fabric1 · Simulation studies"]
  n2 --> n3
  n4["Fabric1 · Experiment history"]
  n3 --> n4
  n5["Fabric1 · Independent experiment reviews"]
  n4 --> n5
  n5 --> q{"Does the selected installation satisfy every constraint and the independent cases?"}
  q -->|"Yes"| b0["Record the evidence for a separate engineering decision."]
  q -->|"No"| b1["Keep the negative result and review the assumptions."]
~~~

**Interruption** · No design satisfies all rules, work is incomplete or the simulation fails. Record the first blocking boundary or computational limit. Reopen the same release and compare an explicit change of one bound.

**Proof** · Integer field definitions, counts, limits, price and reserve, exact rank, recompiled assignment and test outcomes.

**Yes** · The rank is reproducible and confirmed by the paired study. → Record the evidence for a separate engineering decision.

**No** · No design satisfies all rules, work is incomplete or the simulation fails. → Keep the negative result and review the assumptions.

## Choose a defensible common interval or identify the information needed to adapt. · Plant designer

**limit_design** · One pump serves multiple loads with uncertain transfer.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Shared stocks"]
  n0 --> n1
  n2["Fabric1 · Operating limits"]
  n1 --> n2
  n3["Fabric1 · Adaptive control"]
  n2 --> n3
  n4["Fabric1 · Joint controls"]
  n3 --> n4
  n5["Fabric1 · Simulation studies"]
  n4 --> n5
  n5 --> q{"Does the setting remain inside every bound until the next observation?"}
  q -->|"Yes"| b0["Test the proposal on reserved trajectories."]
  q -->|"No"| b1["Return the witness to the designer."]
~~~

**Interruption** · A return violates a limit or one possible reading has no setting. Keep an empty intersection or an uncertified corner visible. Restore the same assembly, change a declared limit or sensor and rerun the complete study.

**Proof** · Mounted bounds, affected parents, instrument age, priced settings and a replay of the limiting case.

**Yes** · Every cell has a nonempty interval and the installed model passes. → Test the proposal on reserved trajectories.

**No** · A return violates a limit or one possible reading has no setting. → Return the witness to the designer.

## Decide whether the declared family permits repeated handoffs. · Control engineer

**regime_review** · A stable service changes configuration during a shift.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Shock response"]
  n0 --> n1
  n2["Fabric1 · Feedback stability"]
  n1 --> n2
  n3["Fabric1 · Regime changes"]
  n2 --> n3
  n4["Fabric1 · Handoff proof"]
  n3 --> n4
  n5["Fabric1 · Independent experiment reviews"]
  n4 --> n5
  n5 --> q{"Is the claimed guarantee supported over the allowed handoffs?"}
  q -->|"Yes"| b0["Submit the model and proof to an independent reviewer."]
  q -->|"No"| b1["Preserve the trace and propose a restriction for a separate test."]
~~~

**Interruption** · A cycle grows or a required bound remains open. Set aside a changed model, unsupported reset or inconclusive search. Reconstruct the family and recheck every edge before presenting a new hold.

**Proof** · Pinned equations, installed path, clock, edge set, exact cycle evidence or checked decay bound.

**Yes** · A bound covers the full graph at the proposed hold. → Submit the model and proof to an independent reviewer.

**No** · A cycle grows or a required bound remains open. → Preserve the trace and propose a restriction for a separate test.

## Compare committed reserves with a policy that pays for selected observations. · Service designer

**price_information** · One report might change several local decisions.

~~~mermaid
flowchart TD
  n0["Fabric1 · Joint controls"]
  n1["Fabric1 · Signal planning"]
  n0 --> n1
  n2["Fabric1 · Signal rounds"]
  n1 --> n2
  n3["Fabric1 · Reading review"]
  n2 --> n3
  n3 --> q{"Can every owner select a permitted command in time using only subscribed observations?"}
  q -->|"Yes"| b0["Propose the policy and keep fixed decisions explicit."]
  q -->|"No"| b1["Revisit the subscriptions or capacity."]
~~~

**Interruption** · The command changes across indistinguishable cases or there is no time to review. Save a conflicting pair, partial search or failed readiness check. Restore the installed policy and test the next information pattern at the same demand.

**Proof** · Installed sites, report cuts, subscription pattern, cost split, command table and review times.

**Yes** · Every reachable case has an allowed local decision with a review window. → Propose the policy and keep fixed decisions explicit.

**No** · The command changes across indistinguishable cases or there is no time to review. → Revisit the subscriptions or capacity.

## Rehearse, collect and confirm one occurrence while keeping the review independent. · Shift coordinator

**run_signals** · Several installations need the same policy at different times.

~~~mermaid
flowchart TD
  n0["Fabric1 · Projects and tasks"]
  n1["Fabric1 · Signal rounds"]
  n0 --> n1
  n2["Fabric1 · Signal passes"]
  n1 --> n2
  n3["Fabric1 · Signal Worker"]
  n2 --> n3
  n4["Fabric1 · Reading review"]
  n3 --> n4
  n5["Fabric1 · Approvals and recovery"]
  n4 --> n5
  n6["Fabric1 · Telemetry and traces"]
  n5 --> n6
  n6 --> q{"Does each confirmation still match a fresh reading on the reviewed occurrence?"}
  q -->|"Yes"| b0["Pass only the reviewed output to the parent."]
  q -->|"No"| b1["Preserve the hold and investigate the affected copy."]
~~~

**Interruption** · Reports are stale, participation overlaps or an attempt is uncertain. Isolate late or ambiguous attempts. Do not resend them to the next available agent. Recover the affected journal entries, account for unresolved exposure and recheck the remaining time.

**Proof** · Occurrence, role, expected attempts, original clock, remaining exposure, receipts and independent decision.

**Yes** · The independent reviewer can reproduce the result under the original limits. → Pass only the reviewed output to the parent.

**No** · Reports are stale, participation overlaps or an attempt is uncertain. → Preserve the hold and investigate the affected copy.

## Compare the exact procedure union with the proposed delegation and installed contract. · Workspace administrator

**scope_agent** · A team wants a minimal agent role for a bounded job.

~~~mermaid
flowchart TD
  n0["Fabric1 · Admetos MCP and skills"]
  n1["Fabric1 · Agent assignments"]
  n0 --> n1
  n2["Fabric1 · Agent permissions"]
  n1 --> n2
  n3["Fabric1 · Policies and audit"]
  n2 --> n3
  n4["Fabric1 · Audit export"]
  n3 --> n4
  n4 --> q{"Do the operation definitions and delegated capabilities match the intended job?"}
  q -->|"Yes"| b0["Request a separate limited grant from the administrator."]
  q -->|"No"| b1["Keep the differences and return them to the owner."]
~~~

**Interruption** · A scope is missing, broader or changed. Close the comparison without issuing credentials on any mismatch. Refresh discovery under the same organization and compare the revised delegation.

**Proof** · Procedure identities, operation definitions, required rights, differences and a separate grant decision.

**Yes** · The reviewed definitions and authority agree. → Request a separate limited grant from the administrator.

**No** · A scope is missing, broader or changed. → Keep the differences and return them to the owner.

## Locate blocked occurrences and determine which work can still begin. · Operations lead

**restore_access** · A shared connection has been withdrawn during a project.

~~~mermaid
flowchart TD
  n0["Fabric1 · Operator console"]
  n1["Fabric1 · Workspace connections"]
  n0 --> n1
  n2["Fabric1 · Shared outage impact"]
  n1 --> n2
  n3["Fabric1 · Projects and tasks"]
  n2 --> n3
  n4["Fabric1 · Fleet dispatch"]
  n3 --> n4
  n5["Fabric1 · External step authorization"]
  n4 --> n5
  n6["Fabric1 · Telemetry and traces"]
  n5 --> n6
  n7["Fabric1 · Reconcile interrupted work"]
  n6 --> n7
  n7 --> q{"Does the server confirm current eligibility and has any earlier effect been resolved?"}
  q -->|"Yes"| b0["Continue only eligible work and follow delivery receipts."]
  q -->|"No"| b1["Preserve the hold and reconcile with the owner."]
~~~

**Interruption** · A provider is unavailable or an attempt may have begun. Keep ambiguous attempts and work behind missing grants on hold. Confirm the previous outcome and recheck the provider at the correct occurrence before another attempt.

**Proof** · Selected organization, provider scopes, affected paths, lease, begin decision and observed outcome.

**Yes** · The current record and provider checks agree. → Continue only eligible work and follow delivery receipts.

**No** · A provider is unavailable or an attempt may have begun. → Preserve the hold and reconcile with the owner.

## Protect the required measurements with the least verified spend under the stated losses. · Design engineer

**reach_service** · An installation has repeated drives with a common failure mode.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Map levels"]
  n0 --> n1
  n2["Fabric1 · System structure"]
  n1 --> n2
  n3["Fabric1 · Route separation"]
  n2 --> n3
  n4["Fabric1 · Shared causes"]
  n3 --> n4
  n5["Fabric1 · Protection plans"]
  n4 --> n5
  n6["Fabric1 · Control price evidence"]
  n5 --> n6
  n6 --> q{"Does a feasible selection meet every tolerance and match the lower bound?"}
  q -->|"Yes"| b0["Submit the option for an independent engineering review."]
  q -->|"No"| b1["Keep the evidence and challenge the assumptions."]
~~~

**Interruption** · One service fails or the price is unresolved. Hold any physical change. Preserve the first unavoidable loss or unfinished price range. Load the original revision, check the study and reconsider one cost or shared dependency.

**Proof** · System revision, boundary, direction, tolerances, failure assignments, selected controls and witnesses.

**Yes** · The checked route results and least cost agree. → Submit the option for an independent engineering review.

**No** · One service fails or the price is unresolved. → Keep the evidence and challenge the assumptions.

## Compare repair schedules against a common incident, observation window and loss budget. · Reliability lead

**staff_repairs** · A service exceeds its downtime allowance despite adequate average availability.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System reliability"]
  n0 --> n1
  n2["Fabric1 · Repair planning"]
  n1 --> n2
  n3["Fabric1 · Rate evidence"]
  n2 --> n3
  n4["Fabric1 · Outage budgets"]
  n3 --> n4
  n5["Fabric1 · Repair comparisons"]
  n4 --> n5
  n5 --> q{"Do rate assumptions and downtime risk support the proposed priority rule?"}
  q -->|"Yes"| b0["Forward the comparison to the service owner."]
  q -->|"No"| b1["Request more observations or review a different rule."]
~~~

**Interruption** · The clocks are uninformative or the loss interval crosses the target. Withhold a policy change or external upload when the assumptions or destination differ. Rebuild the comparison against the pinned incident and inspect the open tail interval.

**Proof** · Failure tree, rates and exposure, staffing limits, reference plan, tail bounds and numeric comparison.

**Yes** · The recorded comparison is consistent and the budget result is decisive. → Forward the comparison to the service owner.

**No** · The clocks are uninformative or the loss interval crosses the target. → Request more observations or review a different rule.

## Check the substitution and the readings a local controller needs. · Component maintainer

**replace_component** · Two versions share an interface but operators see different choices.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · State machines"]
  n0 --> n1
  n2["Fabric1 · Interface comparison"]
  n1 --> n2
  n3["Fabric1 · Sensor policy"]
  n2 --> n3
  n4["Fabric1 · Component change impact"]
  n3 --> n4
  n4 --> q{"Can every affected installation still respond with the permitted observations?"}
  q -->|"Yes"| b0["Request approval for the checked instances only."]
  q -->|"No"| b1["Retain the old implementation and report the first conflicting observation."]
~~~

**Interruption** · A refusal, hidden cycle or missing reading remains. Hold the replacement while the local decision or a root obligation is unresolved. Load the original versions and replay the shortest conflicting history before the next review.

**Proof** · Versions, visible history, differing commands, hidden transitions, selected readings and root review.

**Yes** · The required behavior, local policy and root checks agree. → Request approval for the checked instances only.

**No** · A refusal, hidden cycle or missing reading remains. → Retain the old implementation and report the first conflicting observation.

## Select a change order whose partial states and delayed responses meet the conditions. · Change manager

**install_waves** · A coordinated deployment has a safe endpoint but uncertain arrival times.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Simulation studies"]
  n0 --> n1
  n2["Fabric1 · System contributions"]
  n1 --> n2
  n3["Fabric1 · System changeovers"]
  n2 --> n3
  n4["Fabric1 · Dispatch windows"]
  n3 --> n4
  n4 --> q{"Does a fixed or responsive plan satisfy the bounded delay cases?"}
  q -->|"Yes"| b0["Submit the timetable to a separate project review."]
  q -->|"No"| b1["Keep the current installation and revise the proposal."]
~~~

**Interruption** · A branch fails or falls outside the modeled horizon. Preserve a failing prefix and hold any change dependent on future observations. Replay that branch from the original state and check a smaller first wave.

**Proof** · Baseline, change contributions, wave schedule, reserve, admissible delays and observed decisions.

**Yes** · All modeled branches pass using only visible history. → Submit the timetable to a separate project review.

**No** · A branch fails or falls outside the modeled horizon. → Keep the current installation and revise the proposal.

## Join one measured observation to the correct order and recover an ambiguous acknowledgement. · Field observer

**confirm_handoff** · A versioned handoff needs an independent record from each copy.

~~~mermaid
flowchart TD
  n0["Fabric1 · System changeovers"]
  n1["Fabric1 · Handoff projects"]
  n0 --> n1
  n2["Fabric1 · Projects and tasks"]
  n1 --> n2
  n3["Fabric1 · Handoff observers"]
  n2 --> n3
  n4["Fabric1 · Reconcile interrupted work"]
  n3 --> n4
  n4 --> q{"Does the accepted record identify the expected occurrence and attempt?"}
  q -->|"Yes"| b0["Forward the evidence for independent approval."]
  q -->|"No"| b1["Retain the unresolved exposure and contact the project owner."]
~~~

**Interruption** · The receipt is missing, belongs elsewhere or reports a discrepancy. Withhold repeat action until the project settles any earlier attempt. Read the journal for the same order and compare its version, position and receipt.

**Proof** · Occurrence, clock, real or sample environment, order, attempt, receipt, evidence and review.

**Yes** · A matching entry is confirmed once. → Forward the evidence for independent approval.

**No** · The receipt is missing, belongs elsewhere or reports a discrepancy. → Retain the unresolved exposure and contact the project owner.

## Discover the precise declarations and grants needed to perform the approved tasks. · Automation owner

**assign_team** · A team needs the smallest viable installation for several isolated roles.

~~~mermaid
flowchart TD
  n0["Fabric1 · Admetos MCP and skills"]
  n1["Fabric1 · Installation coverage"]
  n0 --> n1
  n2["Fabric1 · Agent assignments"]
  n1 --> n2
  n3["Fabric1 · Fleet roles"]
  n2 --> n3
  n4["Fabric1 · Agent permissions"]
  n3 --> n4
  n4 --> q{"Can the proposed team operate within both the installed and delegated limits?"}
  q -->|"Yes"| b0["Submit only the necessary access for owner review."]
  q -->|"No"| b1["Narrow the work and return the gap to the administrator."]
~~~

**Interruption** · A declaration is missing or a role would gain excess access. Issue no credentials when role separation, discovery, membership or authority is unclear. Refresh the host view and compare the exact required tasks before a new grant review.

**Proof** · Requested skills, reference, host report, unavailable tools, descriptor sizes, read exposure and role plan.

**Yes** · The definitions and role boundaries agree. → Submit only the necessary access for owner review.

**No** · A declaration is missing or a role would gain excess access. → Narrow the work and return the gap to the administrator.

## Distinguish a better policy from easier work and unfinished cases. · Evaluation lead

**compare_intake** · A service appears faster after the mix of incoming requests changed.

~~~mermaid
flowchart TD
  n0["Fabric1 · Telemetry and traces"]
  n1["Fabric1 · Observed outcomes"]
  n0 --> n1
  n2["Fabric1 · Work mix"]
  n1 --> n2
  n3["Fabric1 · Scheduling simulations"]
  n2 --> n3
  n3 --> q{"Does the comparison hold for the stated population and open work?"}
  q -->|"Yes"| b0["Submit a bounded trial with independent follow-up."]
  q -->|"No"| b1["Report uncertainty and keep the original comparison."]
~~~

**Interruption** · A credible mix or missing outcome changes the direction. Withhold a ranking when open cases or a plausible shift reverse it. Collect the missing group and repeat with a documented reference population.

**Proof** · Admission counts, unresolved bounds, common weighting, missing groups and a reversal threshold.

**Yes** · The interval and sensitivity test retain the direction. → Submit a bounded trial with independent follow-up.

**No** · A credible mix or missing outcome changes the direction. → Report uncertainty and keep the original comparison.

## Distinguish an eligible bounded retry, a competing write and an unknown result. · Application operator

**recover_document** · A project update times out during contention.

~~~mermaid
flowchart TD
  n0["Fabric1 · Operator console"]
  n1["Fabric1 · Document timeout review"]
  n0 --> n1
  n2["Fabric1 · Telemetry and traces"]
  n1 --> n2
  n3["Fabric1 · Reconcile interrupted work"]
  n2 --> n3
  n3 --> q{"Can the original operation be confirmed with its original authority?"}
  q -->|"Yes"| b0["Resume from that state under current authorization."]
  q -->|"No"| b1["Retain uncertainty and escalate for operator review."]
~~~

**Interruption** · The reply is missing or access has changed. Suspend new commands while the original effect is uncertain. Read the current journal, reconcile the earlier attempt and refresh the revision.

**Proof** · Operation type, deployment instance, counter window, original request, current revision and receipt.

**Yes** · An existing result or a definite conflict is recorded. → Resume from that state under current authorization.

**No** · The reply is missing or access has changed. → Retain uncertainty and escalate for operator review.

## Choose a compatible revision that still carries the intended signals. · Integration engineer

**combine_edits** · Two teams changed copies of the same subassembly.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System structure"]
  n0 --> n1
  n2["Fabric1 · Version review"]
  n1 --> n2
  n3["Fabric1 · Compatible changes"]
  n2 --> n3
  n4["Fabric1 · Port contracts"]
  n3 --> n4
  n5["Fabric1 · Port checks"]
  n4 --> n5
  n6["Fabric1 · Wiring"]
  n5 --> n6
  n6 --> q{"Can the accepted edits still meet the interface and load checks?"}
  q -->|"Yes"| b0["Send the installed candidate for independent review."]
  q -->|"No"| b1["Keep the draft separate and return the failing example to its author."]
~~~

**Interruption** · A decision, layout or relationship is still in doubt. Retain unresolved choices with the exact source versions and the first failed case. Reopen all three revisions. Check the selected withdrawals on the original occurrence.

**Proof** · A three-way comparison, a reproducible interaction and a tested installation path.

**Yes** · The reviewed revision preserves the required relations under the declared tests. → Send the installed candidate for independent review.

**No** · A decision, layout or relationship is still in doubt. → Keep the draft separate and return the failing example to its author.

## Locate the affected boundary, compare both links and save the independently reviewed draft. · Systems engineer

**connect_clocks** · An installed queue and its cooling circuit use different units, intervals and defaults.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System structure"]
  n0 --> n1
  n2["Fabric1 · Port checks"]
  n1 --> n2
  n3["Fabric1 · System clocks"]
  n2 --> n3
  n4["Fabric1 · Connection effects"]
  n3 --> n4
  n4 --> q{"Can the two-way connection preserve original sample boundaries and keep required results?"}
  q -->|"Yes"| b0["Send the pinned patch and parent to a designer for a separate version."]
  q -->|"No"| b1["Keep the independent conversion and identify the target or time interval to revisit."]
~~~

**Interruption** · No shared step fits or a previously passing completion target fails. Retain the original parent and component if a check, timing rule or required signal changes unexpectedly. Narrow the installation, revise the assumption, then replay all cases before handing off the patch.

**Proof** · The original grid and receipts reproduce. All four link choices account for the change in completed work.

**Yes** · The conversion agrees, installation passes parent checks, and the effect is explained. → Send the pinned patch and parent to a designer for a separate version.

**No** · No shared step fits or a previously passing completion target fails. → Keep the independent conversion and identify the target or time interval to revisit.

## Identify settings that contribute to the peak and decide whether changing the gain is defensible. · Control engineer

**trace_measure** · A motor exceeds its current limit and a regulator is installed deep inside its controller.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System structure"]
  n0 --> n1
  n2["Fabric1 · System clocks"]
  n1 --> n2
  n3["Fabric1 · Sensitivity"]
  n2 --> n3
  n4["Fabric1 · Checked setting changes"]
  n3 --> n4
  n4 --> q{"Does the tested change keep all requirements and all protected event sequences?"}
  q -->|"Yes"| b0["Give a separate designer the pinned change and source for replay before saving a version."]
  q -->|"No"| b1["Keep the original design. Trace the tracking error on that revision and review alternatives."]
~~~

**Interruption** · The peak falls but the tracking error exceeds its maximum. Retain the earlier revision if a change loses tracking, changes protection events or fails a separate case. Trace the competing measurement and test another setting or family before handing over a checked change.

**Proof** · Show the local estimate and a complete before and after comparison for every required measurement.

**Yes** · All original and half step trials meet the saved requirements with unchanged protected behavior. → Give a separate designer the pinned change and source for replay before saving a version.

**No** · The peak falls but the tracking error exceeds its maximum. → Keep the original design. Trace the tracking error on that revision and review alternatives.

## Choose allowed changes to the installed controller, satisfy every saved requirement and challenge the frozen result on a new input. · Systems engineer

**tune_design** · The base crane can reach its destination while a heavier load moves outside the tracking limit.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Sensitivity"]
  n0 --> n1
  n2["Fabric1 · Checked setting changes"]
  n1 --> n2
  n3["Fabric1 · Design tuning"]
  n2 --> n3
  n4["Fabric1 · Review a frozen design"]
  n3 --> n4
  n4 --> q{"Does the candidate satisfy the design cases and every reserved replay within the work allowance?"}
  q -->|"Yes"| b0["Send the source and checked proposal to an authorized designer to create an independent version."]
  q -->|"No"| b1["Keep the source unchanged. Inspect a failed cell and revise the allowed settings or design inputs."]
~~~

**Interruption** · The full load misses integrated error or a replay changes a protected event. Keep a blocked result and move the failure into the next design only with a different test reserved. Inspect the revised settings and replay all checks before handing a proposal to a separate designer.

**Proof** · Compare design cases with reserved inputs. Show tested settings and replay findings at both time steps.

**Yes** · All 30 requirements across the two design inputs, the new midpoint and both time steps pass. → Send the source and checked proposal to an authorized designer to create an independent version.

**No** · The full load misses integrated error or a replay changes a protected event. → Keep the source unchanged. Inspect a failed cell and revise the allowed settings or design inputs.

## Test a bounded revision under joint disturbances and reject growing feedback beyond the simulation window. · Control engineer

**revise_joint** · Either delayed report passes individually but the dispatcher overreacts to a simultaneous delay.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Design tuning"]
  n0 --> n1
  n2["Fabric1 · Review a frozen design"]
  n1 --> n2
  n3["Fabric1 · Stress testing"]
  n2 --> n3
  n4["Fabric1 · Require feedback decay"]
  n3 --> n4
  n4 --> q{"Does the proposed controller meet both the time limit and the required mode test?"}
  q -->|"Yes"| b0["Send the bound source and reviewed settings to the authorized designer."]
  q -->|"No"| b1["Show the two growing modes and rerun with decay required."]
~~~

**Interruption** · The gain near 8.926 meets the time window but two modes grow. Keep a blocked revision when the paired checks fail or decay cannot be established. Expand the case list or adjust the approved setting range and reserve independent evidence before a fresh run.

**Proof** · Check each pass, all withheld conditions and the full coupled spectrum for fixed inputs.

**Yes** · The gain of 7 clears all twenty paired checks with six decaying modes in each fixed configuration. → Send the bound source and reviewed settings to the authorized designer.

**No** · The gain near 8.926 meets the time window but two modes grow. → Show the two growing modes and rerun with decay required.

## Find the smallest overload across permitted schedules and verify the bound on an independent machine. · Reliability engineer

**prove_capacity** · An installation has a declared peak below budget but several missing local reservations.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Shared capacity"]
  n0 --> n1
  n2["Fabric1 · Replacement limits"]
  n1 --> n2
  n3["Fabric1 · Capacity proof"]
  n2 --> n3
  n4["Fabric1 · Check a minimum overload"]
  n3 --> n4
  n5["Fabric1 · Rebuild a proof offline"]
  n4 --> n5
  n5 --> q{"Can 30 one-unit omissions overload the mobile reserve?"}
  q -->|"Yes"| b0["Pass the evidence and assumptions to the person responsible for the resource."]
  q -->|"No"| b1["The receipt no longer matches. Regenerate the projection before trusting a result."]
~~~

**Interruption** · The reviewer changes the test amount or uses a file from another installation. Uncertain overlap or an unmatched receipt keeps the finding open. Confirm the schedule and missing local values, choose the correct revision and request a new receipt.

**Proof** · Replay the selected schedule, check a smaller count and match the trusted files before running Lean.

**Yes** · No. The peak at 30 is 378 kW. A group of 31 reaches 379 kW. → Pass the evidence and assumptions to the person responsible for the resource.

**No** · The reviewer changes the test amount or uses a file from another installation. → The receipt no longer matches. Regenerate the projection before trusting a result.

## Locate the earliest possible departure from the specified range and replay a single history. · Systems engineer

**verify_time** · A rotating instrument reports four passing intervals in two complete turns.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Load histories"]
  n0 --> n1
  n2["Fabric1 · Continuous limits"]
  n1 --> n2
  n3["Fabric1 · Enclose a continuous observation"]
  n2 --> n3
  n4["Fabric1 · Replay a crossing"]
  n3 --> n4
  n4 --> q{"Can the horizontal error exceed 0.96 metres per second?"}
  q -->|"Yes"| b0["Record the release and assumptions with the witness. Review the operating rule."]
  q -->|"No"| b1["Recompute the bound and compare the history with the new assumptions."]
~~~

**Interruption** · The reviewer has changed a channel or the duration. An unresolved interval or unsupported dynamics leave the question open. Reduce the requested window or review the model assumptions with the system owner.

**Proof** · Refine the grid, bracket the first crossing and replay the same starting error through every measured value.

**Yes** · Yes. The first possible crossing lies between 1.2762 and 1.2886 seconds. → Record the release and assumptions with the witness. Review the operating rule.

**No** · The reviewer has changed a channel or the duration. → Recompute the bound and compare the history with the new assumptions.

## Decide whether to pay for a sensor reading before selecting an operating setting. · Operations engineer

**price_readings** · The spin of either instrument can change which correction meets every limit.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Continuous limits"]
  n0 --> n1
  n2["Fabric1 · Operating policies"]
  n1 --> n2
  n3["Fabric1 · Evaluate settings in context"]
  n2 --> n3
  n4["Fabric1 · Request the next observation"]
  n3 --> n4
  n4 --> q{"Which readings keep the worst extra cost within 12 credits?"}
  q -->|"Yes"| b0["Keep the reviewed evidence and request one reading at a time."]
  q -->|"No"| b1["Stop. Review the observation and the current version before deciding again."]
~~~

**Interruption** · A report misses the per-reading deadline or another version is supplied. A late report, unresolved limit or unaffordable worst case prevents a proposal. Check the first open cell or revise the budget with the responsible owner.

**Proof** · Price a complete set of alternatives, shorten the wait, restore the first acceptable budget and replay a failure.

**Yes** · Read the left instrument first, then the right only on the fast branch. Allow five steps. → Keep the reviewed evidence and request one reading at a time.

**No** · A report misses the per-reading deadline or another version is supplied. → Stop. Review the observation and the current version before deciding again.

## Find a dispatcher that covers every permitted outside request under the reviewed timing, price and capacity limits. · Service designer

**dispatch_late** · Outside requests can arrive before their reports reach the operator.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Schedule comparison"]
  n0 --> n1
  n2["Fabric1 · Dispatch policies"]
  n1 --> n2
  n3["Fabric1 · Reporting delay"]
  n2 --> n3
  n4["Fabric1 · Controller review"]
  n3 --> n4
  n4 --> q{"Is there one reviewed controller within the limits for all tested outside histories?"}
  q -->|"Yes"| b0["Give the authorized designer the compact draft for an independent save. Keep deployment separate."]
  q -->|"No"| b1["Review the obstruction, compare timing or authority changes and repeat the original test before choosing another assignment."]
~~~

**Interruption** · No common policy fits or the evidence has changed since inspection. Freeze the study, prices, outside reservations, reports and first conflicting histories. Keep the source intact. Recover the same study, test the assignment again and check the proof before allowing a separate draft.

**Proof** · The visible histories agree with the clock. Each decision uses only those histories and covers the stated assignment.

**Yes** · The worst bound fits, no unknown result was used and the review agrees with a replay of the exported system. → Give the authorized designer the compact draft for an independent save. Keep deployment separate.

**No** · No common policy fits or the evidence has changed since inspection. → Review the obstruction, compare timing or authority changes and repeat the original test before choosing another assignment.

## Admit work within the current plan and recover its charge after a lost acknowledgement. · Workspace operator

**meter_work** · Several agents attempt to start work with one included run left.

~~~mermaid
flowchart TD
  n0["Fabric1 · Workspace and plans"]
  n1["Fabric1 · Projects and tasks"]
  n0 --> n1
  n2["Fabric1 · Workspace usage"]
  n1 --> n2
  n3["Fabric1 · Telemetry and traces"]
  n2 --> n3
  n3 --> q{"Can this workspace admit one more start under the active plan?"}
  q -->|"Yes"| b0["Return the admitted run and publish its usage for review."]
  q -->|"No"| b1["Return a limit or maintenance decision and preserve the event journal for reconciliation."]
~~~

**Interruption** · The slot was already taken or historical receipts are incomplete. Keep the workspace, UTC month and idempotent identifier. Stop retrying on ambiguous work. Read the receipt, finish any historical indexing and recheck the workspace totals before releasing more work.

**Proof** · An admitted run has one workspace receipt and the monthly, daily and event totals agree.

**Yes** · The historical meter is complete and the same transaction reserved an available slot. → Return the admitted run and publish its usage for review.

**No** · The slot was already taken or historical receipts are incomplete. → Return a limit or maintenance decision and preserve the event journal for reconciliation.

## Choose a safe whole allowance for a proposed replacement under the reviewed power limit. · Systems engineer

**size_replacement** · A substitute is available for one processor or the whole fleet.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · System structure"]
  n0 --> n1
  n2["Fabric1 · Port checks"]
  n1 --> n2
  n3["Fabric1 · Shared capacity"]
  n2 --> n3
  n4["Fabric1 · Replacement limits"]
  n3 --> n4
  n5["Fabric1 · Reservation proof"]
  n4 --> n5
  n5 --> q{"Does the proposed amount fit across all selected installations?"}
  q -->|"Yes"| b0["Send the bound and overlap assumptions for engineering approval."]
  q -->|"No"| b1["Revise the scope or the declaration, then request another read on the new source."]
~~~

**Interruption** · The amount is too high, a retained load is unknown or no uniform amount fits. Freeze the book, scope, overlap assumption and first unresolved declaration. Keep the installed system unchanged. Restore that book, confirm the target list and replay the report before checking its Lean source.

**Proof** · Every target has an installed path. A bound has a passing value and a rejected successor, or zero is already impossible.

**Yes** · The declarations are complete, the requested amount fits and the first failing unit is reproducible. → Send the bound and overlap assumptions for engineering approval.

**No** · The amount is too high, a retained load is unknown or no uniform amount fits. → Revise the scope or the declaration, then request another read on the new source.

## Find a least-cost set of measurements that distinguishes a shared shortage from acceptable operation. · Capacity planner

**size_installed** · Every site has a local startup plan, yet the region can exceed its shared supply.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Wiring"]
  n0 --> n1
  n2["Fabric1 · Startup plans"]
  n1 --> n2
  n3["Fabric1 · Installed modes"]
  n2 --> n3
  n4["Fabric1 · Joint capacity"]
  n3 --> n4
  n5["Fabric1 · Shared conditions"]
  n4 --> n5
  n6["Fabric1 · Sensor placement"]
  n5 --> n6
  n7["Fabric1 · Sensor price and overlap proof"]
  n6 --> n7
  n7 --> q{"Can a reviewed measurement set separate this target from all passing alternatives?"}
  q -->|"Yes"| b0["Send the measurement proposal, assumptions and proof for field review."]
  q -->|"No"| b1["Preserve the hold and revise the measurements or the declared case set."]
~~~

**Interruption** · A passing start still fits the readings or the coverage cannot be established. Preserve the study, compatible loads and one unresolved comparison. Do not apply a conditional capacity change. Restore the same study, remove a proposed reading and replay the alternative it was needed to distinguish.

**Proof** · A count of compatible starts, an enclosing replay and a checked price bound or a passing start with overlapping readings.

**Yes** · Every comparison is covered and the minimum cost has a matching bound. → Send the measurement proposal, assumptions and proof for field review.

**No** · A passing start still fits the readings or the coverage cannot be established. → Preserve the hold and revise the measurements or the declared case set.

## Choose informative tests and locate a disturbance that matters in the assembled system. · Controls engineer

**compare_dynamics** · Two candidate controllers agree on a short trial.

~~~mermaid
flowchart TD
  n0["Fabric1 · System studio"]
  n1["Fabric1 · Experiment design"]
  n0 --> n1
  n2["Fabric1 · Response comparison"]
  n1 --> n2
  n3["Fabric1 · Load histories"]
  n2 --> n3
  n4["Fabric1 · Feedback propagation"]
  n3 --> n4
  n4 --> q{"Do the checks cover the operating conditions in the comparison?"}
  q -->|"Yes"| b0["Submit the cases for independent engineering review."]
  q -->|"No"| b1["Preserve the separating input and narrow the claim."]
~~~

**Interruption** · The candidate differs on an allowed input or a necessary bound is missing. Keep an unresolved model or missing observation attached to the last reproducible state. Restore the declared inputs, reset rule and clock, then challenge a candidate with the saved disturbance.

**Proof** · A priced experiment, a response check and the reviewed time horizon and persistent limits.

**Yes** · Each required pair and each monitored state has evidence under the stated assumptions. → Submit the cases for independent engineering review.

**No** · The candidate differs on an allowed input or a necessary bound is missing. → Preserve the separating input and narrow the claim.

## Check where the evidence came from and whether independent groups agree. · Evaluation lead

**review_evidence** · A delegated team proposes a replacement using a higher aggregate score.

~~~mermaid
flowchart TD
  n0["Fabric1 · Projects and tasks"]
  n1["Fabric1 · Graph of work"]
  n0 --> n1
  n2["Fabric1 · Dependency traces"]
  n1 --> n2
  n3["Fabric1 · Answer tests"]
  n2 --> n3
  n4["Fabric1 · Case families"]
  n3 --> n4
  n4 --> q{"Does each required independent group meet the review rule?"}
  q -->|"Yes"| b0["Forward the aggregate evidence to the release owner."]
  q -->|"No"| b1["Hold the change and request a scoped investigation."]
~~~

**Interruption** · An independent group regressed or a dependency was outside the authorized view. Preserve the comparison and the visible provenance. Do not promote the candidate. Reopen the same workspace, restore the source set and repeat after reviewing family assignments.

**Proof** · Authorized provenance, baseline and candidate identities, and both case and family comparisons.

**Yes** · The reference set, provenance and grouped results pass the separate review. → Forward the aggregate evidence to the release owner.

**No** · An independent group regressed or a dependency was outside the authorized view. → Hold the change and request a scoped investigation.

## Account or workspace change · Administrator

**access** · first_run, govern · 3 entries

Prevent session and workspace confusion

~~~mermaid
flowchart TD
  a["Account or workspace change"] --> b{"Accounts and Fabric1"}
  b -->|"Confirmed"| c["The selected org opens with current permissions"]
  b -->|"Interrupted"| d["A callback fails or membership ends"]
  d --> e["Reauthenticate through the issuer"]
  e --> b
~~~

## Interrupted work · Reviewer

**recovery** · first_run, delegate · 3 entries

Avoid repeating external work

~~~mermaid
flowchart TD
  a["Interrupted work"] --> b{"Fabric1"}
  b -->|"Confirmed"| c["Resume a specific revision or stop safely"]
  b -->|"Interrupted"| d["A completion may already have landed"]
  d --> e["Read the run and journal before retry"]
  e --> b
~~~

## New or changing procedure · Builder

**lifecycle** · compose, govern · 3 entries

Preserve the editable direct path

~~~mermaid
flowchart TD
  a["New or changing procedure"] --> b{"Fabric1"}
  b -->|"Confirmed"| c["The validated version can be reviewed or exported"]
  b -->|"Interrupted"| d["A draft no longer matches its source"]
  d --> e["Return to its editor and compare the new version"]
  e --> b
~~~

## Unexpected run or provider behavior · Operator

**ops** · observe, delegate · 3 entries

Avoid reporting a false success

~~~mermaid
flowchart TD
  a["Unexpected run or provider behavior"] --> b{"Fabric1"}
  b -->|"Confirmed"| c["An incident has an attributable source"]
  b -->|"Interrupted"| d["Events or provider records are delayed"]
  d --> e["Inspect authoritative run and retry delivery"]
  e --> b
~~~

## A source or schedule changes · System operator

**delivery** · handoffs, routing_review, load_review, interchange · 4 entries

A running service has ongoing capacity and change decisions.

~~~mermaid
flowchart TD
  a["A source or schedule changes"] --> b{"Fabric1"}
  b -->|"Confirmed"| c["A replacement remains traceable to its prior version."]
  b -->|"Interrupted"| d["An estimate is stale or a receipt is missing."]
  d --> e["Compare the original version and recover the current lease."]
  e --> b
~~~

## A new trial or study arrives · Reviewer

**assurance** · modeling, measure, tracking, design_trade · 5 entries

Calibration, planning and observation require distinct checks.

~~~mermaid
flowchart TD
  a["A new trial or study arrives"] --> b{"Workspace evidence owner"}
  b -->|"Confirmed"| c["The recipient can explain the source and uncertainty."]
  b -->|"Interrupted"| d["A record cannot be independently confirmed."]
  d --> e["Reopen the original evidence and keep the hold."]
  e --> b
~~~

## An operator checks a production rollout · Administrator

**trust** · rollout, share, dispatch · 4 entries

A public sample cannot carry workspace authority.

~~~mermaid
flowchart TD
  a["An operator checks a production rollout"] --> b{"Admetos and Fabric1"}
  b -->|"Confirmed"| c["Access and delivery are independently verified."]
  b -->|"Interrupted"| d["A valid manifest coexists with an unconfigured service."]
  d --> e["Review identity, deployment flags, storage, grants and event receipts separately."]
  e --> b
~~~

## A second operator reproduces a claim · Reviewer

**repeat** · challenge, dispatch, rollout · 2 entries

Reviewers need the exact inputs and the right instructions.

~~~mermaid
flowchart TD
  a["A second operator reproduces a claim"] --> b{"Fabric1"}
  b -->|"Confirmed"| c["The recorded cases, release and skill package can be identified."]
  b -->|"Interrupted"| d["An omitted test or asset changes the review."]
  d --> e["Rebuild from the named version and compare before repeating the test."]
  e --> b
~~~

## An operator proposes a correction · Release reviewer

**revision** · instrument, deadline, replace, verify_loop · 4 entries

Proposals and operational evidence need distinct controls.

~~~mermaid
flowchart TD
  a["An operator proposes a correction"] --> b{"Workspace owner"}
  b -->|"Confirmed"| c["The reviewer can reproduce the baseline, change and limits of a claim."]
  b -->|"Interrupted"| d["The replacement alters exposure, ownership or evidence."]
  d --> e["Return to the pinned source and request a fresh comparison."]
  e --> b
~~~

## A team proposes to change who gets service or review · System reviewer

**service** · coordinate, challenge_cutoff · 4 entries

Persistent obligations and finite observations need different evidence.

~~~mermaid
flowchart TD
  a["A team proposes to change who gets service or review"] --> b{"Workspace owner"}
  b -->|"Confirmed"| c["A reviewer can follow the setting to its effects at the enclosing system."]
  b -->|"Interrupted"| d["A favorable local result hides a different recipient or a missed obligation."]
  d --> e["Reopen the original with the same input IDs, schedule and authority."]
  e --> b
~~~

## An order is proposed for a shared process · Project reviewer

**turn_review** · distinguish_visits, reserve_turns, run_cells · 6 entries

Simulated timing and reported decisions provide different kinds of evidence.

~~~mermaid
flowchart TD
  a["An order is proposed for a shared process"] --> b{"Workspace owner"}
  b -->|"Confirmed"| c["A reviewer can trace a proposed result back to the tested orders and each authorized choice."]
  b -->|"Interrupted"| d["A change of actor, order or source invalidates the reconstruction."]
  d --> e["Recover the original study, inspect the affected prefix and resume under the recorded owner."]
  e --> b
~~~

## A scheduling proposal covers multiple services. · Reviewer

**fleet_studies** · share_machine, test_fleet, repeat_study · 6 entries

Fleet completion requires both operational coverage and attributable observations.

~~~mermaid
flowchart TD
  a["A scheduling proposal covers multiple services."] --> b{"Workspace owner"}
  b -->|"Confirmed"| c["Each scoped component has a result or an explicit outstanding decision."]
  b -->|"Interrupted"| d["A worker loses its grant, its receipt, its budget or the observed request."]
  d --> e["Use the last verified study record and reconcile remaining scope before making more calls."]
  e --> b
~~~

## A proposal changes a nested physical system. · Verification lead

**engineering_review** · account_material, search_designs, size_network · 7 entries

A feasible allocation can still fail after installation.

~~~mermaid
flowchart TD
  a["A proposal changes a nested physical system."] --> b{"Model owner"}
  b -->|"Confirmed"| c["A reviewer can reproduce the claim, its scope and a condition that would invalidate it."]
  b -->|"Interrupted"| d["The grouping, bound, counterfactual, receipt or pinned source is missing."]
  d --> e["Recover the original release and the last complete record. Recheck affected parent and child results."]
  e --> b
~~~

## A proposed controller affects nested systems. · Model reviewer

**control_review** · limit_design, regime_review · 6 entries

A successful fixed trajectory does not cover all disturbances or handoffs.

~~~mermaid
flowchart TD
  a["A proposed controller affects nested systems."] --> b{"Engineering lead"}
  b -->|"Confirmed"| c["Each condition has a scope, witness and decision."]
  b -->|"Interrupted"| d["One certificate or assumption cannot be reproduced."]
  d --> e["Recover the original model, coordinates and check. Narrow any unsupported claim."]
  e --> b
~~~

## A reading, command or response was lost. · Incident reviewer

**signal_recovery** · price_information, run_signals · 5 entries

Two identical installations may be in different states.

~~~mermaid
flowchart TD
  a["A reading, command or response was lost."] --> b{"Shift owner"}
  b -->|"Confirmed"| c["Resolve the affected exposure without changing any unrelated installation."]
  b -->|"Interrupted"| d["The receipt disagrees with the leased attempt or the round is closed."]
  d --> e["Read the authoritative project and make a new decision about any remaining tasks."]
  e --> b
~~~

## A planned assignment or reserved step cannot proceed. · On-call operator

**authority_review** · scope_agent, restore_access · 4 entries

A plan, credential and permission to perform an external action have different lifetimes.

~~~mermaid
flowchart TD
  a["A planned assignment or reserved step cannot proceed."] --> b{"Workspace owner"}
  b -->|"Confirmed"| c["The operator can distinguish missing authority, an unresolved attempt and a blocked dependency."]
  b -->|"Interrupted"| d["Unknown identity, stale installation, failed comparison or an uncertain effect."]
  d --> e["Recheck the same workspace and lease. Reconcile uncertainty before retry."]
  e --> b
~~~

## A drawing conceals a missing route or common fault. · Service designer

**service_path** · reach_service · 4 entries

Visual redundancy can mask dependence on the same underlying source.

~~~mermaid
flowchart TD
  a["A drawing conceals a missing route or common fault."] --> b{"Systems engineer"}
  b -->|"Confirmed"| c["The owner can replay the crossing, a cheaper alternative and the remaining gap."]
  b -->|"Interrupted"| d["A rank changed or a cut cannot be reproduced."]
  d --> e["Recover the exact revision, boundary and cause assignments."]
  e --> b
~~~

## Two repairs report the same mean with different risk. · Reliability analyst

**rate_history** · staff_repairs · 3 entries

An outage budget concerns the distribution over the horizon.

~~~mermaid
flowchart TD
  a["Two repairs report the same mean with different risk."] --> b{"Service owner"}
  b -->|"Confirmed"| c["Inspect compatible time windows, crew exposure and a checked export."]
  b -->|"Interrupted"| d["Comparison inputs diverge or the rate interval remains open."]
  d --> e["Recover the original log and baseline plan."]
  e --> b
~~~

## A replacement or timed change cannot be repeated. · Change manager

**installed_change** · replace_component, install_waves, confirm_handoff · 4 entries

Matching final outputs cannot establish safe intermediate use.

~~~mermaid
flowchart TD
  a["A replacement or timed change cannot be repeated."] --> b{"Systems owner"}
  b -->|"Confirmed"| c["Rebuild the observable choice, affected configuration and original evidence."]
  b -->|"Interrupted"| d["A private action, arrival or lost reply changes the decision."]
  d --> e["Restore the version pins and inspect the earliest divergence."]
  e --> b
~~~

## A proposed workload or retry exceeds a known boundary. · Application operator

**limited_service** · assign_team, compare_intake, recover_document · 4 entries

Counting tools, successful jobs or retries alone can hide a blocked operation.

~~~mermaid
flowchart TD
  a["A proposed workload or retry exceeds a known boundary."] --> b{"Installation owner"}
  b -->|"Confirmed"| c["Determine what is installed, who can execute it and which results are confirmed."]
  b -->|"Interrupted"| d["Incomplete discovery, missing work or a conflicting write."]
  d --> e["Return to the pinned operations and the original receipt."]
  e --> b
~~~

## A merge appears to work in isolation. · Contributor

**integration_change** · combine_edits · 4 entries

An edit that succeeds on a single instance can conflict with an enclosing constraint.

~~~mermaid
flowchart TD
  a["A merge appears to work in isolation."] --> b{"Integration engineer"}
  b -->|"Confirmed"| c["Both teams can reproduce the decision in the installed context."]
  b -->|"Interrupted"| d["A changed port invalidates an earlier check."]
  d --> e["Rebuild the revision from its three inputs and trace the original signals."]
  e --> b
~~~

## A customer reports a large throughput loss after connecting a cooling circuit. · Simulation reviewer

**audit_connection** · connect_clocks · 5 entries

One link can carry the input that makes the other link consequential.

~~~mermaid
flowchart TD
  a["A customer reports a large throughput loss after connecting a cooling circuit."] --> b{"Systems engineer"}
  b -->|"Confirmed"| c["Distinguish the clock change, isolated signals and feedback interaction before proposing a new design."]
  b -->|"Interrupted"| d["An apparently safe connection fails as part of a closed loop."]
  d --> e["Open all signal combinations at a common step. Repeat at half the step and review the failed measurements."]
  e --> b
~~~

## An agent suggests a lower gain after reviewing a high peak. · Design reviewer

**trace_change** · trace_measure · 5 entries

A local slope cannot predict a change to protection events or prove suitability outside tested cases.

~~~mermaid
flowchart TD
  a["An agent suggests a lower gain after reviewing a high peak."] --> b{"Control engineer"}
  b -->|"Confirmed"| c["Separate the local effect, actual replay and disposition for each check and each installed instance."]
  b -->|"Interrupted"| d["The measurement ties on a plateau, depends on a threshold or changes where its maximum occurs."]
  d --> e["Compare both sides, repeat at a smaller step and select each held case before considering a new revision."]
  e --> b
~~~

## The best result for one load has no independent confirmation. · Design reviewer

**test_load** · tune_design · 5 entries

A local interval measures a finite approximation and gives no safety claim for a physical installation.

~~~mermaid
flowchart TD
  a["The best result for one load has no independent confirmation."] --> b{"Systems engineer"}
  b -->|"Confirmed"| c["The distinct tests, allowed changes, before and after results and the exact scope of the review."]
  b -->|"Interrupted"| d["One change looks strong in a local model yet fails outside its design cases or at another time step."]
  d --> e["Reserve separate cases, inspect the most stressed requirement and recheck the original report."]
  e --> b
~~~

## One passing regional test leaves shared pressure untested. · Operations engineer

**inspect_joint** · revise_joint · 4 entries

A measured time window does not establish stability after it ends.

~~~mermaid
flowchart TD
  a["One passing regional test leaves shared pressure untested."] --> b{"Control engineer"}
  b -->|"Confirmed"| c["The assignment table, sequence of revisions, paired replay and mode classification."]
  b -->|"Interrupted"| d["A growing mode is hidden by the original simulation duration."]
  d --> e["Recheck the selected revision under a stricter feedback requirement."]
  e --> b
~~~

## A partially declared resource could exceed its limit. · Capacity reviewer

**check_charges** · prove_capacity · 4 entries

An encoded load calculation cannot reserve capacity or attest operational overlap.

~~~mermaid
flowchart TD
  a["A partially declared resource could exceed its limit."] --> b{"Reliability engineer"}
  b -->|"Confirmed"| c["A numeric receipt, one schedule, input bounds, the smallest failing count and source digest."]
  b -->|"Interrupted"| d["The observed schedule violates exclusivity or the system revision has changed."]
  d --> e["Return to the source and update the actual scheduling assumption."]
  e --> b
~~~

## A sampling clock could conceal an operating limit violation. · Instrument reviewer

**review_time** · verify_time · 4 entries

A continuous bound assumes a fixed affine model. An operational decision needs independent review.

~~~mermaid
flowchart TD
  a["A sampling clock could conceal an operating limit violation."] --> b{"Systems engineer"}
  b -->|"Confirmed"| c["A checked review, a first time bracket and the measurements from one common replay."]
  b -->|"Interrupted"| d["An altered source, ambiguous coupling or a coarse enclosure prevents a decision."]
  d --> e["Confirm how the rates are related and repeat the study against the intended installation."]
  e --> b
~~~

## A feasible correction may cost too much in a different condition. · Policy reviewer

**review_choice** · price_readings · 4 entries

A proposed setting needs independent review before anyone changes a live system.

~~~mermaid
flowchart TD
  a["A feasible correction may cost too much in a different condition."] --> b{"Operations engineer"}
  b -->|"Confirmed"| c["A pinned decision, matched alternatives, a verified deadline and a sequence of actual readings."]
  b -->|"Interrupted"| d["A hidden value, invalid timing or an evidence gap blocks the next step."]
  d --> e["Check the condition table, review the limits and repeat the same decision against a verified revision."]
  e --> b
~~~

## A proposed controller names a pricing rule, a study and a delay. · Independent reviewer

**audit_dispatch_delay** · dispatch_late · 5 entries

Safe schedules in isolation can require information the dispatcher cannot have in time.

~~~mermaid
flowchart TD
  a["A proposed controller names a pricing rule, a study and a delay."] --> b{"Service designer"}
  b -->|"Confirmed"| c["An independent reviewer can recover the policy, price bound and information assumptions using the same study."]
  b -->|"Interrupted"| d["An outside history has no admissible response, two histories disagree or the replayed bound differs."]
  d --> e["Rebuild the source packet, locate the first incompatible prefix and compare the proof with the recorded review."]
  e --> b
~~~

## A caller cannot tell whether a start was charged. · Billing operator

**audit_work** · meter_work · 3 entries

Summing only the latest page can understate usage. Repeating the call can consume another slot.

~~~mermaid
flowchart TD
  a["A caller cannot tell whether a start was charged."] --> b{"Workspace operator"}
  b -->|"Confirmed"| c["Reconcile the charge against its workspace receipt without replaying the original task."]
  b -->|"Interrupted"| d["The counters are stale or an older receipt lacks a projection."]
  d --> e["Check the recorded run identifier, finish a bounded migration and compare the same month again."]
  e --> b
~~~

## A proposed change names a reusable subsystem. · Reviewer

**verify_replacement** · size_replacement · 4 entries

A spare may reserve power even when it carries no traffic. A local limit does not establish a fleet limit.

~~~mermaid
flowchart TD
  a["A proposed change names a reusable subsystem."] --> b{"Systems engineer"}
  b -->|"Confirmed"| c["The reviewer can replay the limiting load without changing the system or granting a write."]
  b -->|"Interrupted"| d["The previous report disagrees with the source or applies to a different set of installations."]
  d --> e["Recover the version and identify the exact path. Re-run the study against the complete declaration set."]
  e --> b
~~~

## Two sites compete for the same reserve. · Reviewer

**regional_load** · size_installed · 6 entries

Local success cannot establish a shared limit or distinguish a specific missed condition.

~~~mermaid
flowchart TD
  a["Two sites compete for the same reserve."] --> b{"Capacity engineer"}
  b -->|"Confirmed"| c["The reviewer can reproduce coverage, cost and the first unresolved comparison."]
  b -->|"Interrupted"| d["An imported result has changed or the recorded load is outside the study."]
  d --> e["Repeat from the original system and compare the study identity before reviewing evidence."]
  e --> b
~~~

## A short demonstration conceals a delayed response. · Systems reviewer

**signal_review** · compare_dynamics · 4 entries

A finite observation and a uniform disturbance limit support different decisions.

~~~mermaid
flowchart TD
  a["A short demonstration conceals a delayed response."] --> b{"Controls engineer"}
  b -->|"Confirmed"| c["A reviewer can explain the test coverage, clock, error assumptions and response difference."]
  b -->|"Interrupted"| d["A reset, sample interval or observed quantity changed."]
  d --> e["Rebuild the model and the experiment before comparison."]
  e --> b
~~~

## An aggregate improvement lacks independent support. · Evaluation owner

**lineage_review** · review_evidence · 3 entries

Repeated derivations from one source can conceal a regression.

~~~mermaid
flowchart TD
  a["An aggregate improvement lacks independent support."] --> b{"Workspace reviewer"}
  b -->|"Confirmed"| c["A reviewer can reproduce the same authorized dependency path and comparison."]
  b -->|"Interrupted"| d["Access or family membership changed."]
  d --> e["Confirm the latest workspace scope and start a fresh review."]
  e --> b
~~~
