# Architecture search

Use [interface comparison](interfaces.md) to check the discrete event contract of a candidate independently. A peer result cannot override the structural requirements of this search.

A design can replace a whole subsystem, including its nested instances, equations and failure model. The containing system sets the requirements and the operating conditions. Fabric1 keeps one immutable comparison source, then materializes a single configuration only when requested. Use [the public exercise](https://docs.admetos.si/pipes/lab#/studio?example=pumping&view=architecture) or [the agent procedure](../../src/skills/search-architectures/SKILL.md).

[Joint design](joint-design.md) compares reusable subsystems and adjustable controls in the same experiment. [Move a suspended load](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=architecture), compare 27 configurations, test the frozen choice on reserved loads and inspect which limits fail when removing each change.

## Three stations on one grid

An illustrative emergency water network has three stations. A tank starts at 350 cubic meters. Each station serves a different fraction of the district demand index. The fractions are 0.82, 1.00 and 1.24, in east, central and west order. All three tanks must retain 150 cubic meters through 20 hours. Simultaneous pump power must fit 13 kW. The probability that one or more stations lose **all** pumping service on a single emergency call must stay at or below 3.5%.

| Implementation | Available flow in m³/h | Power in kW | Added cost | Local loss probability |
| --- | ---: | ---: | ---: | ---: |
| Installed | 44 | 3 | 0 | 4% |
| High flow | 76 | 4 | 3 | 2.5% |
| Twin bank | 70 | 4 | 5 | 0.16% |
| Triple bank | 84 | 6 | 7 | 0.0064% |

Each parallel pump trips independently with probability 0.04. The twin and triple banks lose service only when all their pumps trip. A grid outage has probability 0.003 and affects all three stations together. The probability of at least one station losing service is one minus 0.997 times the product of the three local success probabilities. Counting the same outage at each station would overstate the benefit of changing pumps.

The simulation and the failure calculation answer different questions. The volume model uses nominal flow at the selected demand. It does not simulate derated flow after a trip, network hydraulics, pressure, pump curves, repairs or a changing weather pattern. The probabilities are synthetic. No pumps or live infrastructure are controlled.

## A decision with two credible contenders

With a ceiling of 15 cost units, 54 of the 64 assignments fit. The installed equipment is always included. At a screening demand of 61 the solver tested each assignment at 15 and 7.5 minute steps. Four passed. Removing duplicate and dominated outcomes left two distinct choices.

| Design | East | Central | West | Cost | Loss per call | Worst reserve at 61 |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 40 | Twin | Twin | High flow | 13 | 3.103315% | 350 m³ |
| 41 | Twin | Twin | Twin | 15 | 0.777795% | 237.2 m³ |

Cost priority selected design 40. Only that design and the baseline then ran at 63. The west tank reached 307.6 m³. The design reserved 12 kW and passed the independent comparison. There were 112 simulation runs. A separate risk-first experiment selects design 41. Its lowest reserve on the same illustrative check is 187.6 m³. A stress case at 71 fails. Once results are inspected, choose fresh validation data before using another comparison to inform a real decision.

## How to build a library

1. Save a version in the studio. Select Checks and Architecture. Add an alternative from a mounted branch, a saved release or a system JSON file. The installation copies a snapshot. Edits to its source do not change a recorded experiment. When supported, a nested library and its scenario scripts stay out of the copied component.
2. Set one whole-number installation cost per implementation. Assign it only where every boundary port has the same identifier, direction and unit. Two replaceable positions cannot contain one another. A component can itself be many levels deep. Repeated uses of one definition can receive different replacements. A derived assembly shares identical definitions and removes unreachable versions.
3. Keep the original measurements, timing protocol, pool limits and failure mission. The compiler checks the contract of each placement. Operating conditions must be external to the replaceable branches. A missing subsystem fault contribution blocks comparison when the host has a root fault model. Incomplete resource declarations cannot establish confirmation.
4. Choose a budget, seed, priority and trial limit. Define conditions for design and separate reserved conditions. A performance preference requires an objective. It uses the worst measured value across the screening conditions at both time steps. For risk, declare a root failure model. A cost or risk preference can use the performance reading to break ties.
5. Read the plot, then inspect the table. A numbered point represents multiple assignments with matching plotted values. Select it repeatedly to see each one. Switch to Failed to inspect unsuccessful designs. Review each time-step pair, the event order, resource report and the reserved outcome. The frontier concerns screening only.
6. Save evidence before changing the assembly. Apply the selection to a draft. The new draft contains the chosen architecture without the search library. Undo restores the previous book. To explore an alternative independently, label it exploratory, save a separate branch and collect a new validation set. Never promote a system based on a simulation alone.

## Search and assurance

Let each position have allowed installation costs including zero for the incumbent. The number of affordable suffixes at position i with remaining budget b is the sum over allowed choices of the count at i + 1 and b minus the choice cost. Negative budgets contribute zero. The empty suffix contributes one. Counts use integers of arbitrary precision. Caching by position and remaining budget lets the solver count, rank and retrieve combinations without allocating every configuration.

If the affordable set fits, the solver enumerates its ranks. Otherwise it starts with the incumbent and low-cost changes, considers repeated implementations, samples affordable ranks, and mutates or crosses successful proposals. The archive retains the best screening record in each combination of number of changes and cost band. Duplicate ranks do not consume the simulation budget. A tried proposal with an invalid simulation stays visible. A complete enumeration of invalid trials is insufficient to assert a valid optimum.

The ranking prefers successful simulations, fewer failed step pairs, fewer and smaller violations and then the stated priority. Remaining comparisons consider cost, risk, the objective and the number of changes, preserving the earliest equal design. The frontier minimizes cost and mission risk and optimizes the chosen performance measure among paired passes. Floating-point ranking metrics use 13 significant digits to group equivalent permutations. Limits are checked at full numeric precision.

Validation conditions are excluded from proposal generation and ranking. The selected assignment is frozen before validation. Confirmation requires a changed design, targets, passing simulations, step agreement, at least one reserved condition and no regression there. An applicable controller must also pass its checks. Replay preserves both successful and failed evidence. [The MLflow reader](../../connectors/mlflow/README.md) independently checks the numeric design space, selected rank and frontier for version 4 packets. Only the source assembly can reproduce the physics.

Maximums are 16 stored alternatives, 32 positions, 128 allowed alternative assignments, 50,000 cached budget states and 60 candidate designs. A study allows at most 128 simulations, including half steps and reserved cases. Additional solver, model size and sampling limits apply. Split a large comparison into subsystems using the same external constraints and document any interactions omitted at that boundary.

## Independent checks and sources

Run `node scripts/verify-architectures.mjs` from the repository root. The [recorded results](review/architectures.json) cover all 64 assignments, four demands, two step sizes, three station volumes and the district minimum. For a positive flow shortfall d the tank drains linearly until only one hour of unmet demand remains. It then decays exponentially under the modeled outlet rule. This gives a separate analytic reference for 2,048 observations. All 512 pass decisions agreed. Maximum absolute errors were 0.003442 m³ at the standard step and 0.001424 m³ at the finer step, rounded up. The maximum absolute probability error was below 2 × 10⁻¹⁶.

A second check compares every rank and inverse on 54,635 placements in 90 small spaces. A synthetic 32-position index represents 42,998,169,600,000,000 possible assignments, of which 633,412,511,295,109 fit. It evaluates just 60 proposals on a synthetic score. This measures index coverage and proposal generation. It establishes neither global optimality nor fleet throughput.

- [Mouret and Clune, Illuminating search spaces by mapping elites](https://arxiv.org/abs/1504.04909) motivated keeping diverse local champions. The two descriptors here are installation count and cost band.
- [Hu, Lu and Clune, Automated Design of Agentic Systems](https://arxiv.org/abs/2408.08435) and [Zhang et al., AFlow](https://arxiv.org/abs/2410.10762) motivated iterating on evaluated structural changes. Fabric1 only instantiates declared component data in this search. It does not execute generated programs.
- [pstack design space notes](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/principle-exhaust-the-design-space) and [comparison arena](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/arena) informed coverage reporting and replayable challengers. The [Pro discovery challenge](https://github.com/mosnin/pro/blob/0c0ff01/discovery/challenge.md) informed the baseline, inexpensive contender and frozen evaluation. No third-party skill executes inside the solver.
