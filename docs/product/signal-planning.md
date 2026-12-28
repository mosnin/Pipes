# Signal planning across nested systems

[Open Shifting demand](https://docs.admetos.si/pipes/lab#/studio?example=shifting&view=signals) · [Joint controls](joint-controls.md) · [Adaptive control](measurement-policies.md) · [Agent instructions](../../src/skills/share-signals/SKILL.md)

Two offices use the same service model. Sixteen cases arrive each hour. A time-zone shift and a priority shift move work between them without changing total demand. Local desks can adapt their capacity after a report. Remote and mobile reserve have to be chosen before either report arrives.

**Signals** compares the cost of the available information with the cost of committing early. A decision can depend only on its own subscribed categories. The same signal is purchased once per allocation. All its subscribers receive the same category, even when they use different rules.

## Try it

1. In System studio choose **Checks**, then **Signals**. **All evaluation tools** also lists Signals under System design. The initial comparison checks every affordable subset and selects the smallest total. **Fractions** shows exact prices.
2. In **Compare**, inspect each signal set. **Who sees what** lists the reports each controller may use. The four possible combinations of two reports produce ten command variables. Each local desk needs four commands. Each reserve uses one fixed command.
3. In **Readings**, select a report or enter readings, ages and a hold duration. A reading equal to a cut belongs to the lower interval. At age 0.25 and hold 0.25 hour the example remains valid. A hold of 0.26 requires a refresh. The possible true inputs include the drift and error allowances.
4. In **Proof**, inspect the weighted constraints supporting minimum worst cost or proving a conflict. Where feasible use **Show tie break** for the secondary objective. Export a separate certificate for each.
5. In **Plan**, change the fee budget to 0.4 and check the plan. The affordable choices are the fixed policy and the time-zone signal. Change who receives a signal or enter a maximum change between commands. Zero makes a control fixed. Leave a span blank for the full installed range.
6. **Keep plan** records the search assumptions in the current draft. It does not write measurements, change constants, choose an irrevocable subscription, grant workspace rights or send commands. Save a new version after review. To recover a specific comparison, export a replay and keep its original source version.

## Reproduce the result

Let the signal values be *s* and *p*, independently in [−2, 2] cases per hour. The two demands are 8 + *s* + *p* and 8 − *s* − *p*. Each desk has availability in [0.8, 1]. For a backlog of 100 the outflow equals availability times installed capacity. The [regional service](joint-controls.md) defines the installed bounds, nonzero execution errors, ceiling for shared reserve, split between desks and prices. The equations retain the common disturbances and opposite signs. Each repeated desk still has its own operating requirements.

| Signals | Worst cost before fees | Fees | Total |
| --- | ---: | ---: | ---: |
| Neither | 97.04 | 0 | 97.04 |
| Time zone | 87.54 | 0.4 | 87.94 |
| Priority | 87.54 | 0.65 | 88.19 |
| Both | 573/7 | 1.05 | 11607/140 |

Buying both saves 9893/700 per modeled decision. Removing the time-zone signal while retaining access to priority costs an extra 1849/350. Removing priority costs an extra 3523/700. Those two amounts compare separate alternatives. They do not add to the savings.

| Report | East local | West local | Remote | Mobile |
| --- | ---: | ---: | ---: | ---: |
| Both at or below zero | 31/10 | 157/20 | 1763/140 | 114/35 |
| One above zero | 181/40 | 219/40 | 1763/140 | 114/35 |
| Both above zero | 69/10 | 31/10 | 1763/140 | 114/35 |

The two middle reports happen to give the same optimal values. Local commands can differ. Reserve is fixed across all four reports. Lower the total capacity ceiling under Joint controls to 28 and keep the design. Only the two-signal set is feasible. At 27 it has an exact solution, but the tested rounded versions do not pass. At 26 no signal set is feasible. These capacities are continuous rates in a synthetic service model. Staffing in whole people would require a separate integer model.

## Declare information

Store the plan at root `recourse` on a system with joint controls. Paths identify occurrences, including repeated instances. When a subsystem is extracted it retains its own operating requirements and controls. It does not silently take the previous parent's global subscriptions with it.

```json
{
  "horizon": 0.5,
  "signals": [
    {"path":"shift","cuts":[0],"error":0.05,"drift":0.1,"fee":0.4,
      "seenBy":["east.queue.local","west.queue.local"]},
    {"path":"priority","cuts":[0],"error":0.05,"drift":0.1,"fee":0.65,
      "seenBy":["east.queue.local","west.queue.local"]}
  ],
  "spans": {}
}
```

Only independent declared disturbances may be measured. A driven port is an obligation on its upstream expression. Conditioning that port as a free disturbance would discard a requirement. The compiler retains the upstream expression and every mounted limit. Choose one to four strictly increasing interior cuts for each purchased channel. Set a nonnegative reading error in input units and nonnegative drift per model time unit. The optional budget limits the sum of signal fees. Prices, fees and operating constraints need compatible units.

For a reading in a category bounded by *l* and *u*, expand both edges by error + drift × horizon. Intersect with the original input range. In this example the margin is 0.1, so a low report represents [−2, 0.1] and a high report represents [−0.1, 2]. Closed boxes include limiting values on open bin edges. This gives the same non-strict inequalities for continuous expressions. The input must remain within its declared domain throughout. The reporting error applies at measurement time. Drift bounds movement of the true value after measurement. A decision with age plus hold greater than the horizon is refused. The two limits are separate.

## Partial information and optimality

For one chosen set, enumerate the report categories and compile the complete joint constraints inside each corresponding uncertainty box. Each control gets one variable for each *visible* category combination. Two full reports whose projections agree use the same column. This enforces nonanticipativity without exposing the missing measurements to the local rule. A span bounds the absolute difference of any pair of requested centres for that control. It does not bound a physical slew rate.

Add a common ceiling greater than or equal to the command cost in each report. Minimize the ceiling. With the optimum fixed, minimize the equally weighted mean across categories to avoid excess spending in cheaper cases. Category counts carry no probability model. The primary and secondary certificates verify separately. A checked decimal version must satisfy the complete policy at once, including the command spans. A fractional answer can exist when the decimal search fails.

For each affordable subset add its one-time fees to the optimum. Choose the lowest total, then fewer signals, lower fees, lower secondary cost and a stable key. A budget exclusion gives no statement about feasibility. Without a feasible fixed policy the comparison does not report an invented savings figure. For each used signal the fee boundary is its current fee plus the smaller of remaining budget and the extra cost of the best feasible replacement without it. An unavailable bound contributes no ceiling. Ties can switch the selected set at equality.

## Verify independently

```sh
python3 scripts/verify-joint.py < cost.json
python3 scripts/verify-joint.py < mean.json
lean -DwarningAsError=true kernels/signals/Local.lean
node scripts/sample-signals.mjs | python3 scripts/verify-signals.py
```

The first two commands use standard-library fractions to check the exported matrices. Replay the original plan against the saved system to regenerate the rows and compare every candidate. The content ID binds the result to the source, plan and inspected set. Authenticate the source separately.

The [Lean 4 kernel](../../kernels/signals/Local.lean) proves agreement of commands for indistinguishable reports, consistency of local execution under one broadcast, inclusion of the true input under the error and drift assumptions, and a conditional lower bound for the selected total. It assumes separate validity of each conditioned problem. It makes no claim about the parser, physical equipment, synchronous communications, policy enforcement or authentication.

The final command needs the project dependencies and Python with SciPy. It generates 320 deterministic variations of the desk system. The second implementation uses four independent variables per report and explicit agreement constraints. It derives capacity limits directly from the desk equations and checks the winning set, costs, tie break and conflicts using HiGHS. In the seeded comparison, 573 sets had a feasible solution, 556 conflicted and 151 exceeded the fee budget. Numerical agreement is a regression test. The exact certificate is the evidence for an individual allocation.

## Work through MCP

Begin with `systems:read` and `simulate_assembly`. The read-only descriptor measured 809 tokens with o200k_base, compared with 15,414 for all 72 tools in this revision. Use the [share-signals skill](../../src/skills/share-signals/SKILL.md) for the full protocol.

```json
{"source":"shifting","recourse":{}}
```

Use the same source and any supplied plan throughout. Copy `expected` from the current summary. Inspect a different set with a new summary, e.g. `{"inspect":"s10"}`. The positions follow the ordered plan signals. Omit the previous expected ID when changing assumptions. Page using top-level limit and offset. Use `show` within `recourse` to request sets, signals, value, rules, reports, proof, tie, decide or file. For a single control request only its rule table or one decision.

```json
{
  "source":"shifting",
  "recourse":{
    "show":"decide",
    "expected":"<copy from the reviewed summary>",
    "packet":{
      "control":"east.queue.local",
      "readings":{"shift":{"value":1,"age":0.1},"priority":{"value":0,"age":0.2}},
      "hold":0.25
    }
  }
}
```

Do not combine different rounds or supply extra private readings. A fixed control uses an empty readings object. The system reader who designs or reviews the entire plan can inspect all rules. Signal visibility constrains modeled decisions. It does not authorize access to input data. For an approved change to a saved source, use `systems:design` and `save_assembly` with a single `patch.recourse` containing the reviewed expected ID, inspect key and plan. Recheck the new source. Every result leaves external actions unauthorized.

## Run one allocation

Use [Signal rounds](signal-rounds.md) to turn a saved, feasible subset into a project. The assignment carries a ticket, its source policy reference and an exact local command or measurement request. Independent workers can run in parallel. A person reviews the shared decision within the allowed time. A standalone reading test in Studio never becomes project evidence.

## Scope

Up to five offered signals, 32 report combinations per affordable set, 192 combinations across sets, 47 distinct command columns plus the cost ceiling, 4,095 inequalities before the secondary cap and 32,768 inserted rows across the search. Arithmetic, expansion and pivot budgets also apply. A refusal provides no optimum. Keep existing controls, requirements and subscription assumptions explicit when splitting a study. These guarantees do not cover missed broadcasts, independent readings of a supposedly common signal, stale packets, unsynchronized actuation, correlated error distributions or arbitrary nonlinear dynamics.

For the theory of decision timing and secondary reoptimization see Gorissen, Yanıkoğlu and den Hertog, [A practical guide to robust optimization](https://arxiv.org/abs/1501.02634). For the broader robust and adjustable optimization framework see Bertsimas, Brown and Caramanis, [Theory and applications of robust optimization](https://arxiv.org/abs/1010.5445).
