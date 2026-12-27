# Coordinate decisions across nested systems

[Try a two-plant dispatch](https://docs.admetos.si/pipes/lab#/systems?network=plants&view=pool&policy=coordinated) · [Independent capacity](shared-pools.md) · [Turn projects](turn-projects.md) · [Agent procedure](../../src/skills/coordinate-turn-systems/SKILL.md)

At a limit of fourteen units per slot, North plant / Press 2 can use the high stream for some South requests. What it may do depends on **when the requests are visible**. A rule may satisfy the limit for every finished shift in a dataset and still be impossible to use as the shift unfolds.

## A one-minute decision

1. Select **Both A** and **Current requests**. The two South presses have asked for A. With the first North response, twelve units are already assigned. The next A adds four. B adds two and fits.
2. Select **Prior requests**. Only four units are assigned so far. A would fit right now. Open **Why A is held**. Each South press can still ask for four, taking the total to sixteen. Compare the explanation with the earlier immediate overload.
3. Return to **Current requests** and select **A and B**. Ten units are assigned. Either response is safe. Select individual cells to rehearse other streams. Editing preserves outside requests and recalculates subsequent responses. **Export trace** records one history.
4. Choose **Draft coordinated system**. It retains all admissible responses at reachable histories. Run evaluation, publish the example and start a project. **Simulate team** records sixteen turns, with slot loads of 8, 8, 12, 10 and 6. Review each occurrence separately, then inspect the shift lead’s four approved orders. The sample stays in this tab.

## Counts and coverage

Four presses start in two staggered pairs. A consumes four units and B consumes two. Each press has six admissible orders after the local policy has accounted for future requests. There are 1,296 possible tuples before the capacity check. The four presses together face 256 outside request patterns. Every retained policy must cover all 256.

| Limit | Fit in hindsight | Decide before this slot’s intake | Decide after this slot’s intake |
| ---: | ---: | ---: | ---: |
| 10 | 480 | 0 | 0 |
| 12 | 1,152 | 576 | 1,152 |
| 14 | 1,280 | 1,152 | 1,280 |
| 16 | 1,296 | 1,296 | 1,296 |

The [independent plan](shared-pools.md) retains 864 combinations at fourteen with the same starts, or all 1,296 with one later start. A coordinated group can retain choices by receiving information earlier. The tradeoff is reduced execution concurrency and a need for timely, trustworthy reporting. Counts describe distinct complete orders. They give neither probabilities nor a ranking of outcomes. Each recorded history uses one order.

## What gets approved

- The study starts with every turn sequence of a single version. Assign integer amounts in stream order, fixed starts in 1 through 25, and Keep 1. Each turn occupies one abstract slot. All amounts have one unit and one shared limit. Pick the timing that matches the team's real observation rights. Both modes can use preceding slots and earlier dispatch choices. Fixed inputs are already known.
- Each slot consists of an intake wave and one wave for each controlled turn in stable occurrence order. The selected timing determines which side goes first. Requests within a wave can be reported in either order. Wait dependencies transmit readiness only. Cycles or violations of plan limits block a draft even if a mathematical strategy fits.
- The proposal binds the source version, normalized inputs, timing, summary and resulting plan. The server regenerates them before saving. Drafting grants no new principal or publication right. Save the group, evaluation and review records. Starting the original version executes its original plan.
- Reusing the version in a parent gives each mounted group separate identities, barriers and accounting. Separate groups have separate limits. To share one physical limit across copies, compose the original uncoordinated policies first and study them together. A policy cannot silently acquire another agreement.
- Intake and dispatch duties stay separate throughout a group. A dispatcher receives its own admitted choices and local order counts. It does not receive project input or other jobs’ receipts in its lease. The offered options can reveal aggregate constraints. Use trusted identities and account for this inference when assigning roles. Cross-team review requires separate authorization.
- **Export agreement** identifies every member and wave. **Export reports** includes accepted lanes and the record revision. The view computes the greatest demand still possible per slot from the constrained language. Peaks for different slots may belong to different histories. A missing report leaves choices open. Zero is a legitimate amount. The local turn ledger explains choice eligibility at the moment of a decision.
- All reports must be in before human review. Anyone who worked a turn in the group is excluded from approving its orders. Each transcript stays closed until approved. Model time, worker leases and planning slots use different clocks. This feature cannot measure equipment demand, reserve a machine, authorize an action or guarantee arrival by a deadline.

## Agent protocol

Discover `coordinate-turn-systems` on the guide profile and use the feedback profile for planning. On Admetos use `admetos_search` and `admetos_call` with the tools it advertises. Check the deployed catalog before starting. The public lab has no MCP endpoint.

1. With `systems:read`, call `get_system` with `{version,pool:{}}`. Read pages using next as offset. Assign one common limit, unit and cells using exact entry IDs. Submit `pool:{show:"compare",input}` on the same version. Inspect status, exact counts and slot totals for both modes.
2. Use `pool:{show:"trace",input,timing,prefix}` with prior or current timing. The optional prefix is an array of zero-based lanes in move order. Remaining moves select a continuation with the greatest retained count, taking the first equal choice. The interactive table instead starts at the first admissible choice. Either is an illustration.
3. For a short result use `show:"obstruction"`. To explain a specific future overload use the prefix through the excluded response. For immediate overload compare the choice total to capacity. In the obstruction follow parent indices starting at -1. Every dispatcher choice is covered and a single losing outside request suffices. Follow next as offset on the outer call. At 512 rows a larger explanation has complete false.
4. When an authorized designer wants a draft, request `pool:{show:"coordinate",input,timing}`. Pass proposal unchanged as the full `draft_system` arguments. Check the pinned result with `pool:{show:"groups"}` and `pool:{show:"waves",anchor}` on `get_system`. Evaluate and wait for human publication before an authorized launch.
5. Use the worker profile and the [turn procedure](../../src/skills/record-policy-turn/SKILL.md) for assigned work. Use `get_project` with `{project,pool:"waves",scope:anchor}` for slot progress. This view requires both systems and runs read access. Compare pages at the same revision. Record the project, group, revision, reported and possible demand, open turns and remaining approvals.

## How the calculation works

The local game has already removed orders for which a later outside choice lacks a passing continuation. Encode each surviving suffix as the integer obtained by dropping observed free digits, beginning with the least significant. Merge equal remaining languages at equal local depths. At a joint position track the next move, amount used in its slot and the vector of local states. Equivalent occurrences with identical starts, local languages, demand and control can exchange places for counting. Each transition preserves the token for the actual occurrence. No job or evidence ID is exchanged.

At a passing terminal the continuation count is one. An over-limit move has count zero. Dispatcher counts add over surviving actions. At an outside turn a single uncovered action makes the whole position lose. Otherwise its counts add as well. For screening, add all passing leaves without the universal test. Counts use exact integers. Compute a separate attainable maximum per slot over winning continuations. Stop after 8,192 positions or 49,152 transitions per mode. An incomplete search gives no policy. Use a smaller group only when the resource limit genuinely separates.

This builds on the treatment of winning positions in [Games on Graphs, chapter 1](https://arxiv.org/abs/2305.10546v2) and language equivalence in [Daciuk et al., Incremental Construction of Minimal Acyclic Finite-State Automata](https://aclanthology.org/J00-1002/). The implementation constructs bounded suffix tables directly. [Lean 4](../../kernels/progress/Coordination.lean) checks the obstruction duality, screening implication, observation timing, interchangeable request order and a strict gain example for a decision-tree model. It does not certify the implementation or plant data.

## Reproduce the checks

From the repository root with Node 22+ and dependencies installed, run the following commands. Use Lean 4.37.1 for the model.

```sh
node scripts/verify-coordination.mjs > /tmp/fabric1-coordination.json
cmp /tmp/fabric1-coordination.json docs/product/review/coordination.json
lean kernels/progress/Coordination.lean
npx vitest run tests/unit/coordination.test.ts tests/unit/cloud-convex.test.ts tests/unit/cloud-mcp.test.ts
```

[Deterministic results](review/coordination.json) cover 2,508 studies and 272,682 joint orders. The independent enumerator retained 98,120 histories against 122,576 screened in hindsight. It compared 23,682 prefixes including 7,100 partial intake waves. A separate replay checked 7,094 rows for 1,444 losing studies and 228 choices with later overload, reconstructing legal moves from the original local orders. The tests also compare compressed with unreduced state counts, continuations and peaks.

The larger synthetic case contains twenty presses, ten per start, with limit seventy. Current timing keeps 3,656,066,751,528,960 complete histories using 4,275 positions and 9,656 transitions. Prior timing keeps 3,376,230,036,406,272 with 1,433 positions. The unreduced searches hit the position limit. This is a solver exercise. It does not represent a production throughput or safety measurement.
