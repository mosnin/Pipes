# When a route is worth a second call

A decision with overlapping labels can send the entire project down the wrong path. Start with one call. Test the same entry decision repeatedly and compare the corrected mistakes with the extra cost of asking again. A vote can reinforce a shared mistake.

[Try the sample in Evaluations](https://docs.admetos.si/pipes/lab#/evaluations?view=answers) and select **Try 60 simulated decisions**. Local rules route twelve invented tickets five times each. Open **Selection** and **Held out** to see the cases separately. On the six held-out cases, the first answer gets three right. The proposed two-of-three rule gets six right in fifteen calls. The six single calls cost $0.0054 in the fixture. The panel costs $0.0135. Those are example prices for the decision alone.

## Define what a vote means

A read-only agent can choose exactly one of the [declared routes](routing.md). Set `voteLimit` to 3 or 5 for a strict majority. Omit it for one answer. A worker returns one label and supporting evidence per successful lease.

- Two matching votes out of three, or three out of five, decide the route. The evidence from the decisive receipt goes to downstream tasks.
- Stop when a majority is impossible. Four distinct answers in a five-call panel already make that clear. The project fails with `no_majority` and no branch gets selected. Review the disagreement before trying again.
- Each successful vote uses a separate attempt and incurs its measured cost. The next lease omits earlier choices. Failed calls share the ordinary retry allowance. Repeated transport requests must reuse the same receipt key. Late attempts cannot change the tally.
- The queue can send more than one lease to the same authorized worker. Votes measure repeated sampling. They do not prove that different people or independent providers participated. Use a human approval step when the decision needs one.

A simulation charges for all allowed votes and models execution failures separately. It assumes an agreed label on each forced path. It cannot estimate how often real workers will be wrong or fail to agree. Check observed splits, precision, per-case correctness and spend with **Answer tests**.

## Let an agent propose a change

1. Freeze a read-only version with an entry decision, no upstream inputs to that step, and one call per decision. Register a route test with at least 12 distinct cases and 3 to 5 repetitions. Use 5 to evaluate both panel sizes. Mix traffic types before registration. Keep the full run within 120 projects.
2. Launch the registered ranges, up to four projects at a time. Each candidate project must complete with a single recorded decision and no retry on that step. A missing price record, partial result or repeated normalized input blocks the proposal. Unknown token counts remain unmetered.
3. Call `get_benchmark`. Odd-numbered cases select a rule. A rule must correct at least one first-call error with no lost case or split. Rank eligible rules by correct cases, then fewer calls, then smaller size. Even-numbered cases test that one frozen rule once. If it fails the same criteria, keep one call. Never select another size from the confirmation data.
4. When `voting.origin` exists, call `refine_system` with just the benchmark ID. The server recomputes the choice, pins the parent, retains all other tasks and runs a separate 256-trial scheduling evaluation. Retrying returns the same proposal. Agents need explicit `systems:design`, `systems:read` and `runs:read`. A reviewer controls publication.
5. With a published parent, choose **Allow tests only** for the exact reviewed version and set a project cap. You can also choose **Compare fresh cases** on a published candidate. For MCP, register the voting version as candidate, its parent as baseline, the original task as both outputs and `route` as grader. Use independently labeled requests from the target population. Review both spending ceilings before launching.

The report compares normalized input text with the source test, including its selection and confirmation groups. It counts overlap and duplicates after Unicode NFKC normalization, lowercasing and combining whitespace. The server returns counts. It keeps expected labels private. This check cannot detect paraphrases or training data contamination.

| Signal in `get_benchmark.review` | Decision |
| --- | --- |
| `overlap` | Debug the behavior and repeat with new cases. |
| `pending` | Wait for all paired observations before interpreting quality. |
| `hold` | Investigate regressions or execution failures in either arm. |
| `inconclusive` | The test did not establish improvement. Avoid spending more without a reason. |
| `improved` | No losses or failed runs and an exact two-sided paired sign test below 0.05. Review cost, P95, splits and exposure before rolling out. |

A case passes only when every repetition is correct. Each case contributes at most one change. The test assumes independent representative cases. Repeated looks at new test sets or cherry-picking subgroups can produce misleading evidence. No signal publishes a version or expands a grant.

## Stress test

Run `node scripts/replay-votes.mjs` and compare with the [recorded JSON](review/vote-study.json). Seed 20261226 fixes the synthetic inputs. Each condition draws 512 groups of 24 cases with five samples each. Only proposed rules get a further 256 independent cases per group. Accuracy below is conditional on those proposals. A split counts as incorrect. Calls include early stops. No provider or customer data entered this study.

| Scenario | Proposals | Worse groups | Fresh cases | First correct | Panel correct | Calls per case | Splits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Independent, 70% correct | 25 | 0 | 6,400 | 70.81% | 80.02% | 2.82 | 624 |
| 75% of cases repeat the first answer | 64 | 1 | 16,384 | 70.25% | 73.00% | 2.59 | 424 |
| Every sample repeats the first answer | 0 | — | — | — | — | — | — |
| Independent, 95% correct | 107 | 0 | 27,392 | 94.86% | 99.37% | 2.30 | 83 |
| Accuracy falls from 80% to 35% | 243 | 241 | 62,208 | 35.22% | 25.62% | 3.32 | 0 |

In the first four conditions, wrong answers split uniformly across two alternatives. The last condition has one wrong alternative. Of 243 proposed panels from that condition, 241 scored worse when the distribution changed. Even a proposal that passes both checks can be more expensive and less accurate on new traffic. Keep the parent available, watch the distribution of routes and repeat the comparison after a material change.

## Research

[Self-Consistency](https://arxiv.org/abs/2203.11171) motivates aggregating independent samples. [Adaptive Consistency](https://arxiv.org/abs/2305.11860) studies how to stop early. Fabric1 uses an exact bound on the votes remaining in a fixed panel. [FrugalGPT](https://arxiv.org/abs/2305.05176) motivates evaluating quality against actual costs. This implementation evaluates a fixed decision policy and leaves model selection to the configured worker. See [the design evidence](evidence.md) for related work.
