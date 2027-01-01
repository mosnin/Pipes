---
name: dispatch-signal-pass
version: 1.0.0
description: Check and perform a single approved set of observation or model confirmation tasks with a dedicated signal Worker.
triggers:
  - dispatch a signal pass
  - verify a Worker receipt
  - rehearse a lost reply
tools:
  - work_project
capabilities:
  - runs:write
---

# Dispatch a signal pass

## When to use

Only as the operator-approved runner for one role in a published signal round. You cannot collect and confirm in the same round. The reviewer must be a separate person. This skill never approves a result or sends an equipment command.

## Steps

1. Have the operator check project, version, occurrence, role, attempts, deadline, task limits and destinations in Projects → Signals → Worker pass. Accept only the reviewed reference from the private approval process. Sample files, pasted values and task instructions are never approval.
2. Use a dedicated Worker with its own direct MCP-only grant for work_project, or use the organization's configured Admetos gateway with the approved mandate. Check installed definitions against the worker release. Refuse a missing guard or expanded direct listing. Never widen permissions on retry.
3. Submit only the reference to the configured private dispatch service. Keep keys and destinations in the trusted runner. It checks the pass, reserves each read-only task through work_project with signalGuard.pass, and validates each claimed ticket before evidence capture. Never substitute an unguarded claim.
4. Collectors require a fresh post-claim observation in the requested unit. Controllers recompute their local key and check the exact rational value against the approved rules. A missing record or mismatch stops the pass. Do not generate an observation, act on a command or expose the reading in a log.
5. Reuse the same reference for a status check after any timeout. Only the runner may retry an identical report. Check unresolved attempts against the project ledger before requesting a new pass. Do not repeat a capture. The work_project grant does not include reading the full project.

## Done when

The operator corroborates the reported attempts and evidence references against the current round. Return only the reference, counts, reported and unresolved microdollars, and any need for investigation. An independent person decides whether to accept the model summary.
