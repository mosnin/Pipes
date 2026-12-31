# Metering a workspace

A project, an evaluation trial and a workflow each start a run. A workflow
launched as part of a project also has its own run. Reporting a project task
alone does not count as completing a workflow step. Separate the number of
executions, agent calls and steps from estimates of model spend.

## Read the totals

Open **Monitoring** for the current month. The usage view also lets you
inspect earlier months. The signed workspace endpoint is
`GET /api/usage?month=2026-12`. It uses the caller's current workspace and
plan. Omit the month to use the current UTC month. A summary has the following
fields.

| Field | Meaning |
| --- | --- |
| `totals` | Starts, completed workflow steps and calls. A call is an API call, MCP call or webhook reception. |
| `byMetric` | Individual event totals before groups are combined. |
| `daily` | Active UTC dates with start, step and call counts. Dates containing only decision records do not add activity rows. |
| `decisions` | Separate fast and deliberate decision quantities and total reported cost in microdollars. |
| `included`, `overage`, `overageCents` | Included units and an estimate using the current plan. This is insufficient for invoice reconciliation across plan changes. |

Keep the event journal for investigations. Monthly counters contain counts by
date, metric and workspace. They omit input text, outputs, names, actor IDs,
workflow IDs and event IDs. They are still organization data. Apply access,
backup, transfer and retention requirements to both the journal and its
projection.

## One transition and its receipt

- A start or step commit includes the usage receipt, the work record, the
  change journal and any applicable delivery record. A failed revision,
  release, access or quota check commits none of these writes.
- A retry with the same start key, trial slot or step key returns existing work
  when the first commit succeeded. Reuse the original identity and request.
  After a lost reply, inspect the project or run before submitting anything
  with a different key. Work without an idempotency key has no equivalent
  replay guarantee.
- A child workflow start is part of the parent's claim. A project with a
  workflow task can consume the last monthly start and leave no allowance for
  that child. The child claim must then wait for capacity or a plan change.
- The Free plan admits up to 100 run units per UTC month across that
  workspace. Both built-in stores check remaining starts with the write.
  Convex checks the indexed range in the same transaction. The single-process
  development store reads, checks and writes synchronously. Plug-in
  repositories without transactional admission retain a preflight check and
  should not be used for concurrent quota enforcement.
- API, MCP, webhook and decision meters are standalone writes. They do not
  guarantee delivery or execution of the separate external request. An
  optional reporter runs after a successful commit. An outage or a lost reply
  can leave that external report missing. Reconcile from the authoritative
  data before billing.

## Deploying the read model

1. Back up the target and restore it in an isolated environment. Deploy the
   Convex schema, indexes and functions before the app. Wait for
   `documents.by_usage_state` and `usage_totals.by_month` to be ready.
2. With a provider operator identity, run
   `npx convex run --prod documents:reindexUsage '{}'` on the intended
   deployment. Each invocation folds at most 32 unmarked receipts and marks
   them in the same mutation. Repeat until `more` is false. Repeating after a
   lost reply is safe. This is an internal operation with no public route.
3. Compare representative months against the original receipts, including
   two workspaces, a prior plan, a month boundary and a retry. Confirm that
   another invocation reports zero indexed records. Stop on malformed legacy
   quantities or month references and reconcile them before opening traffic.
4. Deploy the application and run an isolated canary. Check the last available
   start, a duplicate launch, a held child, revocation and delivery receipts.
   Watch document timeouts, conflicts, queue age and spending.
5. If you roll back the app, keep the compatible Convex functions active.
   Do not revert the writer independently or restore a subset of the tables.
   Restore receipts, markers, counters and work records from the same snapshot
   if a data rollback is necessary. Indexing legacy receipts cannot recreate
   a historic receipt that was never written.

A fully indexed monthly read touches at most 64 populated counters. A Free
start reads only the 16 possible start counters. Other receipts use the other
48 counters. Reads during migration also count unmarked legacy rows. A month
with more than 512 unmarked receipts falls back to the original full reader
until indexing catches up. That path can exceed provider limits for a large
month. Finish the migration before fleet traffic. The store also updates
the affected counters when a source receipt is corrected or removed.

## Reproduce the checks

Run `npx vitest run tests/unit/usage-commit.test.ts` for conflict, rollback,
correction, duplicate, summary and migration tests. The connected case is
opt-in and requires the isolated loopback Convex test environment.

Run `node scripts/verify-usage.mjs` from the repository root to compare the
production counter reducer with an independent sum of final receipts.
The synthetic month starts with 1,000,000 receipts, corrects 24,198 and
removes 7,875. The 992,125 retained events represent 836,550 starts, 836,574
steps and 2,509,718 calls. The numeric monthly result takes 2,126 bytes of
JSON. Event JSON totals 103,939,384 bytes and all 64 counter bodies take
120,001 bytes. These are serialized payload sizes in the offline case.
Measure actual throughput, latency, storage, contention and cost on the
selected deployment with the intended tenant mix.
