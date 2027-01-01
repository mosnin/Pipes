# Choose a layout before startup

A plant can be built several ways. Its operating load may be known only when it starts. A useful decision has to fit the installed choices, the available information and a limit on what it costs to gather that information.

Open [Rotating loads](https://docs.admetos.si/pipes/lab#/studio?example=yard&view=wiring&panel=fallbacks). The same interaction works on an assembly with different constants, ports and requirements. In **Structure → Wiring**, configure the alternatives, target inputs and load changes. Select **Fallbacks**. The lab computes this study in a local worker. A signed-in agent can request it through `inspect_assembly` with read permission.

## Reproduce the six cases

Three controllers and three racks have 36 legal wirings. A fixed layout fails if any case exceeds the 10 K rise limit. Select **Rotate loads** if starting from the original yard. Testing the starting layout and all 36 alternatives at two time steps for six cases takes 444 simulations.

With exact readings and cost one per signal, the smallest feasible plan uses four layouts and costs two. Several pairs of readings are possible. The default responds to east and north power in kW. The model treats cooling as an ideal reservoir.

| Case | North | East | West | Layouts passing both grids | Chosen | Worst rise, K |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| Nominal | 35 | 14 | 9 | 14, 22 | 14 | 9.2296 |
| Load 1 | 35 | 24 | 9 | 22 | 22 | 9.5947 |
| Load 2 | 35 | 14 | 24 | 14 | 14 | 9.5947 |
| Load 3 | 14 | 35 | 9 | 0, 35 | 35 | 7.7778 |
| Load 4 | 9 | 14 | 35 | 7, 27 | 27 | 9.2296 |
| Load 5 | 19 | 9 | 35 | 27 | 27 | 7.7778 |

Loads 1, 2 and 5 each force a different layout. Neither choice for Load 3 can replace those three. Changing the sensor budget cannot make three layouts sufficient.

1. Set the reading budget to one. Inspect the cost by layout limit. Use the proposed change to restore a feasible plan.
2. Set all three errors to 5. The east and west readings now suffice. Enter 19 and 9. Nominal and Load 1 both match on the boundary and agree on #22. Set west to 17. The observation is outside every tested box. No layout is returned.
3. Set all errors to 12. Loads 1 and 2 overlap on every signal and require different layouts. A startup operator cannot distinguish these cases with those instruments.
4. Export the plan. Open the file in **Wiring** to recompute the entire study and decision table. Review the preview before replacing a local model. A read-only session can inspect the preview. Treat the JSON as sensitive because it includes the assembly, test conditions and outcomes.

## Assumptions

A plan chooses one existing layout for an entire run. Reconfiguration cost, work to connect it and mid-run behavior are outside this study. A noisy observation broadens the readings associated with a fixed simulated case. It does not establish performance for all physical loads inside the error interval. Unmeasured variables can disguise a new condition. Confirm the case family independently before using a decision for further simulation.

Each chosen signal is read once at startup. Only settings changed by the request can be signals. Remove any that cannot be observed at that time. Costs are nonnegative integers in a common unit chosen by the modeler. Check the minimum cost at each layout limit and distinguish an unavailable plan from one over budget.

The `fewest` priority minimizes the number of distinct layouts, then reading cost, then the number of readings, then worst loss. The `performance` priority moves worst loss to the front. For a goal to maximize, the worst result is the smaller value across both grids and all cases. Without a goal all feasible losses are equal. Invalid simulations, missing checks and warnings cannot supply a passing response. A partial or invalid study cannot exclude an unexamined layout.

For changing inputs during a run, see [load histories](load-history.md). For stability across sequences, see [regime changes](switching.md). For a single general-purpose wiring with a draft review, use [Wiring](wiring.md).

## Agent calls

Use the [plan-startup skill](../../src/skills/plan-startup/SKILL.md). A single `systems:read` grant for `inspect_assembly` is sufficient in this candidate. Discover the installation first. A deployed manifest may offer fewer tools. Keep the source, scope and exact study intact across calls.

```json
{"source":"yard","view":"structure","structure":{"wiring":{"example":"rotation"}}}
```

For another assembly, replace `example` with the [wiring request](wiring.md) including the loads. Add the following fields inside `wiring` and use the returned evidence ID. The example below allows east and west readings at a tolerance of five each.

```json
{
  "show": "fallback",
  "expected": "<fw_ from the summary>",
  "settings": {
    "layouts": 4,
    "budget": 2,
    "priority": "fewest",
    "signals": [
      {"path":"east.load","cost":1,"tolerance":5},
      {"path":"west.load","cost":1,"tolerance":5}
    ]
  }
}
```

A ready result supplies `policy`, `required`, `use` and one `rank` per case in `ranks`. Change `show` to `route`, retain settings and expected, add `policy` and send exactly `observed: {"east.load":19,"west.load":9}`. A match identifies all possible cases and a common response. Outside observations abstain. Changed identities, missing or extra readings and blocked plans fail closed. Request links or test details for the rank only as needed. A read does not authorize saving, wiring a machine, launching an agent or executing a tool on another service.

On a failed plan, `witness` identifies a case with no evidenced response or a smallest set of cases within one connected ambiguity group with no common response. `confusable` records the direct overlap pairs. A witness can involve cases that are tied through other cases. `least` ignores the budget. `withinBudget` gives the fewest layouts under the specified budget. Array `costs[k-1]` is the least possible reading cost with at most k layouts, or null.

## Method and independent checks

The problem is a finite form of K-adaptability with limited observations. See Ghahtarani, Saif, Ghasemi and Delage on [K-adaptability](https://arxiv.org/abs/2209.02936) and Julien and Postek on [choosing alternatives in two-stage robust optimization](https://arxiv.org/abs/2210.11152). Fabric1 uses a direct finite search. Its guarantees apply to the supplied table.

- [Search](../../src/domain/studio/wiring/fallback.ts) enumerates at most 203 partitions of six cases. Within a group, use the legal response with lowest worst loss. Replacing each group independently cannot increase the maximum loss, add a distinct layout or create a separation requirement inside a previously equal group.
- At most fifteen pairs need separation. Enumerate up to 4,096 subsets of twelve candidate readings. Keep a cheapest representative per separation pattern. A subset is sufficient exactly when every pair assigned different responses can be separated by some selected reading. Closed intervals that touch are indistinguishable at that point. No random decisions or priors enter the result.
- A layout study can contain up to 128 tested alternatives. Each must complete the simulations. A response for one case must meet all checks on both grids for that case. Ties between plans are resolved deterministically.
- Run `python3 -B scripts/verify-fallbacks.py` from the repository. An independent direct enumeration across 8,192 seeded problems checked 923,174 assignments and sensor choices at 28,717 layout limits. It includes free readings, negative losses, missing responses and budgets of zero.
- Download **Lean proof** for a feasible assignment or overlap conflict. Run `lean -DwarningAsError=true Startup.lean`. The [kernel](../../kernels/structure/Startup.lean) verifies a common choice for overlapping reading boxes or a conflict for the declared response table. Each finite binary64 endpoint used for comparison becomes exact integer ticks in the file. Lean checks the emitted bounds and allowed ranks as inputs. It does not rederive the simulation, prove that a sensor exists, certify minimum cost or establish physical safety. The file contains numbers and fixed declarations only. Compare the table against the replayed JSON and review the source before checking any downloaded Lean program.
