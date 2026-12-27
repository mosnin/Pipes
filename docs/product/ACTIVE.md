# Fabric1 engineering blueprint

[Try the public lab](https://docs.admetos.si/pipes/lab#/studio) · [Find a capability](https://docs.admetos.si/pipes/lab#/map?view=product) · [Review the catalog](README.md#release-inventory) · [Trace all 18 journeys](journeys.md) · [Read the decision record](review/2026-12-27/decisions.md)

**27 December 2026 · Revision 6.** Follow one system from an idea to a finding a second system can use. This map covers the reviewed [Pipes source](https://github.com/mosnin/Pipes/tree/8ade1e9000719fb7e0971b7857d8b927fa850053), a released [sample build](https://github.com/mosnin/Pipes/tree/339c11331862db22d9d93f25ac1274617ee39326) and the [guide release](https://github.com/mosnin/zeroindex-theme/tree/81c2d89e0c0eb553cc62aaaf79c01ce0a3909186). Organization rollout remains on hold.

```mermaid
flowchart TB
  subgraph sample["Public lab · deployed · example data"]
    Browser["Current tab"] --> Try["Design, simulate, review"]
    Try --> Export["Download a definition"]
  end
  subgraph candidate["Organization build · developed and tested · rollout pending"]
    Export -. "explicit import and local review" .-> Draft
    Person --> Accounts["Admetos Accounts"] --> Permit
    Agent --> Gateway["MCP gateway or scoped direct client"] --> Permit
    Permit{"Organization, role, policy, grant"} --> Draft
    Draft["Workflow, system or assembly draft"] --> Test["Simulate and challenge"]
    Test --> Review{"Human release decision"}
    Review -->|revise| Draft
    Review -->|publish execution plan| Project["Pinned project and subprojects"]
    Project --> Worker["Claim, attempt, review"]
    Worker --> Journal[("Convex journal")]
    Journal --> Measure["Evidence, incidents, outcomes"]
    Measure -->|propose a change| Draft
    Journal --> Outbox["Admetos events and delivery receipts"]
    Journal --> Graph["Workspace graph of work"]
  end
  Graph -. "separate grants" .-> Directory["Shared task references"]
  Graph -. "optional projection" .-> Neo["Neo4j"]
  Measure -. "manual export" .-> Tracking["MLflow"]
```

## Choose the right object

| Job | Start with | What to keep | Where to look when it fails |
| --- | --- | --- | --- |
| Explain how something behaves | [Assembly](studio.md) of definitions, occurrences, equations, connections and ports | Version closure, units, initial state, controller and shared resources | Expand the instance path. Check the failed signal or [event trace](scenarios.md). |
| Compare alternatives | [Study](study-history.md) with fixed cases and a separate challenge | Source reference, inputs, solver settings, measures and counterexamples | Check step sensitivity, coverage and independence in [evidence review](study-review.md). |
| Repeat a procedure | [Workflow](https://docs.admetos.si/pipes/editor) with typed branches and gates | Saved graph, version and run journal | Open the failing step, preserve the initial input and review the proposed correction. |
| Allocate responsibility | [System](nested-execution.md) of tasks and released children | Version pins, result edges, wait edges, owner and [limits](route-limits.md) | Trace the affected instance. A waiting parent cannot assume access to a private child result. |
| Do the work | [Project](dispatch.md) launched against one version | Actor, lease, attempt, deadline, declared cost, receipt and result | Recover the existing attempt. Reconcile an uncertain effect before issuing more work. |
| Use findings in a second system | [Measurement project](measurement-projects.md) or reviewed handoff | Original source, policy, conditions, review and the chosen output | Preserve unexplained readings. A review that ends in refusal cannot release a result. |

The same component can appear at multiple levels. Definitions supply common behavior. Instance paths separate local state and settings. A feedback edge can connect components without creating an infinite containment chain. A running project keeps its original definitions even if an author revises the library.

## Follow the cooling example

1. Open [measurement planning](https://docs.admetos.si/pipes/lab#/studio?example=cooling&view=decisions). Compare four possible models. The adaptive panel costs at most three credits under its assumptions. A fixed panel costs five.
2. Save the source and draft a measurement system. Inspect the eight possible paths. Evaluate the plan, inspect its limits and accept only a reviewed version.
3. In the sample, record 301.5 K for T1 and 4.2 for T2 in the displayed units. Inspect A4 and the returned finding. Repeat in a fresh project with 303 K at T1. The ledger must preserve the unexplained reading and stop.
4. Change one assumption and make a new version. Return through the project to its pinned source and compare both versions. Keep model predictions, test observations and human decisions separate.

## Find evidence

| Question | Record | How to read it |
| --- | --- | --- |
| Which screen, skill or API supports the job? | [current.json](current.json) | 41 areas, 68 tool names, 34 skills. Filter `catalog` by ID, route, tool or skill. An area without `sample` has no direct example URL. |
| Who makes the decision? | [Journeys](journeys.md) and [blueprint](blueprint.json) | 60 components along 18 paths. Read both branches, transfers and how to resume. |
| What supports that statement? | [Inventory](inventory.json) and [product record](product.json) | 85 facts and 25 support operations. Source, tests and owner decisions are distinct. |
| Which changes need review? | [Change scope](review/change-scope.json) | 659 paths from the prior review, including 63 with direct citations. The remainder have supplemental regression assignments. A filename match supplies no test evidence. |
| Which checks actually ran? | [Verification](review/verification.json) and [challenge record](blueprint-audit.json) | 1,079 checks across 159 files with a disposable local provider. 44 browser cases each on the staged and public sample. Product Pro detected 147 deliberate map defects. Shared suites count once in the total. |
| Is the organization ready? | [Release manifest](review/2026-12-27/release.json) and [cutover](cutover.md) | Compare this record with current public contracts. The map carries no authority to activate a service. |

## What remains before organization traffic

- Accounts discovery and client registration matched. The public service still differed on sign-in mode, events and MCP inventory. Recheck public declarations with `npm run -s check:deployment -- --public`.
- Prepare the production identity, session, storage, lifecycle and delivery configuration. Verify membership removal, a second tenant, grant withdrawal, backup restoration, a scoped tool read and an acknowledged event in an isolated canary.
- Activate workers and projections separately. Check retention, admission limits, costs, revocation and alert routing before raising concurrency. Give operators a way to pause new work without deleting unresolved receipts.
- The application owner records the rollout decision. Repeat checks after a revision, deployment or grant change. These engineering results do not establish service availability or an independent compliance opinion.

## Reproduce the review

Use a full Git clone, Node 24, Python 3.11+ and [Product Pro](https://github.com/mosnin/product-pro/tree/ff9daea449bf6222bc8fed14958ffe89ae942582) at the pinned revision. Run from the repository root.

```sh
PRODUCT_PRO=/path/to/product-pro python3 -B scripts/record-product.py
FABRIC1_RELEASE_CANDIDATE=1 npx vitest run tests/unit/product-map.test.ts tests/unit/release-map.test.ts
```

The first command rebuilds the review in memory and compares every generated file. The second verifies release digests and compares the checked-in catalog to the working application. Ordinary tests check snapshot consistency between releases. The [decision record](review/2026-12-27/decisions.md) explains how to capture a new review.
