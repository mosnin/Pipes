# Repair planning

[Open the replicated service](https://docs.admetos.si/pipes/lab#/studio?example=inference&view=reliability&panel=repairs) · [Use the portable skill](../../src/skills/plan-repairs/SKILL.md) · [Failure tree](reliability.md)

Two sites share identity and routing. Each needs power and at least two of three replicas. Either site can serve traffic. When several parts break, crews compete for the same repairs. Which one should a crew take first, when should the ranking change and how much service could another crew restore?

## Read the example

A synthetic incident begins with every part working. There are ten independent clocks for failure. Each site has one power supply and three replicas. Identity appears twice in the tree but represents one underlying failure. Repair clocks run only on assigned work. The horizon is eight hours. The mean downtime target is 35 minutes.

| Crews | Reviews including hour zero | Expected minutes down | Finding |
| ---: | ---: | ---: | --- |
| 1 | 1 | 37.17 | Best fixed rule, Power first |
| 1 | 2 | 34.22 | One opportunity to change the rule at hour four |
| 1 | 4 | 32.50 | Every two hours |
| 1 | 8 | 31.23 | Hourly |
| 1 | 16 | 30.39 | Every half hour |
| 2 | 8 | 17.38 | Hourly with another crew |

Click a fixed priority to compare its trajectory. The **Minutes down** curve integrates unavailability through the selected hour. **Down now** gives the probability of being down at that hour. **First event** reports the probability of at least one interruption by then, or at least one recovery if the service started down. **Queue** integrates the number of failed parts without a crew. Lines connect inspection points. For intermediate values, rerun with a finer grid and remember that this also changes the opportunities to choose.

With hourly review, any interruption has probability 37.53% and the probability of being down at the end is 10.87%. A part may fail, be repaired, and fail again. The average interruption count is approximately 0.49. The mean time until the first interruption or the end of the horizon, whichever comes first, is about 395.4 minutes. It includes unaffected runs through the full horizon.

### Replay the decision at hour four

1. Select **State explorer**. Set review 5, the one beginning at hour four. Enter state 28 and choose **Inspect state**.
2. East power, West power and one East replica are down. Restoring West power first yields 129.09 expected minutes down over the remaining four hours. Power first would prioritize East power and give 131.27 minutes. Replicas first would give 155.40 minutes. These alternatives switch only the current ranking. All use optimal continuation among the allowed rankings.
3. Select **Repair West power** to examine the adjacent state. The system is available even while East has two faults. Selecting a neighbor poses a new observation at that same hour. A queued repair has zero rate until it receives service.
4. Select **Compare runs** to test another crew or a different review cadence. Recent runs belong to this open panel. **Export policy** keeps the specification, all decisions, time series and checks. **Load or verify** recomputes before comparing the file. Keep the source assembly separately.
5. Select **Budgets** for [outage risk](outage-risk.md). This uses the same inspection rule to calculate the probability of more than 35 minutes down, across any number of outages. A policy meeting a limit on the mean may still miss this second target.

Choosing **Edit study** changes assumptions. The repair study neither reads temporary failure evidence nor translates probabilities on the fault tree into rates. Supply current starting counts and measured clocks. A change to an assembly always requires a new review. The sample rates describe an illustrative disruption. They imply no operational service guarantee.

6. Select **Rate evidence** to [check hourly rates](repair-rates.md) against a local clock log. Use a reserved later period before deciding which draft to test.

## Specify a study

Every failure boundary has a root event. Choose an existing boundary in **Checks → Reliability → Repairs** or first define a fault tree. The root cause keys can be local paths or shared keys beginning with `@`. A single-event example for boundary `east.alpha` follows.

```json
{
  "hours": 4,
  "reviews": 4,
  "crews": 1,
  "limitMinutes": 20,
  "groups": [
    {
      "id": "compute",
      "name": "Compute",
      "causes": ["east.alpha.timeout"],
      "failed": 0,
      "failPerHour": 0.05,
      "repairPerHour": 1.2
    }
  ],
  "policies": [
    {"id": "only", "name": "Repair compute", "priority": ["compute"]}
  ]
}
```

Use the JSON editor for multiple groups, new priority rules or interchangeable components. A policy lists every group exactly once. Whole counts describe one known initial state. Each working member fails independently at its group rate. A new failure or a change in priority can interrupt an assigned repair with no penalty. Higher-priority outstanding faults take the available crews first. Each assigned crew repairs one part at its group's repair rate. A single crew cannot accelerate a job by adding another crew to that part.

Both clocks are exponential. There is no aging, travel, setup cost, switching penalty, service latency, technician specialization, arrival correlation or hidden condition. Use a shared cause for the same physical event affecting several branches. Review whether your job permits preemption and whether failures and repairs have roughly constant hazard. Logs need exposure time at risk, active repair time separated from waiting, and records of censoring. If clocks differ, split the group. Interpreting observational rates causally requires further assumptions.

## Calculation

The [index](../../src/domain/studio/repairs/model.ts) compiles the selected failure tree into a threshold expression in postorder. Two occurrences of a shared basic event keep one variable. A gate can still have multiple votes from children sharing that variable. A group is accepted only when exchanging its first member with each other member preserves the rooted expression after sorting inputs at every threshold. These transpositions generate every permutation of that group. This structural test is sufficient and conservative. Two logically equivalent trees with different factorizations can fail it.

A state is the vector of failed counts. For a group of size n with x failed parts, its next failure rate is (n − x)λ. When c crews are assigned the repair rate is cμ. These totals, allocation, future count transitions and service status depend only on counts under an allowed ranking. Thus the count process preserves the reward and aggregated transition law. It cannot distinguish different per-part control rules within a group. The example reduces 1,024 labelled configurations to 256 counts. A separate 176-part test uses 6,321 count states.

The [grid](../../src/domain/studio/repairs/grid.ts) constructs each sparse generator Q under the corresponding fixed ranking. The aggregate crew reservation is checked against the available crews and outstanding faults in every count state and rule. The bounded [Pion kernel](../../kernels/resource) checks the sum where Wasm compilation is allowed. The numerical fallback uses exact bounded integer addition. Activity identifies the engine. This integer check does not establish the probability model.

For one inspection interval of length d, let ν be the maximum exit rate across states and rules. With P = I + Q/ν, the transition operator is a combination of powers P^k. The coefficient pₖ is the probability of k Poisson ticks of mean νd. The dwell weight at the kth power is d Σⱼ≥ₖ pⱼ/(j+1), since conditional on j ticks the j+1 spacings have equal expected length. The method conditions on a retained range and normalizes it. For a first omitted term pₖ₊₁ the geometric bound pₖ₊₁/(1−νd/(k+2)) applies once the denominator is positive. The total of the per-interval tail bounds stays below 10⁻¹³. Multiplying by the horizon in minutes bounds the effect on mean downtime for a given plan in exact arithmetic. It does not bound relative error in rare events or uncertainty in rates. Tiny values may disappear. Avoid treating a displayed zero as proof that an event cannot occur.

### Decision rule

The terminal cost is zero. At an inspection, score each complete ranking by expected downtime through the next interval plus the distribution-weighted cost after the next review. Choose the minimum for this state and the remaining horizon. On exact ties the first listed ranking wins. Nearly equal values can change order across machines. The advice marks alternatives close within a reporting tolerance. A target within that tolerance is reported as close. Repeat the assessment under plausible measurement error.

The [forward check](../../src/domain/studio/repairs/forecast.ts) divides the probability mass by the chosen rule only at inspection times, then evolves each group under its held rule. Reconsidering the advice after every numerical tick would give the planner information it does not have. Crews still reallocate after each physical event under the held rule. An additional process drops paths at the first change of service status. The calculation accumulates first crossings directly to reduce cancellation. It balances failures, repairs, residual faults, interruptions, restorations, probability mass and backward cost. Small tail and balance errors do not imply an accurate model of the real world.

**Limits.** A boundary can contain at most 192 causes, with up to 24 groups, eight rankings, 48 reviews, 8,192 count states and four million gate visits over the count grid. The forecast permits one minute through 8,760 hours. Positive rates range from 10⁻⁸ to 10,000 per hour. Failure rates can also be zero. The uniform clock mean cannot exceed 64 per interval. The estimated sparse work limit is 110 million updates. The preflight quote checks these limits. Reducing the boundary may omit a real external dependency. Revisit the model if the resulting decision depends on it.

## Use with agents

Grant only `systems:read` and `plan_repairs` for a standalone study. In an Admetos workspace use the installed product and the existing gateway authorization and mandate checks. A discovery filter alone does not enforce tool restrictions. Each request stays read-only. An agent may compare the results of studies, never dispatch crews with this tool.

```json
{"source":"inference","query":{"show":"quote","preset":"inference"}}
```

- Start with `show: "causes"` for a saved source. Supply the path, omit the model, page with top-level offset and limit and retain the returned source ID.
- Send `spec` instead of `preset` for a custom study. Use `show: "quote"` and set `expected` to the source. Then use summary with the returned `frq_` request reference. Keep the `frp_` policy digest for further pages.
- Read `groups`, `policies`, `timeline`, `rows` or `states`. For `states` specify a zero-based step. These states are sorted by probability. The published table uses mixed-radix order, with the first group varying fastest. Each digit indexes a declared priority rule. Rows contain one inspection each. A timeline can specify a fixed rule ID. By default it follows the inspection policy.
- For `choice` supply that step, the current counts in group order and the independently reviewed policy digest. Confirm that the path, horizon, inspection time, evidence and identity of each group match. Alternatives change this inspection only. A hypothetical state with zero calculated mass is not evidence that it actually occurred.

```json
{"source":"inference","query":{"show":"choice","preset":"inference","expected":"frp_e3cd735b03624b38d50e7d57b8a53fc2bf4054d97ec471c6808243b60c8c573e","step":4,"counts":[0,0,1,1,1,0]}}
```

### Reuse a policy offline

Export the policy from the studio and verify it against a separate approved reference. In the [agent kit](../../integrations/fabric1/README.md) the [lookup](../../integrations/fabric1/repairs.mjs) requires only Node and the bundled assignment module. Keep the file protected with the same controls as the underlying model.

```sh
node repairs.mjs fabric1-repair-policy.json "$REVIEWED_DIGEST" 4 0,0,1,1,1,0
```

This returns the West rule and allocation [0,0,0,1,0,0]. Long-running agents can keep the verified table in memory and call `choice` with a complete observation. Lookup is linear in the number of groups after installation. No network or model request is needed. Authority, trusted time, evidence provenance and expiration remain separate deployment requirements. The local input file is limited to four MiB. The digest covers the source, path, normalized study and all rows. Only replay checks the other saved results. Neither a digest nor a matching replay authenticates a file's author.

## Reproduce the checks

```sh
npx vitest run tests/unit/studio-repairs.test.ts tests/unit/repair-offline.test.ts
node kernels/resource/artifact.mjs
lean -DwarningAsError=true kernels/repairs/Inspection.lean
OPENBLAS_NUM_THREADS=1 python3 -B scripts/verify-repairs.py
```

- [Lean 4.37.1](../../kernels/repairs/Inspection.lean) proves staffing, priority and monotonicity properties, finite-horizon optimality and the preservation of choice quality under aggregation given matching immediate costs and transition laws. It uses abstract rational period kernels. The generator and numerical integration are outside this proof.
- [Independent verification](../../scripts/verify-repairs.py) uses NumPy and SciPy to expand all ten components into 1,024 labelled states. It computes augmented sparse matrix exponentials, checks competing actions and replays the fixed and selected policies. Fifteen studies covered 94,208 decisions, including 85,536 separated from the runner-up by more than 10⁻⁹ hours. Maximum absolute discrepancy across 209,811 numeric comparisons was less than 1.7 × 10⁻¹¹ on the reference machine.
- [Browser checks](../../tests/e2e/repairs.spec.ts) exercise the time series, state lookup, starting counts, staffing, altered file and return to the static tree. Numerical tolerances are not a safety certification.

## Research used

The [PRISM workstation cluster](https://www.prismmodelchecker.org/casestudies/cluster.php) models competition for a repair unit. PRISM also separates [state and transition rewards](https://www.prismmodelchecker.org/manual/PropertySpecification/Reward-basedProperties). The service example, grouping and inspection cadence here are specific to Fabric1.

[Fox and Glynn](https://web.stanford.edu/~glynn/papers/1988/FG88.pdf) study numerical treatment of Poisson probabilities. [Dannenberg, Hahn and Kwiatkowska](https://www.prismmodelchecker.org/papers/acmmcs-fau.pdf) discuss transient uniformization. This implementation uses a bounded mean, a simple geometric tail bound and the full sparse count grid. [Rabe and Schewe](https://arxiv.org/abs/1004.4005) address continuous-time finite-horizon strategies. The action set here is narrower. A rule can change only at scheduled reviews.
