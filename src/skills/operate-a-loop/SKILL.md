---
name: operate-a-loop
version: 1.2.0
description: Review a standing objective, compare execution evidence and propose a bounded revision without activating it.
triggers:
  - compare loop versions
  - propose a scheduled workflow
  - check the first affected run
tools:
  - list_loops
  - get_loop
  - measure_loop
  - propose_loop_version
  - replay_workflow_version
  - get_replay
  - start_loop_run
  - get_run
capabilities:
  - systems:read
  - systems:write
  - runs:read
  - runs:write
---

# Operate a measured loop

## When to use

A workspace has a recurring objective. You need to inspect an active version, measure results or propose a change. Use the smallest grants for the current task. A read-only investigation needs no write capability.

## Steps

1. Read list_loops, then get_loop for one ID. Record the active version and workflow pin. A proposal is separate from activation. A new objective requires another loop.
2. Call measure_loop with loopId and versionId. Check count, more, reliability, failed runs, open work, cancellation and cost. Rates exclude cancellations. External sources require separate authorized evidence. Do not treat missing data as zero.
3. For one adoption, call measure_loop with loopId and view followUp. Keep its id as activationId for further calls. Open firstRun via get_run when permitted. Use view triggers only if needed. Check phase before interpreting a change. Delivery counts every start and excludes corrected results. Adjusted change uses the previous mix. Missing groups and open work give bounds. No automatic adoption follows.
4. For a weekly target, propose a measure with id completion, label Completion, source { "tool": "measure_loop", "args": {}, "path": "$.metrics.completionRate" }, direction at_least, target 0.95 and horizon P7D. Choose a target from the actual requirement. Cost uses microdollars and duration uses milliseconds.
5. Use propose_loop_version with the same objective, chosen workflow pin, measures, skills, triggers and autonomy. Preserve existing limits. A person must activate the exact version and separately authorize scheduled starts. Confirm replay evidence where required.
6. With a tracked baseline, call replay_workflow_version with systemId, the proposed loopVersionId and scope activation. Read practice.holds and example first. Inspect get_replay only for needed details. A net improvement can hide a lost case. Report open work, corrections and coverage of the latest 32 starts. Leave sign-off to an administrator. Repeat after any intervening change.
7. Only on an authorized manual request, use start_loop_run with the loop ID, reviewed activationId and a durable idempotencyKey. Keep input identical on retries. Confirm the returned version and follow the workflow journal. Do not start a second job to compensate for an unverified schedule.

## Done when

Report the version, coverage, interval, target status and unresolved evidence. Separate observations from proposals and name the remaining human decision.
