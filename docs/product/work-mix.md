# Compare delivery across changing work mixes

[Open the lab](https://docs.admetos.si/pipes/lab#/evaluations?view=mix) · [Guide](https://docs.admetos.si/pipes/work-mix) · [Agent skill](../../src/skills/audit-work-mix/SKILL.md)

Choose **Evaluations → Work mix**. Compare the same two populations under several assumptions about which work arrives. Start by choosing your admission rule, group definitions, common observation horizon, reference mix, gain target and maximum change in shares. Keep the original choices with the review. Use fresh observations if you selected them after seeing outcomes.

## Read the three examples

1. **Agent fleet** delivers 119 of 200 starts before and 130 of 200 after. The observed gain is 5.5 percentage points. At the earlier shares, Intake, Research and Escalation have weights 50%, 30% and 20%. Delivery changes by +20, +2.5 and −20 points respectively. The shared mix gives +6.75 points. Differences in mix account for the remaining −1.25 points.
2. **Reversal** uses the example from Question Pro’s measurement guide. Simple work declines from 40/50 to 60/80. Complex work declines from 20/50 to 6/20. Overall delivery rises from 60% to 66%. At equal shares it falls from 60% to 52.5%. Every common mix yields a decline between 5 and 10 points.
3. **Missing group** has three earlier and six later open starts. Schedule has no later starts. The observed change lies between +1 and +10 points. Holding the earlier mix gives −9.881 to +13.2143 points. The sign remains unresolved. Removing Schedule would change the question.

Try **Test 4.38% shift** in Agent fleet. Move 4.38% of all starts from Intake to Escalation. The low endpoint is 6.75 − 40 × 0.0438 = 4.998 points. At 4.37% it is 5.002 points. A gain target of 5 points holds at 4.37%. It becomes uncertain at the next basis point. The exact equality boundary lies at 4.375%. Equality meets the target.

The band represents the possible change at each shift limit. The horizontal line marks the target. Select **Lower** or **Upper** to see one mix attaining that endpoint. A transfer moves a share of all starts. Several allocations may attain a bound. A flat section can leave some of the allowed shift unused.

## Use your own evidence

In a connected workspace, open a loop’s activation follow-up and choose **Test another mix**. It uses the trigger breakdown already returned for the selected activation. Each side needs a full admission window of the same size, between 5 and 100 starts. These windows have fixed membership. Recheck when open work settles or a correction changes delivery. Confirm equal follow-up time independently. The two windows can cover different elapsed times.

For an authorized agent, check that the installation offers `measure_loop`. Use `systems:read` and `runs:read` for the approved records. Request `{loopId, activationId, view:"triggers"}` once. Use the structured result and the expected activation ID, obtained independently. In the [agent kit](https://docs.admetos.si/pipes/fabric1-agent-kit.zip) run the comparison locally.

```js
import {activationCounts, caseMix, mixReview, readMixReview} from "./work-mix.mjs"

const input = activationCounts(result, expectedActivationId)
const options = {reference:"before", targetBP:500, shiftBP:1000}
const comparison = caseMix(input, options)
const review = mixReview(input, options)
readMixReview(review)
```

The adapter checks identity, phase, unique trigger groups, counts by outcome and both window sizes. It excludes labels, IDs, exception records, cost and timestamps. Keep a private mapping of row order and evidence source. Summarize the sizes, target, shift limit, unsupported share, open counts, verdict, attaining moves and relevant decision threshold. No write, project, retry, rollout or grant follows from a verdict.

For other domains choose **Edit starts** or **Load file**. A counts file uses one row per stable group. Each triple contains starts, delivered starts and open starts, in that order.

```json
{"format":"fabric1.admissions.v1","groups":[
  {"before":[50,40,0],"after":[80,60,0]},
  {"before":[50,20,0],"after":[20,6,0]}
]}
```

- Count a start exactly once. Delivered means completed without correction. Include failures, cancellations and corrections among starts. Open work may still deliver or miss. Check how retries, late corrections and eligibility are counted.
- Each count is a whole number between 0 and 10 million. Delivered plus open cannot exceed starts. Supply 1 to 100 groups with positive starts somewhere in each group and each period. Unequal period totals are valid for local files.
- Choose earlier starts, later starts, pooled starts, equal shares or custom weights. Custom weights are whole numbers in the same range with positive sum. A zero reference share can still receive starts when a shift is allowed. A missing observation can therefore matter even if its reference share is zero.
- Use whole basis points. A gain of 500 basis points is 5 percentage points. The shift ranges from 0 to 10,000 basis points. The gain target can also be negative. Returned rates and changes are proportions. All row indices start at zero.
- **Save review** records numeric counts, settings, conclusions and attaining scenarios. **Load file** recomputes every reviewed value. A consistent file cannot establish who collected the counts or whether the source is trustworthy. The browser accepts JSON up to 192 KiB. Keep small cells and potentially identifying combinations private.

## What the calculation guarantees

For a group with starts n, deliveries d and open work u, use the interval [d/n, (d+u)/n]. When n is zero use [0,1]. A change ranges from the later low minus the earlier high to the later high minus the earlier low. The raw change uses each period’s actual shares. The fixed change uses the same reference shares on both sides.

Mix contribution is raw minus fixed under a single assignment of the unknown outcomes. Combine each rate’s coefficients first. Subtracting separately bounded ranges would allow the same open start to receive two different outcomes. For equal period sizes, pooled weights give the symmetric rate decomposition.

The shift is the total variation distance between a proposed mix and the reference, half the sum of absolute share differences. The calculation varies one common mix within this budget. It does not vary earlier and later shares independently. Shares are continuous. They need not be realizable as a particular next batch of whole starts.

For the low endpoint, move mass from the highest group changes to a minimum until the budget is exhausted or only ties remain. Reverse the order for the high endpoint. The chart uses exact breakpoints at the cumulative donor masses. `firstMissBP` and `firstHitBP` give the first whole basis point where a miss or hit is possible. Zero means possible at the reference. Null means impossible at every mix. The verdict is unresolved if both are possible at the requested limit.

Ordering and threshold comparisons use integers. For each endpoint the module checks mass, distance, feasibility and equality against a dual upper bound on improvement. If a donor has possible gain g per unit, reference weight w and the marginal price is p, its bound above price is w times max(g − p, 0). Sum these terms and add price times budget. The Lean kernel proves the bound and the optimality of a feasible witness attaining it for matching inputs. It does not verify the parser, source evidence, browser or JavaScript implementation.

These are descriptive bounds for the supplied counts. They assume unrestricted unknown outcomes within each group and no dependence constraints between groups. They provide no confidence level, forecast, transport guarantee or causal estimate. Check changes within groups, drift, delayed corrections, execution policy and selection. Use independent evidence for confirmation.

## Reproduce

From the repository root, use Node 22+, Lean 4.37.1 and Python with NumPy and SciPy. The independent checker solves linear programs over synthetic inputs and uses exact fractions to check the first hit and miss decisions.

```sh
npx vitest run tests/unit/work-mix.test.ts
lean -DwarningAsError=true kernels/evals/WorkMix.lean
python scripts/verify-work-mix.py
```

- [Implementation](../../integrations/fabric1/work-mix.mjs) and [proof](../../kernels/evals/WorkMix.lean)
- Evelyn Kitagawa, [Components of a Difference Between Two Rates](https://doi.org/10.1080/01621459.1955.10501299), 1955
- Charalambous and colleagues, [Extremum Problems with Total Variation Distance and their Applications](https://arxiv.org/abs/1301.4763), finite alphabet extremizers. Their distance convention uses twice the shift displayed here.
