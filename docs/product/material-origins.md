# Trace the source of a delivery

[Try the water system](https://docs.admetos.si/pipes/lab#/studio?example=water&view=origins) · [Guide](https://docs.admetos.si/pipes/material-origins) · [Agent skill](../../src/skills/bound-material-origin/SKILL.md) · [Offline replay](../../kernels/origins/README.md)

## What the measurements support

A stock total tells you how much remains. To ask what could have supplied an exit, mark some opening stock or subsequent arrivals. The unknown is how the marked portion could be allocated among all recorded movements while satisfying every storage and transfer measurement.

For Water distribution, new inflow supplies 8,880 m³ in 48 hours. The tanks and transfer line start with 4,002.15 m³. Deliveries total 9,000 m³. Based on totals alone, the amount of inflow in those deliveries could range from 4,997.85 to 8,880 m³. The recorded transfers tighten the upper end to about 7,749.34 m³.

| Marked inflow in hours | Delivery window in hours | Marked supply in m³ | Delivery in m³ | Possible contribution in m³ |
| --- | --- | ---: | ---: | ---: |
| 0–48 | 0–48 | 8,880 | 9,000 | 4,997.85–7,749.34 |
| 0–12 | 0–24 | 2,220 | 4,200 | 0–2,220 |
| 12–24 | 0–24 | 2,220 | 4,200 | 0–1,297.86 |
| 24–36 | 0–24 | 2,220 | 4,200 | 0 |
| 36–48 | 0–24 | 2,220 | 4,200 | 0 |

The pulse on the second day adds 600 m³ of demand. Halving the two-day total would overstate first-day deliveries by 300 m³. These results describe this example and solver grid. Changing the sampling or the physical model can change the answers.

## Define the boundary and claim

1. In Balance select one typed quantity and an installed system or up to 32 disjoint systems. The [balance](material-balance.md) includes the transfer stages and the physical owners of [shared stocks](shared-stocks.md). Check opening inventory, operating results and numerical differences.
2. Choose Origins and select the input and output entries. The default pair uses the largest on each side. Group & time selects up to 64 keys on each side and a separate time window for each group. Keep all intervening inventory in the outer balance.
3. Histories shows two complete cumulative allocations. Both are feasible. The intermediate values can cross. To bound a specific interval, move the output window and solve again. All exits uses the entire balance interval in every row. Summing separately optimized rows can double count a feasible contribution.
4. Limits groups the crossings of one separating cut by transfer. Step count distinguishes isolated crossings inside a wide time span from sustained transfers. The minimum tab shows the limiting capacity to other exits.
5. Save Export trace and Lean certificate together. Keep the original IDs in a separate record. The public lab stores edits only in the tab. Both files may contain operating data. Only the numeric certificate omits model names, labels and expressions.

## Model and guarantee

There is one vertex per physical stock or in-transit store in each interval. Carry arcs cross to the next interval with capacities equal to the recorded ending inventory. Signed movements point in the measured direction. The source supplies opening inventory, positive adjustments and incoming crossings. The sink collects closing stock, negative adjustments and outgoing crossings. Numerical residuals receive explicit unmarked arcs. The ledger must itself conserve the full volume at every internal vertex.

For each arc with recorded capacity `c`, choose a marked allocation `x` in `[0,c]`. On selected source arcs require `x=c`, and on other source arcs require zero. Both `x` and the remaining allocation `c−x` must balance at every internal vertex. Let `S` be total marked supply. Every unit of marked material ends at the selected exits or elsewhere.

- Maximize marked delivery to the selected exits. The solver saves a separating cut bounding this delivery from above. Enable the other exits and complete the allocation.
- Repeat with the two exit sets exchanged. If at most `C` can go elsewhere, at least `S−C` must reach the selected exits.
- Recheck both full allocations and both cuts. A witness attaining the corresponding bound certifies each endpoint. Convex combinations are feasible for divisible volumes, so the closed interval between these endpoints is attainable under the stated assumptions.

The implementation uses a push–relabel algorithm with periodic reverse-distance updates. Each positive binary64 measurement becomes an integer times a shared power of two. Capacities, residuals, cuts and allocations stay in exact integers through verification. Output numbers are rounded for transport or display. The theorem and replay program are in [Origins.lean](../../kernels/origins/Origins.lean).

**Physical limits.** Material can route freely inside one step, even between simultaneous arrivals and departures. The delay inventory pools all contents. A real line may be first-in-first-out, may mix proportionally or may follow tagged routing. Reverse movements inside one step are represented by signed net movement. A returned interval does not establish where an actual item came from. A narrow result depends on the validity and resolution of the measurements. The solver refuses negative inventory, untyped or inconsistent accounts and total numerical correction over one part in 100 million of the incoming volume.

**Resource limits.** A query permits 59,998 store intervals, 180,000 arcs and 24 million adjacency scans. Certificates have a 16 MiB cap. Narrow the installed boundary or shorten the outer interval if a limit is reached. A truncated window replaces prior history with opening inventories. Running unrelated windows and concatenating their extrema is generally invalid.

## Agent interface

Use `systems:read` and only `simulate_assembly` on the studio profile. Admetos clients discover `pipes_simulate_assembly` before calling it. Discovery pages accept outer `offset` and `limit`.

```json
{"source":"water","balance":{"origin":{"view":"inputs"}},"limit":4}
```

Select both sides using discovered keys. The indices are absolute solver steps with an inclusive start and exclusive end. In this example 0.05 hours per step means steps 240 through 479 represent hours 12 to 24.

```json
{"source":"water","balance":{"origin":{"from":{"keys":["direct/rain"],"first":240,"last":480},"to":{"keys":["direct/supply"],"last":480}}}}
```

| Identifier | Field for later requests | Meaning |
| --- | --- | --- |
| `fs_` | source | Version of the compiled input model |
| `fb_` | balance.expected | Model, settings, exercise, scope, stock and outer interval |
| `fl_` | balance.origin.expected | Exact ledger, useful during input and output discovery |
| `fo_` | balance.origin.expected | Balance, ledger, selected gates and per-arc selection masks |

Switch from the ledger ID to the query ID once the groups are set. Ask for a page of history, distribution, minimum or maximum. The most useful first response is the summary. The four examples measured 878–936 serialized bytes without protocol framing. The read-only tool descriptor uses 498 o200k_base tokens. Avoid fetching long histories unless they will change the decision.

Two runtimes evaluating the same sine-based demand differed by a combined absolute 3.64 × 10⁻¹⁴ m³ over 22 capacities. The settings ID matched, while the ledger and query IDs differed. Each replay passes with its own certificate. A different hash requires review. Neither a hash nor a valid proof authenticates the operator. Compare the query ID against a trusted run and check the original observations separately.

## Reproduction and prior work

Run `node scripts/verify-origins.mjs` and compare [the reference measurements](review/origins.json). The seeded checks compare 5,000 objectives against 184,108 explicit cuts on cyclic networks. A different enumerator visits all 283,954 complete integral allocations for 12,000 small directed ledgers. It finds 6,939 ledgers with more than one attainable endpoint. The agent, browser and offline checkers also cover stale selections, reversed flows, delayed stock, shared ownership and tampering.

[Hörsch and colleagues](https://arxiv.org/abs/1609.02977) describe flow attribution with a mixing convention. Fabric1 instead asks what the measured volumes alone permit when that convention is unknown. [Ford and Fulkerson](https://doi.org/10.4153/CJM-1956-045-5) supply the cut argument. The [pstack benchmark checklist](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/benchmark-checklist) informed the separate reference checks, seed and reporting of work limits.
