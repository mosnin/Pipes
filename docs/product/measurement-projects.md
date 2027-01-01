# From a model to a reviewed finding

[Rehearse a project](https://docs.admetos.si/pipes/lab#/studio?example=cooling&view=decisions) · [Operating guide](https://docs.admetos.si/pipes/measurement-projects) · [Agent instructions](../../src/skills/collect-measurements/SKILL.md)

A measurement policy can be reused by another system. After each observation, the surviving models determine which record to retrieve next. This makes the project responsive to the evidence without giving a worker control over the branch.

```mermaid
flowchart LR
  a[Saved system] --> b[Reproduce measurement policy]
  c[Optional calibration] --> b
  b --> d[Evaluate and review a draft]
  d --> e[Launch published version]
  e --> f[Claim trial request]
  f --> g{Compare reading to bands}
  g -->|No compatible model| h[Stop and investigate]
  g -->|More evidence needed| f
  g -->|Common action| j{Human review}
  j -->|Reject| k[End project]
  j -->|Accept| l[Return one finding]
  l --> m[Parent system]
```

## Contract

1. Use [measurement planning](decisions.md) and save the source. For the cooling example, `save_assembly` and `plan_measurements` both accept `{"source":"cooling"}`. Keep the ID from the first and plan digest from the second.
2. Call `draft_system` with measurements containing source, expected, and for custom comparisons, spec. For a saved calibration, include study and omit spec.worlds. A workspace lookup, content check and replay restore the admitted models. The digest binds the saved source, study ID if any and normalized specification. The server derives the interval table and retains its digest. The version stores the setup for review. Compact lists omit it.
3. The compiler expands only the minimax policy and combines disjoint intervals at a test if they leave identical sets of models. Counts are limited by 128 tasks, 32 reachable paths, eight outcomes per test and the existing model work bound. No partial plan is dispatched. An immediately common action produces one human review. An unresolved or unaffordable plan produces no draft.
4. The version is a normal governed draft. Inspect declared task costs, reliability assumptions and deadlines. Evaluate before a human publishes. Scheduling simulations exercise every path and estimate completion under altered service times. They establish neither the integrity of the evidence nor production latency.
5. Launch uses a fresh project. A worker needs runs access and must select measurement on both queue and claim. A normal worker serving the same role sees the separate ordinary queue. The project actor, grant, attempt and lease are checked on report. The ticket correlates a receipt with its slot. It does not authenticate the actor. Earlier observer results are withheld from subsequent observers in the compiled plan.
6. Match the test, conditions, units, clock and time against the original trial. The worker reports the numeric value, independent trial ID and evidence reference as described in the skill. The service rejects stale tickets, duplicate keys, mismatched units, supplied routes and reuse of an ID in the same project. An unexplained valid value is retained and charged once, then stops the project. It cannot be retried until it happens to fit. Inspect the assumptions before starting over.
7. One person reviews all readings and original records. Rejection ends the project. A multi-branch acceptance feeds a local `merge` performer. It has no lease, vote or worker cost. Its output is the review note and `joinedFrom` identifies the selected input. A generic result merge also works on other mutually exclusive branches. Missing or competing exits cannot supply a result. Every external effect still needs direct human approval.
8. In a [composition](nested-execution.md), wire the finding to the parent as a result or wait only. Each mounted copy has independent task IDs and claims. Track instance spend, attempts and closed branches. Review operator notes before sharing them. A results link carries their contents. A wait-only link carries no answer. A worker grant may independently authorize reads from the same workspace. Data minimization in the packet is not an authorization boundary.

## Evidence and operations

The sample uses invented identifiers and simulated values. The [optional private R2 reader](../../workers/observations/README.md) matches a single organization-specific record to the request. Use the relevant authentication, retention and source controls separately. A matching value cannot prove a trial was independent or a sensor was accurate. No part of this compiler operates equipment. Model thresholds and test credits describe the planning problem. Worker charges and provider charges are separate. Trial identities, raw readings, stored settings and reviewer text stay out of the Admetos relationship summary.

The following checks can be repeated from the repository root.

| Check | Coverage |
| --- | --- |
| `SYSTEMS_PRO=/path/to/systems-pro node scripts/verify-measurement-projects.mjs` | [Results](review/measurement-projects.json) cover 72 histories including closed boundaries, interior samples and values with no match. Every one of the eight paths was reached. The independent Systems Pro check agreed on 288 limits including 108 expected holds. |
| Same script, independent thermal response | 4,096 seeded nested projects, 7,779 readings and 1,240 stale attempts rejected. All reviews matched the closed-form rack response. Of 3,530 simulated acceptances, 1,778 passed a note and 1,752 passed no answer. The other 566 rejected reviews stopped. |
| [Two Worker bundles](review/observation-worker.json) | Local workerd, service bindings, local R2 and intercepted MCP calls to the command engine. Four correct reviews, nine invalid records and one unexplained value. No model calls. |
| `npx vitest run tests/unit/{measurement-project,observation-worker,cloud-convex,cloud-mcp,cloud-load}.test.ts` | Runtime, storage, queue segregation, duplicate receipts, access, simulation and composition checks. The additional local provider case requires the opt-in disposable loopback fixture. |
| `tests/e2e/measurement-project.spec.ts` | Rehearsal and manual submission, approval, rejection, discrepancy and download at four widths. |

The 4,096 projects run sequentially in process using synthetic clocks. The concurrency test separately checks eight readers on one record and three simultaneous copies of each receipt against disposable Convex. Neither result estimates production throughput.
