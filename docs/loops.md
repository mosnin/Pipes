# Loops

A loop is a standing objective, how its progress is measured, and the workflow
version that pursues it. Fabric1 pins workflow versions, records executions and measures
completion, latency and cost. External metrics need a separate source.

## Shape

- **Head** (`Loop`, document kind `loop`): name, the workflow it runs, the
  objective, state (`draft`, `active`, `paused`, `archived`), the active and
  latest version. Written with compare and set on `rev`.
- **Version** (`LoopVersion`, kind `loop_version`): objective, 0 to 5
  measures, 1 to 10 triggers, autonomy, optional rails and skills, and the
  workflow version it pins. Written once and never again. Its id is `lv_` and
  the hash of the loop id and the canonical content, so the same content is
  the same version and publishing it twice changes nothing.
- **Workflow version** (kind `workflow_version`, id `<systemId>/<versionId>`):
  the frozen run snapshot a loop version pins. `versionId` is `wfv_` and the
  first 128 bits of the snapshot's sha256, the same id a run carries
  (docs/run_journal.md), and `contentHash` is the full hash. A run of the loop
  uses this snapshot, never the live design, and Pipes refuses to run one
  whose content no longer matches its hash.

A different objective is a different loop: publishing one is refused.

## What is accepted

The version normalizer accepts manual and schedule triggers, and the autonomy
modes `propose` and `act_with_approval`. It rejects invalid schedules, time
zones, skills or measure definitions. The performer still needs a permitted
connection and explicit approval steps for sensitive actions.

## Access and operations

- Editors can create a loop or propose another version. Both stay drafts.
- Only a person with `loops.manage` can activate a version, pause or archive.
  They can require a passing replay when the workflow pin changes.
- A caller with `runs.operate` can start an active loop. Starts check the head
  revision again in the commit. A competing pause or activation wins cleanly.
  Keep the input and retry key together. Pause prevents new starts. Existing
  runs retain their own budgets and cancellation controls.
- Viewers can inspect the pinned workflow, targets and execution history.
  Workspace and workflow scope apply on each read.

Open Agents, choose Loops and select a standing objective. The version menu
can show a proposal while the current version continues to run. New proposals
can keep the workflow pin or take a fresh snapshot. The additional loop
limits can only tighten the workflow step count, duration, cost and concurrency
limits. Both the snapshot and the extra limits are preserved for replay.

## Dispatch

A schedule in a proposal is inert. A manager must explicitly enable scheduled
starts for that activation. Prior activations are unaffected. The authenticated
`/api/cron/schedules` handler collects enabled loop timers when an operator
calls it. Call once per minute for minute-level resolution. A late invocation
coalesces up to five wall-clock minutes into the newest eligible slot. Longer
gaps require operator review. The IANA zone determines the civil minute.
A repeated local minute reuses its durable key. A nonexistent minute is skipped.
The system does not create a scheduler or perform workflow steps on deployment.

## Evidence

Use `measure_loop` with `loopId` and optionally `versionId`. Both `systems:read`
and `runs:read` are required for MCP. The result summarizes up to 150 recently
updated runs on that version. A cancellation does not enter the completion
denominator. Displayed intervals use Wilson at 95 percent. The history begins
with runs indexed by this release. Older journals remain available in Runs.

For example, set a target of 90 percent completion among settled runs that
started in the last seven days.

```json
{
  "id": "completion", "label": "Completion",
  "source": {"tool": "measure_loop", "args": {}, "path": "$.metrics.completionRate"},
  "direction": "at_least", "target": 0.9, "horizon": "P7D"
}
```

Built-in targets use fixed ISO durations in weeks, days, hours, minutes or
seconds. Relative directions compare adjacent windows. A clipped result
withholds a verdict. Unsupported sources stay external, and a missing
denominator stays pending. Nothing in a measure can launch a gateway tool.

## Interfaces

The direct MCP endpoint exposes `list_loops`, `get_loop`, `measure_loop`,
`create_loop`, `propose_loop_version` and `start_loop_run`. Use the
`operate-a-loop` skill for a focused operating procedure. Signed-in browser
clients use `/api/loops` and `/api/loops/[loopId]`. A read with
`?measure=1&version=<versionId>` also returns the bounded list of run headers.
Head changes emit audit records and queue Admetos events. Inspect external
delivery separately.

## Review a proposed version

In Agents → Loops, select a different version and inspect the changed fields. **Rehearse version** tests the proposed and current rules against the latest 32 starts of the current activation. **Review pairs** shows the individual journals behind the comparison, including the strongest exception and any corrections. An improved aggregate can still hide a lost success. A human administrator chooses the required evidence and authorizes future starts. [Read the paired review contract](observed.md#rehearse-a-change-against-one-activation) before using the API.

## Check what changed after adoption

An **activation** records one human decision. A version can be activated more than once. Even a restart on the same pin creates a new activation. Repeating a request for the already active configuration leaves it alone. Each admission carries the activation ID in its journal. Existing runs continue on the earlier pin.

Choose the candidate in Agents → Loops. An administrator selects 5, 10, 20, 50 or 100 starts and activates the version. The API accepts any integer from 5 through 100. The default is 20. The editor sends the head revision a person reviewed. A concurrent proposal, release, role change or suspension prevents the superseded review from taking effect. Save the activation link and open **First affected run** to inspect its journal. The run links back to the same decision. Previous activation follows the prior record, including after a rollback. Activating an earlier version is a new decision.

### Read the comparison

The baseline is the last N admissions on the immediately preceding activation. The new window contains the first N on this activation. The index uses database insertion order within the organization and activation. A late completion, correction or cancellation updates the same position. The report keeps the first run available even after it leaves the version summary. An old run without a recorded activation cannot enter either window by timestamp inference.

- Delivery counts completed starts without a recorded correction. It cannot establish answer quality. Cancellations, failures and corrections stay in the denominator. Open starts contribute 0 to the low end and 1 to the high end. Charges include all admitted starts. The legacy version summary has a different denominator.
- An earlier activation with too few starts, a missing record or an interrupted new window supplies no overall change. Once both windows fill, the lower bound subtracts the best earlier outcome from the worst later outcome. The upper bound uses the opposite endpoints. A correction can revise these observations.
- The adjusted comparison weights each later trigger rate by that trigger’s share of earlier starts. If the earlier window had a trigger absent later, allow its rate to range from 0 to 1. A new trigger appears in the raw calculation and has zero historical weight.
- A reversal requires complete, settled windows with every earlier trigger represented. Windows come from different periods. This is descriptive evidence. The bounds describe missing or unsettled outcomes and make no statistical confidence or causal claim.
- Review the strongest exception in each window. Corrections take priority over failures and cancellations. Within each class the largest reported expense wins. The first admission breaks ties.

In one synthetic support case the prior version delivered 2 of 2 manual starts and 4 of 8 MCP starts. Its replacement delivered 7 of 8 manual starts and 0 of 2 MCP starts. The raw rate rose from 60% to 70%. At the prior mix the new rate was only 17.5% and delivery fell in both groups. A review should investigate this change before broader adoption.

### Restore a specific decision

Open `/loops/{loop}?activation={activation}` after checking into the workspace. Read `GET /api/loops/{loop}?followUp=1&activation={activation}` for the two windows. Omit the activation to address the latest one. A prior untracked version has no follow-up. In a mixed rollout, upgrade writers together before trusting coverage. An old writer cannot attribute its admissions. Deploy the Convex schema and functions before the application.

An MCP reader with the required grants can call `measure_loop` with `{"loopId":"…","view":"followUp"}`. Keep the returned `id` as `activationId`. Select `view: "triggers"` for specific groups. These reads omit run inputs, outputs, grant details and actor names. Agents cannot activate. A client starting work should provide `activationId` and a stable `idempotencyKey`. Reusing a key across activations fails closed.

### Independent checks

The [adoption tests](../tests/unit/loop-adoption.test.ts) exercise concurrent admission, approval withdrawal, restarts and corrections. [Delivery tests](../tests/unit/delivery-windows.test.ts) enumerate 64 settlements of six unresolved cases. Run the following from the repository with Agent Core Pro at `89032f3b99e2bc22b1795d90995b0d96d647a344`.

```sh
AGENT_CORE_PRO=../agent-core-pro node scripts/verify-delivery.mjs
```

The [controlled comparison](product/review/delivery.json) covers 431,722 synthetic starts. It checks provisional delivery against Agent Core Pro’s review matrix. A separate rational calculation assigns each earlier start its later group rate and checks both extreme settlements. The 189 reversals describe this generator only.

The design draws on [Pearl on Simpson’s paradox](https://ftp.cs.ucla.edu/pub/stat_ser/r414.pdf), [Klein and Schoenborn on direct standardization](https://www.cdc.gov/nchs/data/statnt/statnt20.pdf), and the [Google SRE discussion of canary releases](https://sre.google/workbook/canarying-releases/). Trigger mix is one possible source of distortion. Timing, difficulty and other unrecorded differences remain.
