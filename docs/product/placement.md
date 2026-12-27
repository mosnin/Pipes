# Channel placement

[Open the twin tanks](https://docs.admetos.si/pipes/lab#/studio?example=tanks&view=placement) · [Review the independent checks](review/placement.json) · [Agent procedure](../../src/skills/place-channels/SKILL.md)

Two identical tanks feed a common header. At equilibrium, increase the east tank by 7.071 cubic metres and decrease the west tank by the same amount. Both exchange rates change. The header gauge sees zero change. The east ceiling and west floor fail. Reverse the signs and neither previously passing check fails.

| Requirement | Direct sensors | Cost to add | Local rank |
| --- | --- | ---: | ---: |
| Paths and independent matches | S3, header | 1 | 2 of 3 |
| Also resolve the frozen state | S1, east tank | 3 | 3 of 3 |
| Also keep coverage after losing one channel | S1 and S2, both tanks | 7 | 3 of 3 |

1. Inspect **Graph minimum**. Move the cursor through the signed response. The dashed line is the only active measurement. Compare Positive and Negative. Use CSV to retain the higher resolution traces. The footer describes the model clock. The replay halves that step and compares the two solutions on their shared samples.
2. Open **State matrix**. Columns represent changes in state, rows the affected rates. Click a cell to inspect the direction, two slope estimates and state addresses. The two tanks have identical influence on the common header. Use **Edit plan** and add the constant `west_rate`. Set it to 2 and calculate again. Changed physics make the header alone sufficient for this local check.
3. Use **Files** and **Reset plan**. Require one outage, then remove S1 in **Outages**. Only the instrument is lost. The original state and its dynamics remain. Try an added budget of 6 and check the one-unit shortfall. Set S1 to installed to cover the remaining cost with 4. Switching to actuators uses a separate price and access list.
4. Export a placement file and save the source system separately. Load the file on the exact model to recompute the decision. A file contains settings, model identity and a digest of discrete results. The digest detects disagreement with the calculation, and makes no claim about who provided the inputs.
5. Create a review. The server loads that workspace release and solves it again. Reviewers independently inspect the model, assignment, local rank, practical limits and outages in batches of six. An evidence lead reconciles their findings before a human decision. Schedule simulations estimate the review process. They cannot assess instrumentation quality. Publication and launch still require their own gates.

## What the solver does

The directed graph follows compiled material and information dependencies through nested instances and algebraic definitions. Stocks and stages of first and third order delays are coordinates. Hidden lag coordinates cannot take a dedicated channel. A proposed actuator is an independent additive input to a rate. A sensor reads its stock directly. Time, forcing and parameters stay fixed when taking a derivative. Controller actions and external equipment remain outside the test. A transport pipeline requires its history, so use [a replay](transients.md) instead.

For actuation, each source strongly connected component needs a channel. The remaining states must have distinct predecessor matches. For sensing, reverse the edges and apply the same test. A matching failure returns states with too few neighboring predecessors. A path failure lists unreachable states. These are structural tests under generic, independent coefficients. Shared parameters, conservation and exact cancellation can invalidate the resulting rank prediction. The topology here is the equation dependency pattern, which can include dependencies whose local derivatives vanish.

### Cost calculation

Each installed channel is free and fixed. Each available site with integer price p costs p times (n+1) plus one in the assignment. This first minimizes installation price and then the number added. Blocked sites have no channel edge.

For each uncovered source component, prepay its cheapest eligible site. The assignment includes one extra column for this component. It can discount one of its channel edges by the prepaid amount. Zero-cost predecessor columns and each available dedicated column may also be used once. If the discounted column goes unused, add the prepaid site.

Any feasible installation admits a matching. One channel in each uncovered component can take the discount, or the prepaid site can satisfy access if the matching uses no channel there. Conversely an assignment and the unused prepaid sites yield matched states and covered components. The implementation verifies the recovered cost, reachability and matching again. It checks the assignment and integer dual bounds before returning the graph minimum.

The Lean file checks feasibility and optimality for the supplied integer assignment matrix. A row potential plus a nonpositive column potential bounds every allowed entry below. Summing with distinct columns gives a lower bound, which the submitted assignment attains. The theorem assumes the matrix, base cost and encoding as supplied. Inspect the reduction, the extracted model and the physical conclusions separately. Use a local Lean 4 toolchain on the generated file. Treat external source files as untrusted code.

### Numerical and outage checks

Fabric1 scales each coordinate by its declared scale or the larger of one and its absolute operating value. It estimates centered derivatives at scaled steps 0.00001 and 0.00002. Opposite slope disagreements and changing step estimates flag uncertain directions. It normalizes the matrix by its Frobenius norm and expands the selected direct inputs into a block Krylov basis with two passes of reorthogonalization. The sensor check uses the transpose. The coarse pass uses ten times the rank tolerance. Inspect the lower rank, gain, unresolved direction, residual and drift. Sensitivity depends on scales, operating point, channel order and tolerances.

The replay selects a direction outside the resolved subspace and injects the physical change into the nonlinear simulation at the selected sample. It requires at least one active sensor and cannot directly perturb hidden delay states. Compare both signs, rejected constraints and step sizes. A small local derivative can coexist with a large finite response. Numerical rank alone gives no bound on noise, energy, time to infer the state or safety.

If the structural optimum passes the selected extra requirements it is already optimal for them. Otherwise the solver orders candidate subsets by price and count and checks each policy, including removal of any one selected channel when requested. Up to 48 states are supported for graph placement. The additional exact search admits up to 12 optional sites, 18 states and a bound of 9 million for 2^optional times states cubed. A search limit leaves the extra requirements undecided. An infeasible graph leaves a structural witness. An exhausted search with no candidate records that no layout passed these particular tests. Common failures need [reliability analysis](reliability.md).

## Independent checks

Run `node scripts/verify-placement.mjs` with Node dependencies installed, Python 3, NumPy, Lean 4.37.1 in `LEAN` and [Structures Pro](https://github.com/mosnin/structures-pro) at the revision in the [record](review/placement.json) in `STRUCTURES_PRO`. The verifier uses fixed seeds and temporary Lean files.

- Exhaustive directed graphs through three states, including loops, and sampled larger cases give 650 graphs in two orientations. Path closure and an independent subset calculation check 22,472 layouts, 22,827 price minima and 8,001 infeasible cases.
- Integer elimination on direct reachability matrices checks 5,610 ranks across 88 matrices. For symmetric matrices with simple eigenvalues, the eigenvector criterion also reduces to a discrete cover. Structures Pro checks 1,050 such access patterns, including 661 feasible witnesses. Repeated eigenvalues are excluded from the cover comparison.
- All 540 symmetric and asymmetric tank cases compare the planner with direct enumeration across access patterns, costs, budgets, channel types and outage requirements. The independent calculation finds 440 optimal layouts including over-budget cases and 100 cases without a qualifying layout.
- Lean accepts five example models and four 48-state matrices. Altering the claimed objective or deleting the chosen assignment fails the check.

## Sources and scope

- Pequito, Kar and Aguiar, [A Framework for Structural Input/Output and Control Configuration Selection](https://arxiv.org/abs/1309.5868), especially the dedicated input characterization in Theorem 3.
- Pequito, Kar and Aguiar, [A Structured Systems Approach for Optimal Actuator-Sensor Placement in Linear Time-Invariant Systems](https://arxiv.org/abs/1210.6724), for the connection between input selection, matching and source components.
- Pequito and colleagues, [The Robust Minimal Controllability Problem](https://arxiv.org/abs/1401.4209), for the distinction between a nominal design and retaining control under failures. The finite search above tests declared discrete outages.
