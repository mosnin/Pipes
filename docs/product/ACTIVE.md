# Fabric1 engineering blueprint

[Try the public lab](https://docs.admetos.si/pipes/lab#/studio) · [Find a capability](https://docs.admetos.si/pipes/lab#/map?view=product) · [Review the catalog](README.md#release-inventory) · [Trace all 34 journeys](journeys.md) · [Read the decision record](review/2026-12-28/decisions.md)

**28 December 2026 · Revision 12.** Follow one system from an idea to a finding a second system can use. This map covers the reviewed [Pipes source](https://github.com/mosnin/Pipes/tree/719e241a35f63f5de08db504258879f45419f6ed), a released [sample build](https://github.com/mosnin/Pipes/tree/1afe53d28a2a258d154b1e6b6840d27b47b70951) and the [guide release](https://github.com/mosnin/zeroindex-theme/tree/1bffeeb28698b2bd862a5abca73565d5cad22fb0). Organization rollout remains on hold.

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
| Coordinate competing requests | [Dispatch policy](turn-policies.md) built from a schedule study | Outside turns, permitted responses, original table and evidence per occurrence | Inspect the earliest losing choice. A rejected [turn transcript](turn-projects.md) cannot enter the enclosing review. |
| Use findings in a second system | [Measurement project](measurement-projects.md) or reviewed handoff | Original source, policy, conditions, review and the chosen output | Preserve unexplained readings. A review that ends in refusal cannot release a result. |

The same component can appear at multiple levels. Definitions supply common behavior. Instance paths separate local state and settings. A feedback edge can connect components without creating an infinite containment chain. A running project keeps its original definitions even if an author revises the library.

## Follow a design through several levels

1. In [Regional service](https://docs.admetos.si/pipes/lab#/studio?example=regions&view=sizing), expand the service, East and one processor. There are four choices at each of 32 labelled positions. Each region sums its local processors and returns the surplus above its own minimum. The network takes the smallest surplus and checks the shared supply.
2. Compare the [sampled proposal](distributed-search.md) with the [exact allocation](system-sizing.md). The earlier choice used 42,350 W and satisfied the shared ceiling but missed the new rate requirements at three sites. The cheapest feasible allocation costs 52 and uses 41,900 W. At 41,000 W the exact count is zero. Moving the supply above 41,900 W does not by itself increase the minimum local reserve.
3. Pin the release, policy and selected rank. Reconstruct each installed unit and compare the baseline and candidate on four design loads and two separate reserved loads. The candidate passed its twelve runs. A different queue discipline, demand model or deadline requires a new check.
4. For coupled behavior, [replace crane parts and tune the controller together](joint-design.md). Revert changes one by one and jointly. For larger studies, [split the search](distributed-search.md) across scoped workers. Check the committed group receipts, freeze the decision and recheck the selected cases before using a result.

## Trace physical quantities

- [Shared storage](shared-stocks.md) determines whether two instances draw on one quantity. Keep the actual grouping and initial inventory with the model.
- [Material balance](material-balance.md) accounts for opening and closing levels, ingress, egress and transit contents. Check the enclosing ledger and the installed component before explaining a deficit.
- [Material origins](material-origins.md) compares two complete histories consistent with the same measurements. A range is often the strongest justified statement. A flow ledger cannot by itself establish perfect mixing or uniquely identify a source.

## Run studies with agents

- Plan a [minimal grant](agent-permissions.md) for each role. Use the guide profile to find the relevant skill. Read the effective permissions before assigning work. A worker can be limited to one server-calculated screening group.
- Inspect the [operating range](operating-range.md) and decide which measurements could change the recommendation. Start one [agent study](studies/README.md) or [compare a parent and its pinned components](studies/batches.md) with shared call, concurrency and error limits.
- Preserve the scope of unstarted and failed work. After an interruption check the receipt or checkpoint, reconcile uncertain effects and only then issue the next call. [Study tracking](studies/tracking.md) separates call time, simulated behavior and import time. The operator chooses whether to send numeric evidence to MLflow.
- For work that competes for a machine, compare [reservation windows](shared-pools.md) with [decisions that depend on observed requests](coordination.md). Keep outside requests in every comparison. Look for two equal histories requiring different actions before approving a plan.

## Trace the same decision through two plants

1. In [Four production turns](https://docs.admetos.si/pipes/lab#/studio?example=shifts&view=schedules), compare 16 possible orders. Select **Dispatch policy**. Of the eight passing orders, six can be guaranteed when intake chooses turns 1 and 4 and the dispatcher answers on 2 and 3. An earlier decision cannot depend on the last request.
2. Inspect the [alternative assignments](turn-policies.md). Giving the dispatcher turn 4 as well keeps all eight passing orders, at the expense of an outside choice. Keep the two-turn agreement. Save the source, record the experiment and draft a [turn system](turn-projects.md). Evaluation and publication have separate decisions.
3. Start the [two-plant shift](https://docs.admetos.si/pipes/lab#/systems?network=plants). Two plants share a design and each has two presses. In **Turns**, simulate the team. Each copy has its own receipts. Review the four orders. Follow the four approved transcripts to the shift lead. On another project decline one order and confirm that the shift stops.
4. For longer histories, compare the [required shifts](requirements.md) of two evaluation labs. Identify which repeated state needs [event memory](event-memory.md). A separate count for each lab shortens the longest wait in one design, yet fails more [arrival orders](schedule-tests.md) than a shared count. Keep that tradeoff visible.

## Follow the cooling example

1. Open [measurement planning](https://docs.admetos.si/pipes/lab#/studio?example=cooling&view=decisions). Compare four possible models. The adaptive panel costs at most three credits under its assumptions. A fixed panel costs five.
2. Save the source and draft a measurement system. Inspect the eight possible paths. Evaluate the plan, inspect its limits and accept only a reviewed version.
3. In the sample, record 301.5 K for T1 and 4.2 for T2 in the displayed units. Inspect A4 and the returned finding. Repeat in a fresh project with 303 K at T1. The ledger must preserve the unexplained reading and stop.
4. Change one assumption and make a new version. Return through the project to its pinned source and compare both versions. Keep model predictions, test observations and human decisions separate.

## Challenge the replenishment network

1. Open [Shock response](https://docs.admetos.si/pipes/lab#/studio?example=supply&view=response). Follow a change across four sites. Inspect a signed replay before interpreting the local approximation.
2. Compare the five candidates in [Resilience](https://docs.admetos.si/pipes/lab#/studio?example=supply&view=resilience). The first winner crosses the 2× distance limit under a new mix of disturbances. Check both signs for every candidate again.
3. Freeze the new choice. Compare the original and selected systems under the reserved mix. The exact [regression check](resilience.md) concerns which known designs failed on this finite set. It cannot certify future behavior.

## Follow a finding through several levels

- In the [twin tanks](https://docs.admetos.si/pipes/lab#/studio?example=tanks&view=placement), move the same volume into one tank and out of its twin. Compare the hidden direction with the common reading. Require survival of one sensor loss and inspect the price. Hand the proposal to a [channel review](placement.md) team with the pinned source.
- Coordinate [two evaluation labs](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress) that reuse the same team. Inspect the 28-event longest gap for a west language result. Group by system to see it rise to 34 and identify the first of nine missed handover commands.
- Compare [delivery review thresholds](https://docs.admetos.si/pipes/lab#/systems?network=dispatch&view=cutoffs). At −2 the recorded examples improve from eight correct to nine. On fresh paired cases the draft instead delivers seven correct to the parent’s eight. At 4, keep five truncated histories unknown.
- At [drive transfer](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=timing), inspect the first 483 samples, starting at tick zero. The first obligation is open. Extend through tick 483 and follow the missed deadline to the winding. Compare the same [contract](timing.md) across two clocks before accepting a proposed change.
- Open the [research council](https://docs.admetos.si/pipes/lab#/systems?network=research&impact=1) and inspect the affected recipients. Change one replica, publish one evaluated parent at a time and check that its sibling keeps the original pin. See [component change impact](upgrades.md).
- For a standing procedure in a connected workspace, rehearse both methods on the same admissions. Compare [post-activation delivery](../loops.md#check-what-changed-after-adoption) at a common trigger mix. A change in mix can reverse a ranking. Treat open admissions as unresolved.

## Find evidence

| Question | Record | How to read it |
| --- | --- | --- |
| Which screen, skill or API supports the job? | [current.json](current.json) | 69 areas, 70 tool names, 60 skills. Filter `catalog` by ID, route, tool or skill. An area without `sample` has no direct example URL. |
| Who makes the decision? | [Journeys](journeys.md) and [blueprint](blueprint.json) | 95 components along 34 paths. Read both branches, transfers and how to resume. |
| What supports that statement? | [Inventory](inventory.json) and [product record](product.json) | 149 facts and 54 support operations. Source, tests and owner decisions are distinct. |
| Which changes need review? | [Change scope](review/change-scope.json) | 1,181 paths from revision 3, including 153 with direct citations. The other 1,028 have supplemental regression assignments. A filename match supplies no test evidence. |
| Which checks actually ran? | [Verification](review/verification.json) and [challenge record](blueprint-audit.json) | 1,394 checks across 195 files with a disposable local provider. 180 browser cases each on the staged and public sample. Product Pro detected 260 deliberate map defects. Shared suites count once in the total. |
| Is the organization ready? | [Release manifest](review/2026-12-28/release.json) and [cutover](cutover.md) | Compare this record with current public contracts. The map carries no authority to activate a service. |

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

The first command rebuilds the review in memory and compares every generated file. The second verifies release digests and compares the checked-in catalog to the working application. Ordinary tests check snapshot consistency between releases. The [decision record](review/2026-12-28/decisions.md) explains how to capture a new review.
