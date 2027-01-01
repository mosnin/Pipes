# Reconcile nested systems

[Open Motor exchange](https://docs.admetos.si/pipes/lab#/studio?example=motors&view=balance) · [Inspect the water network](https://docs.admetos.si/pipes/lab#/studio?example=water&view=balance) · [Agent procedure](../../src/skills/reconcile-a-system/SKILL.md)

## What changes when the boundary moves

A component can be internally consistent and still miss its operating targets. A transfer across a child boundary can disappear inside the parent. A delayed transfer leaves one location before it reaches the next. All three effects are present in the sample.

Motor exchange uses six definitions installed at nine locations. The east and west cells reuse the same repair bench and inspection logic with different rates. An outage temporarily increases failures. Some inspected motors return to a bench, others leave for a recycler. The installation is a continuous approximation. A quantity such as 3.5 represents motor equivalents.

1. Choose **Balance**. Start with 14 days. The difference between opening and closing inventory is about −3.56 motors. The nine visible stocks fall by 8.67 and the eight transport stores gain 5.11. The fleet can still miss availability and parts requirements. Read the full-run checks separately.
2. Set **Start** to 4 and **End** to 8. Enter each time, then press Enter or leave the field. The window snaps to recorded samples. You can also move the cursor below the diagram and select **Start here** or **End here**.
3. Choose **East cell** and press **+** beside **West cell**. On a small display use **Systems & files**, then **Back to balance**. The two cells gain 65.07 motors. Of those, 2.74 are still moving between the benches and inspection. Only a disjoint set of branches can be added. Parents already include their descendants.
4. Click a transfer label. **Boundary** shows the six crossing legs for both cells. **Internal** shows eight more legs. Inspect all four delay stores under **Stores → In transit**. Select an endpoint to return to its installed location.
5. Isolate one repair bench and add the other. The gain during the same interval is 58.72. The original parent scope also includes intake, routing and dispatch. Look at that parent to see the cost of moving parts to a bench.

| Boundary over days 4 through 8 | Change | Portion in transit |
| --- | ---: | ---: |
| Entire installation | −0.924 | +33.750 |
| Repair network | +82.991 | +13.242 |
| East cell | +40.392 | +1.128 |
| West cell | +24.681 | +1.612 |
| Both cells | +65.074 | +2.740 |
| Benches only | +58.723 | 0 |

The diagram puts opening inventory, incoming transfers and direct additions on the left. Closing inventory, outgoing transfers and removals appear on the right. Both sides use the same quantity scale. Negative amounts move to the opposite side. Small bands can be combined in the diagram. Each store and leg remains in its ledger. There is no assumed matching between individual incoming and outgoing items.

## Accounting rules

Use one declared quantity per account. Units are checked by the solver's dimension algebra. There is no automatic conversion between m and cm. A dimension alone cannot distinguish two incompatible commodities. Give them different unit names. Unspecified or dimensionless inventories are kept in separate connected components. Feedback, information links and decision logic carry no material.

For a stored quantity Q over the interval (a, b], the diagnostic computes

```text
Q = sum(visible stocks) + sum(material held in delay stages)
change = Q(b) - Q(a)
expected = receipts - shipments + direct changes
gap = change - expected
```

Euler or RK4 stage weights integrate each material leg. The calculation does not interpolate plotted samples. A delayed channel is split at the store owned by its declaring system. A parent owning the channel counts its material in transit. A group of two endpoint subsystems can exclude that intermediate storage. In the water network, the tanks lose about 75.70 cubic metres. The decrease of 44.30 in transit accounts for the rest of the system decrease of 120.

A signed step with negative integrated movement is counted in the reverse direction. Within-step reversals cannot be recovered from net movement. The beginning stock includes any direct jump at that sample. Later jumps and injected rates are separate adjustments. The solver initializes delay stages at their starting rates. An initially nonempty pipeline therefore contributes to opening inventory.

Every selected store is checked at every sample, even if the final gap or aggregate gap is small. Direct debits and credits must agree. Store tolerance is one part in a billion times the absolute opening plus the sum of absolute per-step net changes, with the magnitude floored at 10⁻²⁴. Aggregate tolerance uses absolute openings and absolute net crossings and adjustments per step. This is an arithmetic diagnostic. It cannot establish physical accuracy, recover provenance or certify safe operation. Check the step size, signs, units, initial states and model requirements independently.

## Request a bounded result

Use the studio profile and `systems:read`. On the Admetos gateway, discover the tool with `admetos_search` then call `pipes_simulate_assembly` through `admetos_call`. A direct client uses `simulate_assembly`. Use a pinned source for a team handoff. Examples are synthetic and the installed endpoint must support the balance argument.

```json
{"source":"motors","path":"depot.east","balance":{"also":["depot.west"],"first":160,"last":320}}
```

The response includes the input release, calculation id, unit, interval, totals, discrepancies, negative stores and full model outcome. If the quantity is unclear, first request `balance.view = "quantities"` with the same path and other branches. Set `balance.stock` to the returned key. The key selects a compatible quantity. It can be outside the cut.

| balance.view | Use |
| --- | --- |
| summary | Get the decision and identity without a series |
| quantities | List available groups without simulating |
| stores | See initial and final values, low, high, adjustment, residual and worst step |
| crossings | Review only the boundary legs |
| links | Include internal legs |
| history | Page recorded steps, including cumulative net flow and residual |

For details repeat the original request with `balance.expected` set to the returned id and a new view. Pass `limit` and `offset` outside balance. Follow `next`. The identifier binds the model, settings, scenario, selected roots, stock group and interval. It is a reproducibility check. It cannot authenticate the caller or certify an export. Keep other simulation modes separate. One query can include 32 disjoint installed systems. The solver refuses more than 3,000,000 trace cells in addition to the existing simulation budget.

The JSON export includes source and calculation references, paths, names, readings, link traffic and history. Keep it private. **Check file** compares bytes with a calculation from the loaded model. It never executes uploaded code. Recreate the original model, selection order, scenario, quantity and time window before checking. Reformatting also changes bytes. Export CSV for the numeric timeline without free-text labels.

## Reproduce the checks

```sh
node scripts/verify-balances.mjs --lean /tmp/fabric1-balances.txt
lean -DwarningAsError=true --run kernels/balance/Balance.lean < /tmp/fabric1-balances.txt
npx vitest run tests/unit/studio-boundary.test.ts
```

The independent [shift register calculation](../../scripts/verify-balances.mjs) compares 48 generated networks with the actual Euler solver using integral inputs. It checks each stage of a transport chain, direct adjustments, returns, every nonempty group of four reused subsystems and the enclosing model. The [record](review/balances.json) covers 10,752 control volumes with 193,536 signed transfers. A second sweep covers all 22 examples at both time steps. The maximum reported gap is an absolute diagnostic across different units.

The [Lean 4 checker](../../kernels/balance/Balance.lean) proves cancellation, reverse orientation, stored delay, adjacent windows and disjoint composition over integer quantities. The cut law follows from the individual stock laws. The executable rejects an offsetting error at two stores even if the total is unchanged. Its scope excludes the model parser, solver implementation and floating point error.

## Design references

- [Baez, Li, Libkind, Osgood and Patterson, Compositional Modeling with Stock and Flow Diagrams](https://arxiv.org/abs/2205.08373) describes how shared interface stocks compose. A model must distinguish physical sharing from movement between locations.
- [Vagner, Spivak and Lerman, Algebras of Open Dynamical Systems on the Operad of Wiring Diagrams](https://arxiv.org/abs/1408.1598) separates wiring and dynamics. The account resolves installed ports and uses quantities computed by the solver.
- [Fong, The Algebra of Open and Interconnected Systems](https://arxiv.org/abs/1609.05382) treats observable boundaries of interconnected systems. The ledger keeps internal checks available when a whole-system total looks correct.
