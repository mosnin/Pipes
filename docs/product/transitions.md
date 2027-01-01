# Plan system changes in rounds

[Open Campus changeover](https://docs.admetos.si/pipes/lab#/studio?example=changeover&view=transition) · [Agent procedure](../../src/skills/rehearse-a-transition/SKILL.md) · [Compare contributions](contributions.md)

A plan can start and finish inside its limits and still break them when three crews finish early. Use **System studio → Behavior → Plan changes** to find a schedule that passes for every completion order within each round. Each round ends with a review. You can also open **Plan changes** from **Explain change** to carry over a specific proposal.

## Follow a missed limit

East, north and west each draw 8 kW and supply 8 kW. Each team wants to raise both settings to 12 kW. All three sites draw from one store. Each case runs for an hour, begins at 12 kWh and must stay between 4 and 20 kWh. The measurement is the smaller distance to either limit.

1. Choose **Show conflict**. The proposed group raises demand at all three sites and raises the supply at just one. The opening reserve is 8 kWh. When all four are done the reserve is zero, which meets the limit.
2. In **Trace this order**, follow cases 0 → 2 → 6 → 22 → 24. The three demand increases can finish together before the new supply. At case 22, a 12 kW imbalance for an hour leaves the store empty. The reserve is −4 kWh. The original and half steps agree. Check the opposite failure in case 43 with **All cases → Filter cases → Fail**.
3. Deselect **west.demand**. All eight partial completions now pass. Add **west.supply**. All sixteen pass. Adding a fifth change would exceed the four available agents.
4. Return to **Tradeoffs**. A plan counts once regardless of how many running orders it permits. Four agents allow 4,670 schedules. Of those, 4,008 pass. Exactly 36 of the 50 two-round plans pass. The best worst reading is 0 kWh. Three rounds allow 540 schedules. Of those, 420 pass and 36 preserve a full 4 kWh.
5. Select **Maximize margin**. The proposed schedule pairs the two changes at each site and uses three rounds. Requiring 4 kWh in **Rules** admits 1,206 schedules of any permitted length. Setting the same bound with a two-round deadline gives no plan.
6. Under **Settings**, choose **Keep systems together**. The same three installed copies are now separate blocks. Verify that the number of cases changes from 64 to 32. No interleaving across siblings is admissible once work in a block has begun.

Small diagrams show the complete graph of partial changes, with one setting per edge. Select a case to highlight one order through it. Beyond five changes a diagram shows all neighbors one step before and after the current case. The table still covers every case in the group.

## Use your own system

Choose an installed measurement and statistic. Add settings directly, load a compatible second system, or copy a candidate from an experiment. The baseline supplies every equation. Check the units and the scenario. A single setting cannot be both unchanged and a proposed job.

- Choose a floor or ceiling. Both integration steps must pass it. Existing limits, event delivery, nonnegative stocks and capacity constraints still apply. A command mismatch between steps, excessive drift or a calculation failure leaves the case unresolved.
- Set the number of available agents and a team size per change. Teams within one round must be disjoint. A reviewer is separate. A **before** rule requires a confirmed earlier round. A **separate** rule permits either order but forbids the same round.
- The first objective minimizes rounds before choosing the strongest weakest reading. The second maximizes margin before choosing fewer rounds. Late schedules remain visible for comparison. A **Test group** result checks one step from a reachable case. It does not certify that a complete schedule fits the deadline.
- **Best plan** means all candidate schedules inside the deadline have been decided. **Passing plan** means there is a checked schedule and some alternatives remain unresolved. **No plan** means every structurally eligible schedule fails, or none fit. **Unresolved** means no schedule is verified and unresolved cases could change the answer. An exceeded work limit is an error, never evidence that no solution exists.

**Export rules** saves the proposal and planning constraints. **Export plan** saves the report. **Check file** recomputes the report against the open source and current rules, then compares all fields. If they differ, the application displays its fresh computation. Keep both files with the source revision.

## Rehearse a handoff

Confirm the two settings in either order. Repeat the last receipt and check that it counts once. Enter a measurement below the floor. The journal stops at that review. Undo the simulated entry, supply the correct evidence and test the next round. **Save journal** before switching systems. The record is local and can be rechecked with the same source and proposal.

Real operators must reconcile uncertainty at the original system. The rehearsal cannot authenticate a reporter or sensor. A conflict, an uncertain result, a repeated actor in one round, a reused reviewer acting as an operator, an early review or an observed miss holds the handoff. Do not edit a production record to manufacture a pass.

## Check a plan with an agent

Give a read-only agent `systems:read` with just `check_transition` on the Studio profile. The one definition costs 800 bytes, 197 o200k_base tokens or 189 cl100k_base tokens on this branch. Arguments, envelopes and results are additional. Pin the returned reference on each subsequent query. A request for a quote does not run a simulation.

```json
{"source":"changeover","query":{"preset":"changeover","show":"summary"}}
```

Use a saved source and a spec in place of the preset when the installed model differs. The following query asks for a floor of 4 in three rounds and imposes an ordering constraint.

```json
{
  "source": "changeover",
  "query": {
    "show": "options",
    "spec": {
      "target": "margin", "reading": "minimum", "hierarchy": "flat",
      "changes": {
        "east.demand": 12, "east.supply": 12, "north.demand": 12,
        "north.supply": 12, "west.demand": 12, "west.supply": 12
      }
    },
    "rule": {
      "bound": 4, "agents": 4, "rounds": 3,
      "before": [["east.demand", "north.demand"]]
    }
  }
}
```

| Question | Use |
| --- | --- |
| Which paths can I set or measure? | `settings` or `targets` with only the source |
| Does this fit the work cap? | `quote`, first using `expected` with the source reference |
| Is there a plan? | `summary` with the request reference |
| What would a tighter deadline change? | `options` with the current result digest |
| Is a failure hidden between passing endpoints? | `hazard`, then `case` with `at` set to its witness |
| Could we do this other group now? | `test` with a reachable starting case in `at` and installed `paths` |
| Which settings are in the next round? | `round` with a one-based round number |
| Which reports remain? | `follow` with a `journal` containing `plan` and ordered `entries` |

Cases and job indices are zero-based. Case 0 is the baseline and case 1 is the proposal. The indices are local to the exact plan. Keep the returned digest, not just a case number. Use the next offset where supplied. Each request recomputes evidence. For repeated analysis, download the report once and work locally. The source, request and result references use the prefixes `fcs_`, `ftq_` and `ftr_`. They identify content. They do not grant authority.

## Why check full groups

[Blum and Furst](https://www.cs.cmu.edu/~avrim/Papers/graphplan.pdf) use mutual exclusion to prune parallel choices in a planning graph. [Foerster, Schmid and Vissicchio](https://arxiv.org/abs/1609.02305) discuss consistent updates when participants can finish in different orders. Fabric1 uses explicit pair constraints for known exclusions. A numeric resource can also fail at a three-way intersection even when all three pairs pass. Checking pairs would miss both failures in the campus model.

The planner represents each admissible set of completed jobs once. A group of k changes contributes a cube with 2ᵏ vertices and k·2ᵏ⁻¹ edges. A missing edge invalidates an order even if both endpoint cases exist. The planner checks the structure of every edge and the measured condition at every vertex. All completions of a round end at the same configuration. Dynamic programming retains the strongest weakest reading for each endpoint and round count. Exact counts run separately so weaker prefixes that tie later still count.

A call admits up to 64 installed changes, 11 siblings per group, 3,072 configurations, 210,000 distinct candidate rounds and 24 million structural checks. The simulation work budget can stop a request earlier. The maximum group size is 11. Read the quote before launching any large study.

**Scope of the result.** Every configuration starts from the source's initial conditions. Only the changed settings persist conceptually. There is no physical trajectory between those simulations. Continuous transients, the duration of individual operations, failed actuators and correlated delays require separate evidence. A proposed round does not create a project, write a setting, authorize an actor or certify a machine.

Use [dispatch windows](dispatch-windows.md) to keep the same state through an entire timed changeover.

## Reproduce the checks

```sh
node scripts/transition-cases.mjs | python3 -B scripts/challenge-transitions.py
node kernels/resource/artifact.mjs
lean -DwarningAsError=true kernels/transitions/Rounds.lean
npx vitest run tests/unit/studio-transitions.test.ts
```

- [Independent enumeration](../../scripts/challenge-transitions.py) covered 178 requests, 47,334 orders, 1,057,312 cuts, 63,375 schedules, 565,888 case checks and 284 witnesses. It found 46 optima, 19 feasible answers, 97 blocked requests and 16 unresolved requests.
- [Lean](../../kernels/transitions/Rounds.lean) checks completion subsets against order prefixes, pruning, a three-way counterexample, ordering of bottlenecks, tied prefixes and the bound over a suffix. These are mathematical lemmas about the discrete model. They do not verify the TypeScript implementation or the physical equations.
- Each selected round replays its staffing sum with the [bounded integer kernel](../../kernels/resource) and checks the result against the planner. Replaying 64 synthetic settings in a balanced hierarchy required 2,732 configurations. The topology test counted 3,979,330,554,973,200,442,195,968 schedules. It used fixed readings to isolate the scheduler. It is not a physical simulation benchmark.
- [Browser tests](../../tests/e2e/transitions.spec.ts) cover the route, the conflict, local replay, rule changes, independent review and the six-job view.
