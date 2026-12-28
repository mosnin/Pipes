# Outage budgets

[Try the example](https://docs.admetos.si/pipes/lab#/studio?example=inference&view=reliability&panel=repairs&report=outage) · [Model repairs](repairs.md) · [Agent skill](../../src/skills/plan-repairs/SKILL.md) · [Installation coverage](installation-coverage.md)

An average of 31 minutes down in eight hours can coexist with hours of downtime in a severe incident. Choose a system boundary, fix the repair plan and ask how often *total* downtime D exceeds a budget. Multiple interruptions spend the same budget. Downtime counts actual time in the failed condition, including interruptions that start and finish between reviews.

## Make a decision

Start in **Checks → Reliability → Repairs → Budgets**. The supplied example assumes every component works at the start. A shared identity outage can affect both sites. The planner sees all faults once per hour. Within each hour the crews follow the chosen priority, immediately serving a newly failed part if it ranks higher.

The study has synthetic rates, two sites and three replicas at each site. Keep the eight-hour horizon, the 35-minute budget, the 20% limit, the 95th percentile and degree eight. Choose **Test one more crew** for a paired comparison.

| Review rule | Mean down, min | Chance of more than 35 min | 95th percentile, min | Mean of worst 5%, min |
| --- | ---: | ---: | ---: | ---: |
| One crew, hourly | 31.23 | 25.06% | 170.05 | 239.95 |
| Two crews, hourly | 17.38 | 16.49% | 104.40 | 159.88 |
| Three crews, hourly | 15.25 | 14.66% | 94.04 | 147.13 |
| One crew, select once at start | 37.17 | 27.02% | 203.51 | 275.78 |

- The first staffed model meets the *mean* limit but exceeds the *risk* limit. In the shifts that cross the budget the mean downtime is 116.47 minutes. Over all shifts, expected excess beyond the 35 minutes is 20.42 minutes.
- In **By inspection**, the first reading above the risk limit is at hour seven. Every reading is for the policy selected for the whole shift. Ending a study early and choosing a new policy for that shorter horizon answers another question.
- To test a disrupted start, set both power supplies and one East replica to initially failed. Leave the others working. With one crew and hourly decisions, the chance of remaining down throughout the shift is 6.17%. The 95th percentile is the full 480 minutes. The chance of *more than* 480 minutes down is zero.
- **After inspection** minimizes mean loss over the supplied rankings. **Priority** also supports individual fixed rankings. A lower mean alone cannot establish a smaller tail. This panel evaluates policies. It does not optimize a chance constraint.

Keep the assumptions with the result. Check rates, duty periods, shared dependencies, travel and startup delays, observation quality and repair preemption before using the study in planning. Per-request probabilities cannot identify clock rates. A rate obtained during quiet operation may not apply during an incident.

## Definitions

Use minutes for thresholds and [0,1] probabilities in code. Let H be the horizon and S(t) = P(D > t). The area under S is the mean downtime. The value at zero excludes the atom at zero. The left limit at H gives the probability of missing the entire shift. S(H) is always zero.

For budget b, expected excess is the area from b to H. Mean when over budget is b plus that area divided by S(b). We suppress it when the lower probability estimate is zero. The q-quantile is the first t with S(t) ≤ 1 − q. Add the area from that quantile to H divided by 1 − q to obtain the mean of the worst fraction. This includes the needed part of a tie at the quantile. The mean of the worst fraction is often called expected shortfall.

The decision is **Within limit** when the upper probability estimate is at or below the requested limit. **Over limit** requires the lower estimate to exceed it. Otherwise the result is **Needs review**. Use full precision to decide. Formatted labels can coincide. Try a higher degree to reduce approximation error without changing the inspection schedule.

## How the distribution is computed

1. Use the [repair generator and inspection policy](repairs.md#calculation). Split mass by the selected priority at the beginning of each period. Hold that priority through all real and virtual transitions until the next review.
2. Uniformize the chain. Conditional on k clock ticks in one period, the ordered times are distributed as k sorted independent uniform draws. The k+1 gaps have a uniform Dirichlet law. If m gaps are down, the fraction spent down has the law of the mth order statistic. The extremes m=0 and m=k+1 give point masses at zero and one. Given the tick count the Markov transitions are independent of the gaps.
3. Track each ending state and count of down gaps. For a single review the mixture can be evaluated directly as binomial tails. For multiple periods keep a joint tail for each state and each completed one-period band of total downtime. Within a band use a Bernstein polynomial. At a new review the interval fraction shifts the old curve. An evaluation lands in the same band or the previous one. Use total mass below time zero and zero above the elapsed horizon.
4. Compute the shift weights by interleaving the k uniform tick positions with d independent uniform positions for the old degree-d basis. Condition on how many positions precede the evaluation threshold. Reflect the order statistic to handle the previous band. The [weight kernel](../../src/domain/studio/repairs/outage/bernstein.ts) elevates these contributions to a common degree. It checks that paired weights sum to one.
5. After each review, reduce to the selected degree on cosine-spaced points including both ends. Keep a continuous nonincreasing sequence of coefficients between zero and the joint state mass. Elevate the result back to the unreduced degree. For each ending state find the maximum absolute coefficient discrepancy over all positions and bands. Add those maxima to the prior error allowance.

### Interpretation of the error estimate

A Bernstein value is a convex average of its coefficients. A future observation policy depends on state and inspection, so the extra loss given that state is independent of the accumulated past loss. Averaging the shifted errors over that future law cannot increase their maximum per state. Summing over states and over substituted review curves bounds the accumulated projection error in exact arithmetic. This argument would need revision for an action depending directly on the time already spent down.

The count cutoff uses a geometric upper bound for the omitted Poisson mass. Renormalizing the retained counts changes probabilities by at most that omitted mass. Use a sum over reviews. The [report](../../src/domain/studio/repairs/outage/report.ts) adds a numerical allowance of 10⁻⁹. The [solver](../../src/domain/studio/repairs/outage/distribution.ts) checks mass, first change of service and area against a separate forecast. The **Checks** tab lists the differences.

The [Lean results](../../kernels/repairs/Outage.lean) establish the finite rational averaging, continuation, accumulation and acceptance rules under their stated premises. They do not certify floating point code. A numerical margin here excludes errors in rates, mission definition, model selection and observations. Use an independent review for consequential decisions.

## Agent calls

Grant `systems:read` with only `plan_repairs`. Use an installation supporting these views. Get a quote and a reviewed summary for the [model](repairs.md#use-with-agents). Retain the system version, path, exact specification and returned policy digest. For the unmodified public example, this requests a cost estimate.

```json
{
  "source": "inference",
  "query": {
    "preset": "inference",
    "show": "exposure-cost",
    "expected": "frp_e3cd735b03624b38d50e7d57b8a53fc2bf4054d97ec471c6808243b60c8c573e",
    "risk": {"budget": 35, "allowed": 0.2, "level": 0.95, "degree": 8}
  }
}
```

- Estimation runs the base planning step and checks its digest. The quote includes time steps, working array estimate, scalar work and `within`. Limits include 48 MiB of estimated curve arrays, 1.6 billion operations in the estimate, 32 retained ticks per period for several reviews and 144 for a single review. Budget changes reuse the same curve locally. Base [repair limits](repairs.md#calculation) still apply.
- If within limits, request `exposure` for a compact verdict with the numerical range. Use `rule` to name a fixed priority. Increasing the degree from 6 to 8, 10 or 12 affects approximation and cost. A one-period study uses its retained count as degree.
- `exposure-history` pages the previous readings using the same policy. `exposure-file` returns the final curve. The studio can export large files. Use the [offline calculator](../../integrations/fabric1/README.md#check-an-outage-budget-offline) for local thresholds and percentiles.
- The curve reference binds source, request, policy, rule, staffing and numbers. Verify against a separately reviewed reference. Check source, approval and expiration separately. The artifact has no authority to dispatch a crew or change a grant.

## Reproduction

From the repository root with project dependencies, NumPy, SciPy and Lean 4.37.1 available, run

```sh
npx vitest run tests/unit/outage-risk.test.ts
lean -DwarningAsError=true kernels/repairs/Outage.lean
python3 scripts/simulate-outages.py --samples 524288 > /tmp/fabric1-races.jsonl
python3 scripts/verify-outages.py --sampled /tmp/fabric1-races.jsonl --evidence /tmp/fabric1-checks.json
```

The [independent simulator](../../scripts/simulate-outages.py) advances individual exponential clocks on ten labelled parts. Four studies used 2,097,152 trajectories with 22,606,637 jumps. Across the sampled thresholds, the largest absolute probability discrepancy was below 0.00124. The [second check](../../scripts/verify-outages.py) applies sparse matrix exponentials to the 1,024-state chain after adding a complex diagonal reward. It compares Laplace and Fourier transforms of the predicted tail with those independent solutions. Across eight studies and 570 comparisons, every tested difference fell inside the numerical allowance for that frequency. Finite frequency tests sample a distribution. They are insufficient to establish uniform agreement at every threshold.

The [browser checks](../../tests/e2e/outage-risk.spec.ts) cover boundary values, invalid parameters, two staff levels, comparison, a changed file and returning to repair planning.

## Further reading

- [DasGupta, Finite Sample Theory of Order Statistics](https://www.stat.purdue.edu/~dasgupta/orderstats.pdf), theorem 6.6 on uniform spacings.
- [Sigman, Continuous-Time Markov Chains](https://www.columbia.edu/~ks20/stochastic-I/stochastic-I-CTMC.pdf) for holding times and Markov dynamics.
- [Dannenberg, Hahn and Kwiatkowska, Computing Cumulative Rewards Using Fast Adaptive Uniformisation](https://www.prismmodelchecker.org/papers/acmmcs-fau.pdf) for reward computation. The conditional spacing convolution, compression and staffing comparison here are Fabric1 implementations.
