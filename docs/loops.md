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
