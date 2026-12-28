# Rate evidence

[Check the example](https://docs.admetos.si/pipes/lab#/studio?example=inference&view=reliability&panel=repairs&report=rates) · [Plan repairs](repairs.md) · [Measure severe outages](outage-risk.md) · [Local calculator](../../integrations/fabric1/README.md#review-observed-rates-without-sending-the-event-log)

A shift with three failures and six hours waiting for a crew says little about repair speed until you know how much time was spent actively repairing. Record the state of each independent cause. Estimate the failure intensity per observed operating hour and the completion intensity per hour of actual repair. A shared cause has one clock, even when it appears under several system boundaries.

## Test a change of conditions

1. Open **Reliability → Repairs → Rate evidence** for the replicated inference service. **Stable example** uses a synthetic clock history with 90 days of observations, two sites and one crew. A crew can be reassigned. The demonstration history uses a queue in arrival order. The policy tested in the [forecast](repairs.md) can use other priorities.
2. Inspect **History**. Each bar gives the share of time spent in four states. The fit ends at day 60. Select **Find first gap**. The service has 24 unknown part-hours on day 20. Choose `east.beta.timeout` to isolate the missing reading. With the other nine causes the window accounts for 240 part-hours.
3. Inspect **Repairs → West power** at the 95% coverage setting. The first period includes 114 repairs and 345.46 active hours. The fitted intensity is about 0.33 per hour. Its interval is about 0.211 to 0.488. The original value of 0.5 falls outside. Including the 84.31 waiting hours would bias the estimate downward.
4. **Later period** compares the two sets of rates on days 61–90. The score improves by 128.89 nats. Choose **Changed example**. The first period is identical. The underlying rates return to their original settings on day 61. The score now favors the original by 160.88 nats.
5. With the stable example, **Try draft in study** recalculates the original eight-hour study at the new rates. Mean downtime changes from 31.23 to 17.70 minutes. This is a scenario under different assumptions. Return to **Compare runs** to reopen the earlier study. Review the [outage budget](outage-risk.md) separately.
6. Use **Files** to save totals or a draft. Keep the reference with a trusted review record. An imported totals file supports the same numerical review and deliberately omits individual history. Leaving this panel clears the loaded log.

## Collect evidence

Define the installation, group order, split, reserve period, confidence level and observation policy **before** inspecting the data. Record all transitions relative to one start time. Parts must be comparable within groups. Never pool different products, tenants or incompatible clocks. Check that an interrupted repair really resumes with the assumed rate. Record the actual limit on simultaneous work, even when the forecast will use different staffing.

Use **Log template** on the target study. Replace the placeholders locally. The following is a shape example for a two-part system. Use the actual quote reference for that system.

```json
{
  "format": "fabric1.clock-log.v1",
  "request": "frq_<reviewed request>",
  "basis": "synthetic",
  "sizes": [1,1],
  "crews": 1,
  "duration": 28800000,
  "split": 21600000,
  "initial": "UU",
  "changes": [[3600000,0,"R"],[7200000,1,"Q"],[10800000,0,"?"],[10800000,1,"R"],[14400000,0,"U"],[18000000,1,"U"],[21600000,1,"R"],[25200000,1,"U"]]
}
```

- `sizes` records group lengths. Flatten their causes in order. `initial` has one state per cause, starting at index zero. Mark a real authorized log `observed`. This label is a declaration.
- Each change gives integer milliseconds from the start, cause index and new state. Order by increasing time and then by increasing index. At most one change per cause at any instant. Apply simultaneous changes before checking crew capacity. Check coincident events for shared hazards or coarse timestamps.
- Use **U** for operating, **Q** for waiting, **R** for active work and **?** for unknown. U to Q or R is a failure. R to U is a completion. Q to R and R to Q allocate and release work. Q to U is invalid under the repair model. A change into or out of ? records no exit. Use ? to cover an unobserved interval rather than inferring when an event happened.
- Count an exit exactly at the split in the first period. Charge the elapsed time to the state before the transition. A part still operating or under repair at the end contributes all observed time through the endpoint. In this example, fit rows in hours are `[3,0,2,1,1,0]` and `[3,1,2,0,2,1]`.
- Accept up to 192 independent causes, 24 groups, 100,000 changes and 315,576,000,000 milliseconds. Both periods must have positive length. The browser accepts JSON up to 8 MiB. Use a narrower boundary or a separately designed observation plan if the limits are exceeded. Do not truncate a bad segment to get a passing score.

## Compare hourly clocks

Let N be the count for a particular clock and T its cumulative eligible exposure in hours. Under a constant hazard r the part of the log likelihood depending on r is N log r − rT. A proposed point estimate is N/T. The draft keeps the original assumption if T or N is zero, or the estimate falls outside the supported positive rate range. When N=0 and T>0, the UI still shows the zero estimate and finite upper bound. Without exposure, the upper bound is unknown.

On the reserved window, use the same eligible exposure rule. The score gain is the sum over clocks of the difference in log likelihood between the fitted and original rates. A positive gain favors the proposed rates. A rate of zero cannot explain an observed exit. The output distinguishes impossible, incomplete and unchanged comparisons. Avoid selecting additional variants on this same window. A reserve used to revise assumptions becomes training data for the next study.

### Repeated inspections

Use time-uniform likelihood intervals under the multiplicative intensity model. Fix a null rate r>0. For any fixed positive alternative z, the likelihood ratio on the observed path is

```text
M(r,z) = exp((r-z) T) (z/r)^N
```

Under the null, observed intensities proportional to predictable exposure and no hidden selection, this is a nonnegative likelihood martingale, or a supermartingale under localization. Mix over five fixed exponential densities for z with parameters b in hours, weighted equally. The integrated statistic is

```text
b in {1/60, 1, 24, 168, 8760}
M(r) = exp(r T) N! r^(-N) × mean_b b/(T+b)^(N+1)
```

For coverage 1−α, invert at k/α with k twice the number of groups. The log statistic is minimized at N/T. Use bisection on each side and return the outer endpoints. For N=0 include zero, and for T=0 show no finite upper bound. Ville’s inequality and a union bound across the k clocks give simultaneous coverage across inspection times under the assumptions. This does not cover repeated choice of group definitions, confidence parameters, installations, omitted intervals or failure definitions.

The [method of mixtures](https://arxiv.org/abs/1810.08240) in Howard, Ramdas, McAuliffe and Sekhon, especially Lemma 2 and the continuous-time discussion, and their [time-uniform Chernoff bounds](https://arxiv.org/abs/1808.03204) informed this design. The rate grid, two-sided inversion and observation ledger are specific to Fabric1. Real data can violate constant-intensity, preemption and censoring assumptions. If a sensor fails specifically when the equipment fails, excluding the gap alone cannot fix the selection bias.

## Work locally and with agents

The [single-tool skill](../../src/skills/plan-repairs/SKILL.md) uses `plan_repairs` with `systems:read`. Quote the original study. Pin its `frq_` reference as expected for each rate request. Keep the same source, path and model. The layout for the public example is

```json
{"source":"inference","query":{"preset":"inference","show":"rate-layout","expected":"frq_d2e3a9a9d7f89efa8570e251547b89b90911b0e08ecd427ca5b980d8155cf80e"}}
```

Reduce the log locally using [clocks.mjs](../../integrations/fabric1/clocks.mjs). It creates `fabric1.clock-totals.v1`. In each window a group row holds operating, waiting, active and unknown **milliseconds**, followed by failures and completions. `fcl_` binds the log and `fce_` the totals. Validate the source, consent, request and references independently. A matching digest proves consistency with the pinned contents only.

Pass the approved totals as `query.clocks`. Use `coverage` of 0.9, 0.95 or 0.99. Keep actual event logs out of requests.

| View | Reply |
| --- | --- |
| rate-layout | Group sizes and zero-based offsets into the cause order |
| rate-review | Counts, exposure, limits, later gain and status |
| rate-estimates | Up to eight groups per page including interval and retained assumptions |
| rate-draft | Replacement rates by group ID with a candidate request reference after model and work checks |

To test the candidate, copy the returned rates into their groups without changing any other field. Resubmit the resulting specification with the candidate reference for a fresh quote. No call can promote a model or dispatch work. Only the declared observation format is accepted. Current Admetos span fields, request outcomes, account holds and delivery retries are insufficient to infer active work. This feature does not subscribe to a production telemetry stream.

The stable example takes 30,331 o200k_base tokens as compact JSON, 445 as totals and 267 for the compact reply. This excludes the message envelope, specification and tool descriptor. Derived metrics and digests can still be sensitive. Get approval for the disclosure.

## Reproduce

```sh
npx vitest run tests/unit/repair-rates.test.ts
python3 scripts/verify-rate-evidence.py --simulate
```

The [independent replay](../../scripts/verify-rate-evidence.py) integrates all cause states separately. It inverts the log mixture with SciPy and checks 4,032 interval endpoints. On the reference run the maximum relative discrepancy was below 2.3 × 10⁻¹². In 8,192 simulated studies with 12 clocks per study, 292 excluded at least one true rate across 64 paired before-and-after looks per clock. Simulations check implementation behavior under the model. They cannot establish coverage for an arbitrary customer history.
