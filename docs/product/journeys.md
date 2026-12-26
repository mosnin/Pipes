# fabric1 · blueprint 3

Can a team or a fleet take a procedure from draft to a measured result, recover from interruptions and reuse the exact work safely?

## Record and replay a reviewed run. · Workflow owner

**first_run** · A procedure needs a repeatable result.

~~~mermaid
flowchart TD
  n0["Admetos Accounts · Sign in and choose a workspace"]
  n1["Fabric1 · Workflows and templates"]
  n0 --> n1
  n2["Fabric1 · Workflow editor"]
  n1 --> n2
  n3["Fabric1 · Memory, decisions, rails, loops and triggers"]
  n2 --> n3
  n4["Fabric1 · Run journal"]
  n3 --> n4
  n5["Fabric1 · Approval inbox"]
  n4 --> n5
  n6["Fabric1 · Replay and compare"]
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
  n0["Fabric1 · Workflows and templates"]
  n1["Fabric1 · Agent builder"]
  n0 --> n1
  n2["Fabric1 · Workflow editor"]
  n1 --> n2
  n3["Fabric1 · Reusable system"]
  n2 --> n3
  n4["Fabric1 · System planner"]
  n3 --> n4
  n5["Fabric1 · Evaluations"]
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
  n1["Fabric1 · Agent procedures"]
  n0 --> n1
  n2["Fabric1 · System planner"]
  n1 --> n2
  n3["Fabric1 · Project dispatch"]
  n2 --> n3
  n4["Fabric1 · Run journal"]
  n3 --> n4
  n5["Fabric1 · Approval inbox"]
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
  n0["Fabric1 · Models and simulations"]
  n1["Fabric1 · Trace and delivery history"]
  n0 --> n1
  n2["Fabric1 · Graph of work"]
  n1 --> n2
  n3["Fabric1 · Replay and compare"]
  n2 --> n3
  n4["Fabric1 · Evaluations"]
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
  n0["Fabric1 · Workspace and personal settings"]
  n1["Fabric1 · Memory, decisions, rails, loops and triggers"]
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
  n0["Fabric1 · Project dispatch"]
  n1["Fabric1 · Recovery and evidence"]
  n0 --> n1
  n2["Fabric1 · Trace and delivery history"]
  n1 --> n2
  n3["Fabric1 · Approval inbox"]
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
  n0["Fabric1 · Activity and notification preferences"]
  n1["Fabric1 · Trace and delivery history"]
  n0 --> n1
  n2["Fabric1 · Graph of work"]
  n1 --> n2
  n3["Fabric1 · Optional graph projection"]
  n2 --> n3
  n4["Fabric1 · Run journal"]
  n3 --> n4
  n4 --> q{"Is the displayed information current?"}
  q -->|"Yes"| b0["Inspect the run and respond"]
  q -->|"No"| b1["Refresh from the workspace"]
~~~

**Interruption** · The projection lags. Ignore stale derived state. Reopen from the native record.

**Proof** · State and version are confirmed from the authoritative store.

**Yes** · Source record and revision match → Inspect the run and respond

**No** · A stale or absent projection → Refresh from the workspace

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
