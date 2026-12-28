# Size a system under shared limits

Open [Regional service → Sizing](https://docs.admetos.si/pipes/lab#/studio?example=regions&view=sizing). Use the rules to bound available capacity. Select a price on the cost curve and inspect each installation before starting the comparison. A count answers how many labelled configurations meet declared rules. A paired study asks how one configuration behaves under the chosen loads. Keep both answers with their scope.

## Declare what crosses a boundary

A position can keep its installed definition or accept one of the replacements in the library. Use one field per whole-number property. A field takes a constant from the mounted definition, a declared resource reservation, a table of values by option and optional position path, or the replacement price. The empty option means the installed definition. More specific table entries win. Use the same units on every branch. Choose an integer base unit small enough to express the bounds exactly. Fractional, missing and unsafe inputs fail.

A rule applies at an installation, an enclosing subsystem or the root (empty path). Aggregate by sum, minimum or maximum, test the inclusive bounds and optionally export surplus over the minimum or slack below the maximum. A parent sees the exported value. Keep resource and price aggregation as declared. Declare even zero reservations. The reservation field includes fixed contributions from outside the replaceable positions and accounts for declared exclusive branches. A pool capacity becomes a sizing constraint when you specify its bound. Include every shared limit that the count is meant to enforce.

The [regional policy and cases](review/sizing-protocol.json) are a complete input. The processors inside one region work concurrently, so the region sums their rates. It tests its own requirement and exports its surplus. The top level uses the minimum of those four surpluses as its trade-off axis. Summing the regional surpluses would allow spare capacity in one region to conceal a shortage in another.

## Count and recover designs

The [solver](../../src/domain/studio/sizing/solve.ts) works up the assembly tree. At each merge it multiplies independent choice counts, adds costs and combines the fields. It sums counts for equal boundary values, retaining minimum cost, multiplicity at that price and a deterministic witness. A field can be discarded after its last consumer. Ranks use the original library order and arbitrary-precision integer arithmetic. A witness can be recompiled against the original release.

- `domain` counts all position assignments, including the original. `present` at a boundary counts assignments that survived child rules. `feasible` also enforces local rules. A blocking boundary has some inputs and no feasible output.
- The first frontier point has the lowest price and then the preferred axis value. Remaining ties prefer fewer changes and then lower rank. Top-level `optimal` counts all minimum-price assignments. A point's `count` and `optimal` cover its axis value only.
- A limit table holds other rules at that boundary fixed and starts after the children. A local change can affect ancestors. Apply the change and solve again for the whole-system result. Long tables retain a sample of attainable levels including the current cutoff when present. Do not interpolate missing counts.
- The engine admits up to 32 replacement positions, eight fields and 192 rules. It stops at 3,000,000 joins, 120,000 states, width 32,768 or 4,096 final trade-off levels. It returns an error when a budget is exceeded. Use [distributed search](distributed-search.md) for bounded sampling when the exact problem is too wide.

## Reproduce the regional decision

Each of 32 positions has four options. The earlier [sampled study](review/sweep-check.json) proposed rank `14129926622496892199`, price 58, power 42,350 W. It failed a reserved load. That condition and its mirror are now design cases. Two new loads were reserved before selection. They do not enter the count.

A region starts with 12 jobs and has six hours to reach two. For constant arrivals the model drains the backlog at the smaller of its spare rate and the backlog divided by one hour. Below 5/3 jobs per hour of spare rate, even six hours of full spare capacity are insufficient. At exactly 5/3, the queue stays above that switching level until it reaches two. More spare capacity cannot make it drain more slowly. Applying this requirement to the largest regional arrivals and rounding up gives 98, 103, 98 and 103 jobs per hour.

| Test | Result |
| --- | --- |
| Labelled assignments | 18,446,744,073,709,551,616 |
| Feasible at 50,000 W | 3,844,496,948,949,796,617 |
| Feasible at 41,000 W | 0 |
| Minimum-cost assignments | 313,600 |
| Selected rank | `6149196531285513642` |
| Price, power, rates | 52 units, 41,900 W, 98 / 104 / 98 / 104 jobs per hour |
| First extra unit of minimum surplus | 56 units, 42,600 W |
| Composition work | 470,745 joins, 11,051 states |
| Worst final queue across the two reserved cases | 0.425 jobs rounded |
| Worst absolute difference from the analytical solution across 120 readings | Below 0.000066 jobs |

The selected design passes twelve simulations across four design cases and two reserved cases at both time steps. The installed configuration fails all twelve corresponding checks. The selected design consumes 450 W less than the earlier rejected design. Its minimum surplus over the rounded rules is zero. Other frontier choices were tested only on design cases. Keep independent cases for any later selection.

## Inspect and replay with an agent

1. Save the unchanged `regions` example with `save_assembly`. Use a read-only grant scoped to `inspect_experiment` for subsequent inspection.
2. Send `view: "sizing"` with the release and `spec: {"preset":"regions"}`. Add `show` inside the spec for `frontier`, `boundaries`, `limits` or `assignment`. Use `path` and `field` for limits. Use `rank` as a decimal string to diagnose the earlier choice. Page with top-level `offset` and `limit`.
3. Set `view: "plan"` with the release and `spec: {"preset":"regions","rank":"6149196531285513642"}`. Review the 24 simulations. A custom assembly takes a policy for inspection and a full [sizing study](../../src/domain/studio/sizing/study.ts) for planning. Set distinct design and validation cases.
4. With design permission call `run_experiment` with the same release, spec and the plan's expected result. Read `view: "replay"` and `view: "sizing"` by study ID. Check the selected rank against the requested rank, the confirmation and every unresolved condition. Use `derive_assembly` only to prepare a reviewed draft.

## Independent checks

```sh
python3 -B scripts/verify-sizing.py > /tmp/fabric1-sizing-reference.json
diff -u docs/product/review/sizing-reference.json /tmp/fabric1-sizing-reference.json
node scripts/verify-sizing.mjs > /tmp/fabric1-sizing-check.json
diff -u docs/product/review/sizing-check.json /tmp/fabric1-sizing-check.json
lean -DwarningAsError=true kernels/sizing/Sizing.lean
```

The [Python reference](review/sizing-reference.json) enumerates 262,144 local assignments and recombines histograms. The [application check](review/sizing-check.json) also compares 1,187,709 assignments across 1,600 generated libraries with exhaustive search and checks all twelve regional frontier witnesses with Pion's WebAssembly resource calculation. The [Lean 4.37.1 proofs](../../kernels/sizing/Sizing.lean) address the merge algebra and the regional lower bounds and attaining counts. Neither the TypeScript implementation nor the physical model is formally verified.

The approach draws on [Censi's monotone co-design](https://arxiv.org/abs/1512.08055) for nested resource contracts and [Dechter's bucket elimination](https://arxiv.org/abs/1302.3572) for retaining the variables needed by later computations. Counts assume independent position choices with all relevant coupling expressed in the boundary fields. Timing, nonlinear interactions, failures, shared queues, unmodelled demand and physical safety require separate evidence.
