# Share a resource across nested systems

If one dispatcher can wait for another line’s request, compare [coordinated dispatch](coordination.md) on the same system. The two approaches make different assumptions about what workers know.

[Compare two plants](https://docs.admetos.si/pipes/lab#/systems?network=plants&view=pool) · [Build a turn policy](turn-projects.md) · [Agent procedure](../../src/skills/reserve-shared-capacity/SKILL.md)

Two presses in each plant can run any of six tested orders. Stream A needs four units, B needs two, and the whole site can supply fourteen per slot. Even though each plant fits on its own, their combined demand can reach sixteen. The question is how much flexibility the site can keep while guaranteeing the limit for **every** combination of independent local decisions.

## Compare the alternatives

Open **Shared pool**. Each cell is an occurrence of the same released definition. The two North presses start at slot 1 and the two South presses at slot 2. One turn takes one planning slot. Every press receives independent outside requests on turns 1 and 4. Its dispatcher chooses turns 2 and 3 from the tested responses.

| Alternative | Peak | Last slot | Joint orders |
| --- | ---: | ---: | ---: |
| Original at earliest starts | 16 | 5 | 1,296 |
| Fixed starts, limit 14 | 14 | 5 | 864 |
| Fixed starts, limit 12 | 12 | 5 | 576 |
| Flexible starts, limit 14 | 14 | 6 | 1,296 |
| Flexible starts, limit 12 | 12 | 6 | 864 |

1. Choose **Before** and select slot 2. The four examples show full orders that can coincide and attain the peak. A different slot can require a different example. Export the anonymous slot amounts to Systems Pro if an independent sum is required.
2. In **Proposed**, choose the plan ending at slot 5 with peak 14. North plant / Press 2 retains orders 6, 7, 14 and 15. On its second turn only B is possible, even after a first B. The other three presses retain six choices each. All four combinations of outside requests per press still work. The reserved amounts by slot are 8, 14, 12, 12 and 8.
3. Choose **Flexible starts** to give each South press the choice of starting in slot 2 or 3. The recommended plan keeps every order by finishing one slot later. Select the faster option if an extra slot would violate the shift deadline.
4. Under **Edit demand**, set the limit to 10. The minimum required for this model is 12. A completed search explains the shortfall. The alternative above the limit cannot become a reservation.
5. Return to 14. **Draft reserved system** saves a new version. Evaluate that version. A person can then publish it and start a project. A project on the original version always follows its original choices. **Reopen inputs** returns to the precise parent, assumptions and tradeoff.
6. Run **Simulate team** in the sample. The four outside histories match the original example. Reported demand is 8, 8, 12, 10 and 6 for the fixed-start choice above. The peak is 12 and sixteen turns are recorded. Four press approvals and a separate shift review still apply.

## Define a study

Start on the outermost version containing the intended turn systems. Use **Shared pool** and enter the same physical or business unit for every sequence. Each occurrence has its own entry ID, stream amounts, inclusive start window and minimum number of retained orders. A recurring use of the same version can have different assumptions at different mounts.

A start is an integer from 1 to 25. A turn system has 1 to 12 slots, 2 to 4 streams and at most 64 tested suffix orders. The calendar spans at most 36 slots. Use 1 to 42 occurrences within the ordinary system size limits. Per-stream amounts are whole numbers from 0 to 1,000,000,000. The shared limit lies between 0 and 42,000,000,000. A zero amount is valid. Missing input, repeated IDs, unassigned cells or a minimum above the current order count prevent a comparison.

Outside requests are unconstrained within each local policy. Independent means that any combination of admitted local orders can occur. Dependencies, physical clock drift, varying durations, binding worker leases, external correlations, stock, storage and reuse over time need separate checks. Verify each proposed start against those constraints. The calendar does not delay a worker or release resources. A mounted or revised plan needs its own capacity check. The narrowed order mask remains part of the policy even where a calendar is absent.

## Why the comparison works

For a fixed start, store each local language of admitted orders as a vector of maximum demand per slot. For each dispatcher turn enumerate the distinct attainable amounts. Outside and fixed turns are never pruned to make the sum fit. Recompute viable responses from the end of the decision tree under each vector. A dispatcher needs a response. An outside turn needs a response to every possible request. Unknown outcomes cannot contribute to a guarantee.

For any feasible restriction, choose its own vector of maxima. Recomputing under that vector keeps at least its entire language with no larger demand. Hence this finite menu covers every locally feasible policy for the three objectives. At each slot the site maximum is the sum of the local maxima. Independence permits combining one maximizing order from each occurrence for that slot. The number of joint orders is the product of local counts, stored as an exact integer.

Start windows shift the local vectors. Combine one sequence at a time. A choice can dominate another only if it finishes at least as early, uses no more capacity in any slot that a future sequence could touch, has no higher peak, and keeps at least as many orders. Settled slots can be dropped from the comparison after their maximum is recorded. Keep one assignment per distinct nondominated triple. Recommend the greatest count under the limit, then the earliest finish and finally the lower peak. Equal counts need not imply equivalent business value. Inspect the named occurrences.

The calculation stops without a recommendation if it would require more than 80,000 combinations, 1,600,000 dominance checks or 4,096 simultaneous alternatives. An incomplete comparison provides the original calendar only. Tighten the windows or reduce the study. If separate pools still draw on one resource, verify their combined maxima before relying on either.

## Operational boundary

The server recomputes a proposal using the pinned source and the chosen point. Its digest binds the solver revision, source version, canonical inputs, point, baseline and full calendar. Every turn table retains the original test outcomes. A narrowed mask must contain distinct passing orders in increasing order and remain viable at every admitted outside prefix. The new draft inherits no approval or worker identity. Each worker receives only the choices for its current turn. Report validation recomputes the same policy.

In a project, **Reported** adds the declared amounts for accepted turns. **Possible** uses the maximum still attainable after the observations. **Reserved** is the saved plan. An open report does not count as a release. The possible peak can fall, never rise above the reserved peak. An order count is neither a probability nor a performance estimate. Use the turn evidence, timestamps and responsible identities when deciding whether to release a transcript.

## Verification

- Run `node scripts/verify-pools.mjs` and compare with [the stored result](review/shared-pools.json). Independent enumeration covered 4,582 local tables, 225,763 subsets, 1,502 small joint studies and 213,369 assignments. A 16-cell test retained 64 to the power of 16 orders without enumerating their joint histories.
- Run `lean kernels/progress/Pool.lean` with Lean 4.37.1. [The model](../../kernels/progress/Pool.lean) proves the pair and nested maximum, the capacity equivalence, narrowing under reports and safe dominance across a join. These proofs assume exact local bounds. They do not certify input measurements, task timing, TypeScript code or equipment.
- Each slot is checked through [reserveTotal](../../src/domain/studio/capacity.ts). It uses the pinned Pion addition kernel where WebAssembly and the integer range permit. Otherwise it reports the exact TypeScript calculation. The engine label stays outside the portable digest.
- Run the exported JSON through `python3 scripts/compose.py calendar.json` in Systems Pro. It checks anonymous contributions and limits. A hold on the original and success on the fixed-start 14-unit plan reproduce the example. This check assumes the supplied per-cell maxima.
- The [unit cases](../../tests/unit/shared-pools.test.ts), [MCP route](../../tests/unit/cloud-mcp.test.ts) and [browser exercise](../../tests/e2e/shared-pools.spec.ts) check different boundaries. A signed-in local rehearsal also ran isolated intake and dispatch workers on a pair of mounted policies. Eight turns reached two separate human reviews. The repeated claim produced no new report.

## Reading

Andrea Censi’s [A Mathematical Theory of Co-Design](https://arxiv.org/abs/1512.08055) motivates keeping incomparable solutions and composing resources in parallel. [Games on Graphs](https://arxiv.org/abs/2305.10546) gives the background for separating a controlled response from all possible outside moves. Fabric1 uses a bounded, finite-horizon model with an explicit independence assumption.
