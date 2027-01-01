# Distributed search

[Run the crane](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=sweep) · [Inspect a failed regional design](https://docs.admetos.si/pipes/lab#/studio?example=regions&view=sweep) · [Agent procedure](../../src/skills/distribute-search/SKILL.md)

## Decide what to evaluate

Save the original assembly, alternatives, legal host settings and measurement rules together. Write down the priority, maximum cost, screening loads, unseen confirmation loads and work budget before comparing anything. A complete search covers every affordable rank in this finite library. A sampled search cannot certify an optimum. Neither implies fitness outside the modeled loads.

Open **Checks → Sweep**. The browser preview can split work across one to four dedicated workers in the current tab. Keep the tab open. Signed-in workspaces can retain the plan, leases, results and study and share them across authorized sessions. A user or agent must actually request work. Use the comparison matrix, select a rank, read the installed choices and investigate one failed measurement at both time steps. Choose confirmation only after freezing the selection. Open the recorded experiment to compare the finalist with the original.

### What a worker can reuse

The browser gives a dedicated worker one copy of the design library and a screening plan stripped of reserved loads. The worker checks the source release once, prices each allowed replacement, and reuses that compiler and the ordered rank intervals for subsequent groups. Switching releases or plans needs a new worker. The signed single-group operation still checks the stored release, workspace and lease for each assignment.

A trial can reuse the equations of the currently installed design. Every run gets its own settings, sampled inputs, controller, delay history, integration stages, results and diagnostics. Each Runge–Kutta stage writes its own slopes and computed values. The flow ledger reads all four stages before the next interval reuses the memory. Changing the design discards its numerical program. Reserved loads, study ceilings and protected inputs are checked again at confirmation.

To check isolation, run `node scripts/verify-sweep.mjs --compare`. It rebuilds each group separately, compares the complete receipts with the worker session in reverse assignment order, then checks the same shortlist with a different reduction order. The regional exercise also has a separate analytic queue solution. A different rank, score, trace, receipt or reserved decision fails the check.

### Reproduce two decisions

| Source | Screen | Result | Reserved check |
| --- | --- | --- | --- |
| Crane | All 153 configurations at two payloads and two time steps | Nine pass. Ranks 94 and 145 are on the cost, risk and error frontier. Rank 94 costs six units | The 70 N drive, angle and rate feedback and gain 120 pass at 18 kg on 1.1 m and 28 kg on 1.6 m |
| Regional inference service | 4,097 configurations out of 18,446,744,073,709,551,616 with 32 independently replaceable units | 2,222 pass. The sampled winner 14129926622496892199 costs 58 units and uses 42,350 W | At 96 jobs per hour with a five percent eastward shift, east retains 4.8 jobs and south 12. Both exceed the limit of two. Keep this design unconfirmed |

The regional case uses idealized continuous queues. It excludes cold starts, cross-region routing, failures and burstiness. It is a regression test, not a capacity commitment. The crane is a simulated illustration. No method in this study controls a machine.

## Coordinate with MCP

Discover `sweep` for the coordinator, `screen` for each worker. Grant read and design rights only as needed. Restrict each worker to `screen_sweep` at the authorization layer. Server checks still apply with a filtered profile. Direct tool names are shown below. For a managed Admetos connection use `admetos_call` with `name` prefixed by `pipes_`, the same `arguments`, and a valid mandate if required. Check live discovery before issuing work.

1. Save the reviewed example with `save_assembly` and get its release. Quote with `inspect_sweep`. Replace all identifiers in the following examples with the returned values.

```json
{"view":"quote","release":"RELEASE","request":{"preset":"crane"}}
```

2. Compare the work estimate against your budget. For custom work use `designs`, `partSize`, `finalists` and `study` as in the [crane protocol](review/sweep-protocol.json). Do not set ranks or trials. A different group size needs another quote. A coordinator starts the exact approved request via `run_experiment`.

```json
{"release":"RELEASE","spec":{"sweep":{"op":"start","request":{"preset":"crane"},"expected":"QUOTE_ID"}}}
```

3. Poll `inspect_sweep` with `{"view":"status","id":"QUOTE_ID","limit":8}`. Send only one ready group to each authorized worker, for example `screen_sweep` with `{"id":"QUOTE_ID","part":0}`. On busy wait until retryAt. On an ambiguous response check the same group before retrying. A completed group returns its original receipt. Stop on revoked authority. A coordinator can send `{"op":"pause","id":"QUOTE_ID","rev":0}` inside spec.sweep with the latest revision. Diagnose repeated lease failures before resuming with a fresh revision.
4. Once all groups are complete send `freeze` with the current id and rev. Page through `frontier`, `shortlist` or `leaderboard`. Use `{"view":"rank","id":"QUOTE_ID","rank":"94","condition":0,"limit":3}` to replay just one screening case. Keep rank as decimal text. Retain the decision ID.
5. Submit confirmation separately, using the actual frozen revision and decision.

```json
{"release":"RELEASE","spec":{"sweep":{"op":"confirm","id":"QUOTE_ID","rev":1,"decision":"DECISION_ID"}}}
```

6. Fetch status and inspect the recorded study via `inspect_experiment`. Check final.confirmed, improvement, safety and model assumptions before any approved draft. Leave reserved failures in the evidence. If you now use them to improve the design, create a new study with new independent confirmation cases.

## Work, privacy and failure boundaries

Groups contain 1–48 alternatives, each with the original for comparison. Choose 2–4,097 configurations including the original, up to 192 groups, 2–60 finalists and at most 32,768 planned simulations subject to ordinary study limits. The estimate includes two clocks, repeated originals, shortlist replay and final comparison. Failed attempts, expired work and manual replay can spend more compute. The crane needs 764 simulations in 13 groups. Five larger groups give identical measurements with 732 simulations. The 133 regional groups need at most 17,016 simulations.

The server reconstructs the release and computes each group. It accepts no client-supplied measurements. A 90 second lease, revision and expiry check protect commits. Three expired claims in one epoch hold a group for investigation. A pause invalidates outstanding claims. A repeated confirmation after a lost response can recover the recorded study. Receipt digests detect accidental changes. They are not signatures. Keep identifiers and stored evidence within the authorized workspace. Lifecycle events carry counters and decision status without sample readings or raw model inputs.

### When several servers pick the same group

Each call checks the current actor, search and part in one storage snapshot. The reply to the application server contains a revision, state, engine, group count, attempt counters, times and the receipt ID when one exists. It omits results, the search plan, held conditions and the system itself. Only a successful claimant proceeds to load the study and system. The grant is checked again at both commits. If access ends while waiting, the call cannot recover a receipt under that grant.

On a single application server, overlapping claims for the same workspace, search, revision and group can wait for one lease request. A waiting call receives only a wake signal. Each reads storage again with its own credentials. A successful read can show a live lease or a completed receipt. A pause, denial or uncertain response may leave nothing to reuse. Recheck status instead of claiming again immediately.

An instance allows up to 2,048 open claim windows, 256 per workspace, 4,096 waiting calls in all and 64 waiters per window. The window closes after 4.5 seconds even if the reply is still in flight. A late operation cannot begin through a closed window. A lease already submitted can still commit. The 90 second storage lease is independent. Other instances may race. Conditional writes in the database decide the winner.

In **Release review → Design search claims** an operator can compare open windows and waiting calls with cumulative lease requests sent, waits, observations, fresh checks required, rejected calls and expired windows. Counts cover all workspaces in one process. A wait can outlive a refresh. A restart resets the counters. No identity, group ID or receipt appears in that report. A timeout says nothing about whether a write succeeded. See [document recovery](storage-recovery.md) for safe limits on retrying.

### Verify a storage upgrade

Install the new `documents:screenStatus` query ahead of the application change. Older servers keep using their existing calls. An application that cannot check a group stops. It never falls back to a read that skips current access. Test the staged change with `tests/unit/claim-window.test.ts` and `tests/unit/studio-sweep-service.test.ts`. The loopback cases require an isolated Convex deployment and an explicit test flag. Compare the JSON byte counts on the same fixture, excluding envelopes and transport overhead.

## Method and checks

The [MapReduce paper](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) motivates reproducible partitions and an order-independent reduction. [pstack](https://github.com/backnotprop/pstack) informed the separation of independently runnable tasks from review. Fabric1 uses its own leases and accepts one validated result per group. Assignment uses disjoint integer intervals across affordable nonzero ranks, with a seeded offset within each interval. See the [Lean proof](../../kernels/sweep/Sweep.lean) for the integer partition properties. It makes no statement about a physical simulation or runtime.

The reducer checks rank coverage, repeated original, release, plan and receipts. A prefix minimum over risk retains nondominated cost, risk and objective triples. The deterministic shortlist keeps the original, the winner, available matched reversals and alternatives. Every shortlisted screening row must match before reserved cases can run. A study with no passing candidate skips those cases.

Run `node scripts/verify-sweep.mjs` to repeat both [protocols](review/regions-protocol.json), the grouping comparison, and 4,000 generated checks each for trade-offs and sampling. Compare against [recorded evidence](review/sweep-check.json). See the [private relay](../../workers/sweep/README.md) for operational limits.
