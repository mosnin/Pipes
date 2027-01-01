# Test a review rule before adopting it

[Open the review comparison](https://docs.admetos.si/pipes/lab#/systems?network=dispatch&view=cutoffs). A dispatch desk proposes the cheapest service. A second team estimates the minutes left before delivery. Their current rule accepts a forecast with a nonnegative margin. Would changing that one number improve the service?

Each test registers the alternatives before the first project. Fabric1 grades the actual proposals in private and stops replay at the earliest qualifying answer. The score uses the **released proposal**, never the text of the review. The whole registered test has to close before comparisons appear.

| Synthetic test | Cutoff in minutes | Correct cases | Wrong releases | Held | Unknown | Spend |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original 12 | 0 | 8 | 3 | 1 | 0 | $0.08142 |
| Same histories | −2 | 9 | 3 | 0 | 0 | $0.07434 |
| Same histories | 4 | 5–10 | 1 known | 1 known | 5 | $0.08142–$0.14160 |
| New 12, parent | 0 | 8 | 4 | 0 | 0 | $0.08850 |
| New 12, candidate | −2 | 7 | 5 | 0 | 0 | $0.07080 |

The original cutoff comparison is against the parent with the three-round limit fixed. The separate answer test on the same page compares the three-round system to its author alone. [The manual two-round example](feedback.md) changes both the limit and the cutoff.

- Choose −2. Cases 4 and 8 recover. Case 6 loses a correct answer. The rule uses two fewer rounds and saves $0.00708.
- Choose 4. Five trials stopped before the later rounds this rule would request. Their grades and charges are unknown. Each row links to the original project. The hatch shows an interval of possibilities under the fixed history.
- Return to −2. Choose **Draft and simulate**, then **Allow tests only**. Confirm 12 candidate projects. Compare 12 new shipments. The original version and the draft run the same new inputs. One fresh test uses 24 projects, including the parent. The result is a hold with two gains, three losses and $0.01770 less spend. Review any loss in **Regressions**. View the candidate for the latest comparison and remaining authorization.

The two frozen sets use [synthetic forecasts and separate arrivals](../../src/app/preview/dispatch-example.ts). They are public fixtures for exercising the interfaces. Workers see forecasts. The server uses the private grading key on signed tests. Do not use this example to estimate performance on live shipments.

## Contract

The candidate must be published or authorized for testing. It must expose a root [feedback system](feedback.md) with a whole-number gt, gte, lt or lte comparison. Choose its reviewed output. The grader can match text, labels, JSON or a number with absolute tolerance. Keep the current value out of the 1–12 alternate integers. A test permits up to 64 distinct input strings, 1–5 repetitions and 120 total projects. A paired baseline is optional for the initial study.

Use the [agent procedure](../../src/skills/compare-review-cutoffs/SKILL.md) over the feedback profile. An operator uses a separate grant for work leases.

1. Read `get_system` to check output, review rule and team IDs. Set `cutoffs` in `register_benchmark`. The server pins the field, order, original value, round cap, maximum candidate spend per trial and immutable version. A stable registration key cannot change alternatives or labels.
2. Approve the whole registered budget. Send `launch_trials` in batches of up to four. Keep the same slot range on retry.
3. Request `get_benchmark` with the benchmark ID. Read `cutoffs.columns` for the compact point layout. The `unknown` column counts trials. `correct` and `possible` bound cases with every repetition correct. A trial cannot rescue a failed repetition of the same case. Spend is in millionths of a US dollar and covers the candidate arm.
4. Send `cutoff` with the benchmark ID to page changed trials as `[slot,round,result]`. The slot is zero-based and the review round is one-based. Unknown means another unseen review is needed after that round. Follow `next` as `offset` until null. For all projects and per-round grades request `full` separately. The result excludes review text, numeric score histories, case inputs and reference answers.
5. Only `cutoffs.origin` permits a cutoff draft. Use `refine_system` with the benchmark ID alone. The server recomputes the decision, revises the enclosing gates and recipe and simulates the draft. It preserves both version IDs, nested team definitions, duties, budgets and original instructions. The simulation estimates schedule reliability.
6. After a person authorizes tests or publishes the draft, register new inputs with the parent as published baseline, the same reviewed output for both and the original grader and tolerance. Omit cutoffs. Check `review.signal` and the additional spend. Repeated normalized cases, losses and failures require review. A person controls publication. A hold is an advisory. It does not revoke an existing release.

The work graph links the test to the selected version, its parent and follow-up comparisons when these records fall within the current window.

## Evidence and limits

The [study](../../src/domain/cloud/cutoff-study.ts) verifies the observed rule at every visited round, charges, trial identities, termination state and grade. A canceled or invalid trial prevents a suggestion. Skipped work must have no score or charge. The new rule can use an earlier answer, withhold the final answer or request an unobserved next round. No missing answer earns definite credit. An unresolved trial has a lower spend equal to its visited prefix and an upper spend equal to its registered maximum.

At least eight normalized distinct inputs and no repeats are required for a suggestion. The candidate needs a strict increase in consistently correct cases and no increase in wrong releases, withheld answers or cost. It must have zero unresolved trials. Ties prefer fewer losses, fewer wrong answers, lower spend, least change, then the lower numeric cutoff. Costs are recorded trial charges. An improvement after choosing among alternatives is exploratory. Fresh tests flag exact normalized reuse. Near-duplicates, changed request IDs or a shared case source can still bias the result.

[Li and colleagues, section 4](https://arxiv.org/abs/1003.0146) explain replay under randomized logging. [Swaminathan and Joachims, section 4.3](https://arxiv.org/abs/1502.02362) explain why unsupported actions can make counterfactual learning unreliable. Fabric1 makes a narrower claim. Replaying a fixed prefix bounds what might happen under the new gate if all earlier work is unchanged. A live worker can respond differently. No randomized assignment, causal estimate or statistical confidence level attaches to the range. A paired test on new cases is separate.

## Reproduce

```sh
LEAN=lean node scripts/verify-cutoffs.mjs
npx vitest run tests/unit/cutoff-study.test.ts tests/unit/cloud-feedback.test.ts tests/unit/cloud-mcp.test.ts
npx playwright test tests/e2e/cutoffs.spec.ts
```

The [independent checker](../../scripts/verify-cutoffs.mjs) enumerated 1,048,560 complete histories across one to eight rounds, four ordered comparisons, three initial cutoffs, two scores and both possible proposal grades. On 5,242,800 readings, all 3,856,976 determined results matched the full execution. All 1,385,824 readings requiring more rounds remained unresolved. It also checked 25,000 repeated-case comparisons. This covers a finite score alphabet.

[Eight Lean results](../../kernels/feedback/Cutoff.lean) cover binary credit, exit and continuation, grade and spend bounds, ambiguity of an unseen grade and aggregation over repetitions and cases. The model takes the comparison outcome as input. It assumes nonnegative charges, a funded cap, a fixed prefix and the declared remaining length. Lean does not verify the TypeScript implementation, database or workers.
