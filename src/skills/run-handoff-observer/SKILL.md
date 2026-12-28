---
name: run-handoff-observer
version: 1.0.0
description: Check one approved job against its independent record. Report the observation once and preserve uncertain receipts for reconciliation.
triggers:
  - verify one handoff order
  - send one observation receipt
  - reconcile an uncertain observer
tools:
  - work_project
capabilities:
  - runs:write
---

# Run a handoff observer

## When to use

Use this with the trusted private observer for one seat in a published handoff. A separate operator selects the project, version, study, review, task, seat, attempt, clock, units, deadline and maximum cost. The observer has no duty to approve, actuate, search the workspace or choose another job.

## Steps

1. Take only the approved `fho_` reference. The private Worker loads the matching order. The trigger never supplies an order body, destination, credentials, price or reading. Refuse sample orders, expired orders and a mismatched release.
2. Keep the record source independent. It looks up an immutable job record with the exact subject. It receives no expected setting or times. If the record is missing, wait for the source. Never infer values or copy a proposed schedule.
3. Use a dedicated direct MCP-only grant restricted to work_project, or Admetos with a covering mandate and separate identity. Check the pinned descriptor. The Worker reserves the attempt once in the shared journal before claiming. Only use the guarded, named, read-only timed claim.
4. Compare the returned task, version, attempt, review, round, seat, units, clock, expected study and fee cap. Keep lease expiry separate from model ticks. Submit the original observed launch, completion, value, unit and unique evidence reference on the exact ticket. Genuine mismatches must reach Fabric1. They can stop the project.
5. On a lost report reply the runner can retry the same report once before both deadlines. Never reacquire or bill a second time. Use the same order reference on the private status endpoint. Escalate uncertain claims, reports and charges to the operator. A new reference cannot release the same attempt.

## Done when

The operator compares the receipt to the project in Projects → Observers, optionally matching the original source record locally. Return the order reference, status, call count, confirmed and unresolved microdollars only. An independent human reviews the round. This grant cannot read the whole project or authorize an external action.
