# Fabric1 engineering blueprint

[Try the public lab](https://docs.admetos.si/pipes/lab#/studio) · [Find a capability](https://docs.admetos.si/pipes/lab#/map?view=product) · [Review the catalog](README.md#release-inventory) · [Trace all 62 journeys](journeys.md) · [Read the decision record](review/2027-01-01-systems/decisions.md)

**1 January 2027 · Revision 20.** Follow one system from an idea to a finding a second system can use. This map covers the reviewed [Pipes source](https://github.com/mosnin/Pipes/tree/8f41c3ccf717d9f2d82bcc37d9398a6722292a1c), a released [sample build](https://github.com/mosnin/Pipes/tree/4171bc572f17cee093e163ad54381fa53e9659c6) and the [guide release](https://github.com/mosnin/zeroindex-theme/tree/822d72a078097190e8faad4e63466120ad5e2362). Organization rollout remains on hold.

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
    Role["Skill assignment"] -. "compare allowed tools" .-> Permit
    Permit{"Organization, role, policy, grant"} --> Draft
    Draft["Workflow, system or assembly draft"] --> Test["Simulate and challenge"]
    Test --> Review{"Human release decision"}
    Review -->|revise| Draft
    Review -->|publish execution plan| Project["Pinned project and subprojects"]
    Project --> Worker["Claim, attempt, review"]
    Pass["Reviewed Worker pass"] -. "one role, one occurrence" .-> Worker
    Worker --> Check{"Current connection and scope?"}
    Check -->|held| Journal
    Check -->|eligible| Begin["Begin authorized step"] --> Journal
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

## Select an operating rule inside a system

Open [two rotating instruments](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=choice&panel=sensors). A single decision covers both installations. Each instrument has a hidden spin rate and three settings are available to the pair. Four possible conditions give twelve trials. Each trial checks four limits.

```mermaid
flowchart LR
  Left{"Read left<br/>3 steps"} -->|slow| Both["Correct both"]
  Left -->|fast| Right{"Read right<br/>2 steps"}
  Right -->|slow| One["Correct right"]
  Right -->|fast| Keep["Keep the standard setting"]
  Both --> Review["Review proposed setting"]
  One --> Review
  Keep --> Review
  Review --> Draft["Apply controls to a draft"]
```

1. Check the [continuous model](continuous-limits.md) between readings. An unresolved interval can hide a crossing. Verify the time horizon and inspect a failing trial before treating any alternative as safe.
2. In [Policy](operating-policy.md), compare acting immediately and waiting for a reading. Regret is the additional cost over the cheapest safe choice in that condition, including fees and delay. Here the worst extra cost is 90 credits for the best fixed decision, 35 with three steps and 10 with five. Only the last meets a 12-credit limit. These numbers describe the example.
3. An [agent](../../src/skills/choose-an-operating-policy/SKILL.md) with `systems:read` calls `inspect_assembly` with `{"source":"drift","view":"structure","structure":{"choice":{"case":"sensors"}}}`. Keep the review identifier and request just the next permitted reading. A missing or late reading stops this decision. A hypothetical row in the audit cannot count as an observation.
4. Repeat with the [support team](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=choice&panel=service). A hidden shift affects the processing costs. The decision must work for both shifts without inspecting that value. Hide volume and compare how the guarantee changes.
5. Recompute a saved review against the matching version. Use the [MLflow importer](../../connectors/mlflow/README.md) for numerical comparisons. Use [Pro](operating-policy.md#verify-and-compare) for an independent check of a resolved grid. [Lean](../../kernels/adaptive/Choice.lean) checks properties of the discrete rule. Neither the calculation nor a recorded metric authenticates a measurement or approves an external action.

## Check a change across the entire installation

| Decision | What to compare | Reason to keep the proposal open |
| --- | --- | --- |
| Couple two subsystems | [Clocks and units](system-clocks.md) convert a rack controller to the scheduler clock. Test each link individually, then both directions. | The finer time step or the feedback path changes throughput. |
| Change a setting | [Sensitivity](sensitivity.md) locates an influential setting. Replay the full response at two step sizes. | A lower armature current can mask a newly missed tracking limit. |
| Tune several settings together | [Tuning](design-tuning.md) challenges a controller on another load. [Stress grids](stress-grid.md) pair disturbances and test long-term decay. | An untouched load fails, a growing mode remains or the replay budget is insufficient. |
| Replace one shared definition | [Replacement limits](replacement-limits.md) price one occurrence and a common replacement across all copies. [Capacity proofs](capacity-proof.md) locate a smallest overrun when missing amounts are assigned. | The missing quantities are hypothetical. A local change can exceed a parent's limit. |
| Act on a late report | [Reporting delay](reporting-delay.md) compares dispatch policies that must act before the next observation arrives. | Two orders with identical visible history need different decisions. |
| Deploy several agents | [Installation coverage](installation-coverage.md) compares tool definitions and scopes with the required roles. [Usage](usage.md) tracks admitted work and quotas. | A published tool name cannot grant access. Reconcile the installation, operator and workspace before scaling. |

## Follow one shortage through a nested system

Open [the regional power system](https://docs.admetos.si/pipes/lab#/studio?example=region&view=scale&panel=diagnosis). The region contains four districts. Each district has three sites and each site contains two cooling yards. Every yard shares a definition and has its own installation path. One shared reserve covers the largest district demand. The grid supplies all districts together.

```mermaid
flowchart LR
  R["Region"] --> A["District 1"]
  R --> B["Districts 2 to 4"]
  A --> S["Site 1"]
  A --> T["Sites 2 and 3"]
  S --> U["Yard A"]
  S --> V["Yard B"]
  L["One reusable definition"] -.-> U
  L -.-> V
  C["Common shift"] -.-> A
  C -.-> B
  A --> G["Grid total"]
  B --> G
  A --> P["Largest district demand"]
  B --> P
```

1. In [Wiring](wiring.md), compare layouts and inspect a failed connection. A legal layout can still fail a load test. The [startup plan](startup.md) chooses before the run. [Installed modes](installed-modes.md) checks interactions after the system is assembled.
2. Open [Joint capacity](joint-capacity.md). Six choices in each of 24 yards give 4,738,381,338,321,616,896 possible starts. The regional model needs 36 local simulations. The composition step retains the constraints of each enclosing site.
3. Choose **Trace regional shortage**. The common shift and four [district conditions](shared-conditions.md) leave 268,435,472 compatible starts. Of the 17,850,626 that pass locally, exactly one exceeds the grid limit. Replay it to see 1,512 kW against 1,488 kW. These counts describe the declared cases. They say nothing about event frequency.
4. In [Sensor placement](measurement-trace.md), try an error limit of ±2.5 kW. Readings of 9 and 14 kW can both appear as 11.5. Even with all candidate probes, 15 passing starts remain compatible with the target. At ±2 kW one trial probe per district distinguishes the target from every pass. The minimum price is 12 in the supplied cost model.
5. Select **Replay without** on a proposed measurement. The full model shows a passing start that the remaining measurements cannot distinguish. Save the study and proof. Reproduce the numerical inputs before checking the Lean claim or [auditing cost and residual counts in MLflow](../../connectors/mlflow/README.md). A trial probe never changes field equipment.

A [read-only role](../../src/skills/select-measurements/SKILL.md) can request the diagnosis, selected installation, minimum panel and proof summary in one call to `inspect_assembly`. Request the ledger and full-model replay separately with the study identity. Changing a tolerance changes that identity. Recheck the assignment whenever the workspace or grant changes.

## Challenge a proposed change

| Review question | Evidence to inspect | Reason to stop |
| --- | --- | --- |
| Can two teams safely combine revisions? | [Version review](version-review.md) compares both drafts and the ancestor. [Compatible changes](alternatives.md) locates interacting edits. | The combined model fails a check or a relevant choice is unresolved. |
| Does an interface still work inside another system? | [Port contracts](port-contracts.md) test the declared domain. [Port checks](port-context.md) follow the enclosing signal paths. | A relation is missing, a port changed or an installed copy has no evidence. |
| Would an experiment tell two candidates apart? | [Experiment design](experiment-design.md) prices informative tests. [Response comparison](response-match.md) traces an input that separates the designs. | A station can be missing or wrong under the allowed fault model and the readings overlap. |
| Can the installed design withstand a varying load? | [Load histories](load-history.md) bound a finite run. [Feedback propagation](propagation.md) examines persistent changes. | The required time range exceeds the evidence or an assumed gain or delay changed. |
| Is a higher score independent evidence? | [Dependency traces](work-trace.md) follow authorized sources. [Case families](review-agreement.md) compare results with and without repeated cases. | A critical group regressed, a result was reused as independent evidence or the reference set changed. |

## Follow a design through several levels

1. In [Regional service](https://docs.admetos.si/pipes/lab#/studio?example=regions&view=sizing), expand the service, East and one processor. There are four choices at each of 32 labelled positions. Each region sums its local processors and returns the surplus above its own minimum. The network takes the smallest surplus and checks the shared supply.
2. Compare the [sampled proposal](distributed-search.md) with the [exact allocation](system-sizing.md). The earlier choice used 42,350 W and satisfied the shared ceiling but missed the new rate requirements at three sites. The cheapest feasible allocation costs 52 and uses 41,900 W. At 41,000 W the exact count is zero. Moving the supply above 41,900 W does not by itself increase the minimum local reserve.
3. Pin the release, policy and selected rank. Reconstruct each installed unit and compare the baseline and candidate on four design loads and two separate reserved loads. The candidate passed its twelve runs. A different queue discipline, demand model or deadline requires a new check.
4. For coupled behavior, [replace crane parts and tune the controller together](joint-design.md). Revert changes one by one and jointly. For larger studies, [split the search](distributed-search.md) across scoped workers. Check the committed group receipts, freeze the decision and recheck the selected cases before using a result.

## Decide what to protect

1. Open [two copies of a drive](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&shape=coverage). Trace the path from Primary to Combined winding loss. [Separate wires](separation.md) trace two paths. A [shared definition](causes.md) can break both. Switch between [rings and layers](structure.md) to locate each installed loss.
2. Add [three simultaneous obligations](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=structure&from=primary&to=loss&cause=custom&protection=cooling). Meeting all three costs 7. Excluding the independent cooling readout raises the minimum to 9. An available route alone guarantees neither a usable flow nor a safe temperature. Record the [assumed events and prices](protection.md).
3. Schedule the [repair crew](repairs.md). Separate waiting from work. In the [fitting exercise](repair-rates.md) the new rates score better on a later period. Change just that period and the original rates win. Compare the [downtime allowance](outage-risk.md) separately. [Review the evidence in MLflow](repair-tracking.md) with only the approved numeric measures.
4. Check [who received service](https://docs.admetos.si/pipes/lab#/evaluations?view=mix). In Reversal, overall delivery rose by six percentage points. Simple and complex work both got worse. Ask the [same question at the same shares](work-mix.md) before allocating the next team.

## Delegate a change across teams

1. [Schedule a transition](transitions.md). Inspect every intermediate installation that a partial batch can expose. Use [dispatch windows](dispatch-windows.md) to decide which actions can start with the information available then.
2. Prepare a [handoff project](handoff-projects.md). Pin duties at each installed copy. Compare [candidate roles](fleet-access.md) with the [installed tools](installation-coverage.md). Keep observation and approval separate. Neither a plan nor a matching list authorizes a Worker.
3. Lose one [observer response](handoff-observers.md). Read the receipt in the pinned project before issuing another order. Withhold downstream work while the effect remains uncertain. Inspect [storage timeouts](storage-recovery.md) separately from the outcome of the task.

## Test the whole machine

1. Mount two copies of a rack on a [shared return](https://docs.admetos.si/pipes/lab#/studio?example=thermal&view=invariance). A nominal trace looks good. Checking all 18 limits exposes a 9 kW deficit at 48 kWh. Trace its source and replay the boundary. The common pump interval is 9/8 to 4/3. Setting it to 1.2 leaves 7.2 kW of inward margin there. Read the [assumptions](operating-limits.md) before changing that model.
2. Vary the transfer efficiency. In [Adaptive control](https://docs.admetos.si/pipes/lab#/studio?example=adaptive&view=adaptive), enter 0.91 for east and 0.9 for west. With the east reading already 0.125 hour old and the west reading fresh, 0.125 hour remains. Ask for 0.126 hour. The [policy](measurement-policies.md) must withhold a result it cannot support for that long.
3. Move to [Regional service](https://docs.admetos.si/pipes/lab#/studio?example=regional&view=joint). Pin remote reserve at 14. Its upper command is 13.8 because the actual response can exceed the command by 0.2. Check the conflict and the [joint allocation](joint-controls.md). Projection onto two axes leaves the other commands free unless you pin them too.
4. Compare [fixed dynamics](stability.md) and [regime changes](https://docs.admetos.si/pipes/lab#/studio?example=handoff&view=stability&panel=switching). Every fixed setting in the handoff example decays. At short holds the repeated exchange amplifies a difference in the east desk. Isolate the two desks, restore the full model and compare 42 ticks with 43. At three minutes per tick the first verified minimum is 2.15 hours. The [proof](switching.md) assumes the given clock, transitions, equations and no resets.

## Decide what each agent can know and do

1. Open [Shifting demand](https://docs.admetos.si/pipes/lab#/studio?example=shifting&view=signals). Compare buying neither signal, one signal or both. Inspect **Who sees what**. The desks can react to four report pairs. The reserve decisions must stay fixed. The [planner](signal-planning.md) prices a shared subscription once and enforces equal decisions for identical local information.
2. Launch a [sample round](https://docs.admetos.si/pipes/lab#/studio?example=shifting&view=signals&panel=round) with shift 1 and priority 0. Two reports support four confirmations. The observed allocation costs 22549/280 in the model. The worst case costs 11607/140. Keep those values separate from Worker charges, quoted in millionths of a US dollar. An independent reviewer checks the original evidence and deadline before releasing a result to the parent. See [round protocol](signal-rounds.md).
3. Select one occurrence and one role. Rehearse a lost reply and an expired lease. An unresolved attempt can still consume budget. Recover the original journal entry. A [pass](signal-passes.md) pins work and exposure. A separate [assignment](https://docs.admetos.si/pipes/lab#/settings?view=assignment) compares the procedure with the allowed tools. For the signal Worker this is only `work_project` with `runs:write`. Neither file grants authority.
4. Compare [required connections](https://docs.admetos.si/pipes/lab#/systems?network=delivery&view=connections) on the delivery system. Losing Drive holds one direct step and makes six wait. Withdraw a connection after reservation and check again before beginning work. Trace a missing grant and any ambiguous earlier action independently. The [launch guide](workspace-connections.md) covers retesting the installation and limits of the example.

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

## Know what each integration does

| Component | Evidence you can check | Boundary |
| --- | --- | --- |
| [Admetos Accounts and MCP](cutover.md) | The signed local build exercises organization selection, a scoped exchange, role checks, revocation and audit. The [installation guide](installation-coverage.md) compares the declared tool surface. | The published service has a different contract. The public lab cannot perform an organization sign-in or issue a grant. |
| [Cloudflare Workers](https://docs.admetos.si/pipes/cloudflare) | Local tests cover scoped queue work, retries, duplicate messages and lost replies. | Production bindings, credentials, delivery checks and deployment evidence are separate. A local pass cannot activate a Worker. |
| [Pion](../../kernels/resource/README.md) and [Lean 4](../../kernels/adaptive/Choice.lean) | Pion evaluates the pinned integer reservation rule. Lean checks that rule and selected mathematical properties of policies. | The assumptions must match the model and units. The proofs do not establish sensor accuracy or field safety. |
| [MLflow](../../connectors/mlflow/README.md) | Local imports preserve repeatable comparisons and check selected metrics and receipts. | Keep study files inside the approved environment. Recompute in Fabric1 to check the model itself. |
| [Graph of work](https://docs.admetos.si/pipes/graph) | The workspace owns the authoritative event and result history. A bounded Neo4j projection has its own configuration and isolation checks. | The projection must be authorized for the workspace. It never grants permission, and its absence does not erase execution receipts. |
| [pstack research](studio.md) | Distinct design and confirmation cases, change impact and explicit limits on what a result proves inform the studio. | These techniques run in Fabric1. The examples have no dependency on a hosted pstack service. |

## Find evidence

| Question | Record | How to read it |
| --- | --- | --- |
| Which screen, skill or API supports the job? | [current.json](current.json) | 123 areas, 73 tool names, 110 skills. Filter `catalog` by ID, route, tool or skill. An area without `sample` has no direct example URL. |
| Who makes the decision? | [Journeys](journeys.md) and [blueprint](blueprint.json) | 170 components along 62 paths. Read both branches, transfers and how to resume. |
| What supports that statement? | [Inventory](inventory.json) and [product record](product.json) | 294 facts and 144 support operations. Source, tests and owner decisions are distinct. |
| Which changes need review? | [Change scope](review/change-scope.json) | 767 paths from revision 19, including 160 with direct citations. The other 607 have supplemental regression assignments. A filename match supplies no test evidence. |
| Which checks actually ran? | [Verification](review/verification.json) and [challenge record](blueprint-audit.json) | 2,158 checks across 294 files with a disposable local provider. 3 cases failed on the first run. All 21 cases in those files passed on an isolated repeat. The session harness counts once for 11 signed and 2 operator browser cases. A separate development workspace passed 11 additional browser cases. The merge test also passed there and counts only in the signed suite. The same 456 browser cases passed on the local build, staged sample and public lab. The staging total includes four regional cases repeated after a host policy correction. Product Pro detected 509 deliberate map defects. Shared suites count once in the total. |
| Is the organization ready? | [Release manifest](review/2027-01-01-systems/release.json) and [cutover](cutover.md) | Compare this record with current public contracts. The map carries no authority to activate a service. |

## What remains before organization traffic

- Accounts discovery and product identity matched. The public registration lacked `connections:read`. Sign-in mode, object declarations and declared events differed. The public MCP inventory listed 41 tool names against 73 in the candidate. Check missing and changed definitions on the installation before delegating work. Recheck public declarations with `npm run -s check:deployment -- --public`.
- Prepare the production identity, session, storage, lifecycle and delivery configuration. Verify membership removal, a second tenant, grant withdrawal, backup restoration, a scoped tool read and an acknowledged event in an isolated canary.
- Activate workers and projections separately. Check retention, admission limits, costs, revocation and alert routing before raising concurrency. Give operators a way to pause new work without deleting unresolved receipts.
- The application owner records the rollout decision. Repeat checks after a revision, deployment or grant change. These engineering results do not establish service availability or an independent compliance opinion.

## Reproduce the review

Use a full Git clone, Node 24, Python 3.11+ and [Product Pro](https://github.com/mosnin/product-pro/tree/9beff61f02ac5cdc69c861e2dfb7bf17f6490e05) at the pinned revision. Run from the repository root.

```sh
PRODUCT_PRO=/path/to/product-pro python3 -B scripts/record-product.py
FABRIC1_RELEASE_CANDIDATE=1 npx vitest run tests/unit/product-map.test.ts tests/unit/release-map.test.ts
```

The first command rebuilds the review in memory and compares every generated file. The second verifies release digests and compares the checked-in catalog to the working application. Ordinary tests check snapshot consistency between releases. The [decision record](review/2027-01-01-systems/decisions.md) explains how to capture a new review.
