# Signal passes

[Rehearse in the public lab](https://docs.admetos.si/pipes/lab#/studio?example=shifting&view=signals&panel=round) · [Private Worker runbook](../../workers/signals/README.md) · [Skill](../../src/skills/dispatch-signal-pass/SKILL.md) · [Agency and availability](cutover.md)

Two service regions reuse one policy. They can each see the same category labels and still need different decisions at the same time. A controller for one region cannot use a receipt from the other. The project owns the clock, leases, evidence, money and decision. A short-lived pass lets a private Worker ask for a precise subset of those leases. A person still reviews the result. Nothing in this protocol authorizes equipment, financial or other external action.

## What travels with a pass

| Boundary | Pinned facts | Deliberately excluded |
| --- | --- | --- |
| Project | Project ID, published version, review task identifying the occurrence, policy reference, hold and time unit | Customer input, workspace secrets, instructions, parent results |
| Role | One collector or controller role, one or more task paths, required next attempt per task | Identity credentials, actuator, destination URL and authority to review |
| Collector | Units, range, uncertainty and observation lifetime | Controller tables and other roles |
| Controller | Each task's subscriptions and local rule table, with exact rational values | Raw measurements, unrelated controllers, sibling rules |
| Capacity | Per-task caps, their sum, count of concurrent leases, issue and expiry instants | Unrelated tasks and permission to exceed other project limits |
| Approval | An operator places the exact reviewed file under its content reference in the private role-specific store | Any claim of approval based on the hash alone |

A task's identity inside a parent is the published occurrence, including its namespace. Every claim checks the specific task and review at the server. Another task can advance the project revision without invalidating this one. If a previous attempt was taken, the guard cannot claim its replacement. The guard narrows an individual claim and cannot change what the underlying credential could otherwise do. Keep the credential out of model context and trigger input.

```mermaid
sequenceDiagram
  participant Op as Operator
  participant W as Role Worker
  participant F as Fabric1
  participant R as Private reader
  participant P as Reviewer
  Op->>W: Reference of an approved file
  W->>F: Check installed operation
  W->>W: Reserve the pass once in R2
  W->>F: Claim the named occurrence and attempt
  F-->>W: Scoped ticket with lease deadline
  alt Collector
    W->>R: Ticket and collection conditions
    R-->>W: Post-claim sample and version
  else Controller
    W->>W: Derive local key and compare exact rule
  end
  W->>W: Write a private evidence reference
  W->>F: Record a typed result at the assigned price
  F-->>W: Acknowledge attempt and charge
  W-->>Op: Return a compact dispatch receipt
  P->>F: Verify ledger and decide on model summary
```

## Rehearse a failure

Use the [signal round example](signal-rounds.md). Save the source, draft the signal system, run the evaluation and publish the example version. Start the project. In **Projects → Signals → Worker pass** choose the role and check only the intended paths. The panel lists blocked work and limits the exported selection to eligible work. Server authority, project capacity, user separation and time are checked again at claim.

Select both collector tasks. Set two parallel leases and a five-minute pass. Run each case on a fresh copy. The example uses a synthetic per-task price of 1,000 microdollars capped by the cheapest selected task. A production deployment sets its own agreed price. The charge for recording evidence is separate from the model's service cost and the infrastructure bill.

| Case | Claims | Report sends | Evidence matching the copy | Reported | Unresolved upper bound |
| --- | ---: | ---: | ---: | ---: | ---: |
| Two midpoint readings | 2 | 2 | 2 | $0.002 | $0 |
| First reply lost | 2 | 3 | 2 | $0.002 | $0 |
| Evidence delayed 61 seconds | 2 | 0 | 0 | $0 | $0.02 |
| Four confirmations after two observations | 4 | 4 | 4 | $0.004 | $0 |

The dropped reply occurs after the simulated transaction. A retry uses the same key and same payload. Each rehearsal uses a project copy, including cloned grants of responsibility at the task level. It never starts a network operation. **Save receipt** exports the observed outcome on that copy. Checking it against an untouched project should show zero matches. In a real project, compare the actual receipt against the refreshed ledger. A failure to match may mean a different attempt, a stale view, an unrecorded response or an invalid file. Treat imported files as untrusted.

The public sample marks exports as sample. The private Worker rejects that environment. The workspace export button prepares an unsigned file, and a separate operator reviews it against the authoritative project. Never promote a sample by editing its environment field.

## Execution contract

- **Throughput.** One pass holds up to 32 tasks and allows up to four concurrent leases, also bounded by project policy. The total price ceiling is the sum of the selected task caps. Each can have a different cap. The server atomically checks its own remaining budget and project parallelism.
- **Clock.** Choose a one-, five- or fifteen-minute pass. The application shortens it to the project deadline or the first known observation cutoff. The expiry is exclusive. A 60-second lease and the remaining signal validity can stop work earlier. The guard checks admission time. The Worker also checks before reading, recording and sending. A request already in flight can arrive later. The server still checks the lease and measurement lifetime.
- **Replay.** A conditional write reserves one approved file. Its task keys join the pass prefix, role and task ID. There is no retry of an ambiguous claim, acquisition or stamp. The runner can retry an identical report once after a lost transport reply or server unavailability. A rejected or throttled reply requires review. A start without an outcome is a hold. This design does not promise distributed exactly-once execution.
- **Privacy.** A ticket includes only the assigned observation conditions or the controller's subscribed categories. A principal assigned several tasks can observe their combined information. Split identities and passes for stricter boundaries. The Worker journal records a ticket, version reference and agreed cost. The server retains a category, validity time and reference for each accepted reading. Preserve the original measurement separately in the authorized store.
- **Review.** An independent person checks actor separation, validity, subscription rules, evidence and the summary. The pass does not publish a model or lift existing release gates. A summary from a nested child remains a model result.
- **Reconciliation.** “Reported” comes from matched acknowledgements in the dispatch file. “Unresolved” is a conservative upper bound for ambiguous attempts. The comparison looks for the referenced evidence on the intended task and attempt. It can establish a project record even if a report response was lost twice. The account ledger remains authoritative for exact charges, especially after retries.

## Agent and operator responsibilities

For the managed Admetos path use the installed organization, an appropriate service credential and a mandate. Discovery checks the named operation with `admetos_describe` before calling `admetos_call`. The direct path requires an MCP-only grant with exactly `work_project` and `runs:write`. Its unfiltered discovery list must contain just that operation. Check the [assignment](assignments.md) independently before rollout. The single-tool listing uses 2,285 bytes or 608 o200k_base tokens in the tested revision. Full discovery takes 62,404 bytes or 14,959 tokens. These measurements cover serialized descriptor arrays. The runner makes no model request.

Use the [Worker runbook](../../workers/signals/README.md) for private buckets, service bindings, costs, journal paths, telemetry, deployment and rollback. Keep dispatch disabled when a matching app, database, identity, private perimeter, evidence source or operator review is unavailable. Monitor the project and Admetos event path separately. The absence of data from an optional monitor does not imply success.

## Evidence

- [Lease guard and pass tests](../../tests/unit/signal-pass.test.ts) exercise wrong version, sibling occurrence, next attempt, cost, expiry, changed definition, added tool, withdrawn approval, replay, source units, stale samples and independent controller rules.
- [Database integration](../../tests/unit/signal-pass-convex.test.ts) runs two copies through the actual MCP route and two one-tool credentials. Opposite inputs produce local keys 00 and 11. Twelve accepted results cost 1,668 microdollars in total, despite a deliberately lost acknowledgement on each role. A claim carrying the other occurrence's review ID receives no work.
- [Cloudflare runtime test](../../tests/support/edge-runtime.ts) runs the compiled modules locally with private bindings and R2. Eight simultaneous requests share a single start. Two lost replies on a report leave an unresolved cost while the project retains the accepted evidence.
- [Browser checks](../../tests/e2e/worker-pass.spec.ts) cover 320, 390, 1,024 and 1,440 CSS pixels, two color modes, ready task selection, receipt imports, role isolation and exports. Each environment uses synthetic inputs. Production reliability and capacity remain to be measured.

[Return to the product map](README.md)
