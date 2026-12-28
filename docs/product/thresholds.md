# When a field can replace a model call

A reviewer may recognize that a classifier follows a simple policy. Fabric1 can test several fixed thresholds, pick one on a subset of labeled examples and check it on the rest. If the rule disagrees with recent decisions, inspect the actual projects before switching. A policy owner still needs to verify the units, the boundary, exceptions to the policy and how to handle missing values.

## Try an invoice queue

1. In [Answer tests](https://docs.admetos.si/pipes/lab#/evaluations?view=answers), click **Try 24 invoice decisions**. A simulated agent requests manual review at $1,100. The labels require review at $1,000. Amounts are whole dollars. No payment is initiated.
2. Compare three cutoffs. Only **amount ≥ 1000** gets all twelve selection cases right. On twelve held-out cases, the rule matches all twelve labels. The simulated agent matches eleven. The 95% Wilson interval for the rule is 75.8% to 100%, conditional on an independent sample. The example uses synthetic data.
3. Click **Draft and test rule**. The resulting version has one local comparison in place of the entry agent. Its parent, downstream instructions, permissions and approvals are unchanged. A simulation checks the schedule on 256 cases. Simulations cannot establish decision quality.
4. Click **Simulate 10 parent projects**. Seven routes stay the same. Two requests would go to a different queue. One would stop because the amount is missing. Follow the project links and review these decisions. This button only exists in the sample. It creates ten simulated parent projects in the tab.
5. Choose **Allow tests only** to cap the review. Compare fresh labeled requests against the published parent. The test checks previously observed amounts even when request IDs change. Keep the parent if the policy has exceptions or the comparison is inconclusive.

## Agent contract

Use `get_system` with full detail. Confirm that the task is an entry agent with exactly two routes, no skills, no vote and no upstream tasks. Every dependent that references the decision must include it in `waitOnly` as well as `needs`. In the editor, expand **Input sharing** and clear the decision only when the downstream work needs no explanation. A rule may replace the label choice. It cannot reproduce an agent's evidence.

Register a route test, with one read-only candidate, no baseline, one to five repetitions and 16 to 64 distinct cases. Stay within 120 total projects. Include the following argument in `register_benchmark`.

```json
{
  "thresholds": { "field": "amount", "op": "gte", "values": [800, 1000, 1200] }
}
```

Use 1 to 12 distinct safe integers, one fixed field path and one of `gte`, `gt`, `lte`, `lt`. A match takes the first declared route. Every input must be valid JSON with a distinct whole number at the field. The server rejects duplicate keys, unsafe integers and type mismatches. The field name and registered candidates are visible to readers of the test. A private input can never introduce a new cutoff.

- The server sorts by field value. Odd positions select one rule. Even positions check it once. Each half needs at least three labels per route. All repetitions of a case stay together.
- Use `launch_trials` in batches of four. Each project must complete with one attempt for this decision and a charge record. The agent passes a case only when all repetitions match. A single missing task receipt prevents a proposal. Missing token totals remain unmetered.
- Read `get_benchmark`. Ambiguity, a missed selection case or any confirmation error keeps the existing agent. The confirmation table includes the one selected rule. Decision charges and token totals include the original decision across all cases. Other tasks and later branch costs may change.
- Only when `threshold.origin` exists, call `refine_system` with the benchmark ID. Fabric1 recomputes the choice and returns a draft and a simulation. An agent needs explicit `systems:read`, `runs:read` and `systems:design`. No test or release rights transfer.
- Run `measure_system` with the **draft** version ID and `shadow: true`. This checks up to ten most recently updated closed parent projects. It excludes all answer tests. The scoped agent needs explicit `runs:read` and `systems:read`. A single read transaction on Convex applies the rule inside the database. Only counts, relevant charges, exception reasons, route labels and project references leave that query. No prompts or results are copied. No second execution occurs.
- `changed` means the proposed route differs. `stopped` counts invalid or missing fields. `accepted` counts affected projects a reviewer accepted. `newer` counts comparable projects started after the draft was created. The service skips canceled and unresolved decisions. `more` indicates older records. Request limit 10 to see every affected project in this window. A matching route can still be wrong.
- Use a [fresh, paired comparison](voting.md) for output quality. Supply the parent as the baseline and both output IDs from `threshold.origin.task`. Assess total cost and latency on the new path. Human approval remains separate from development evidence.

## Stress test

Run `node scripts/replay-thresholds.mjs` to reproduce [the measurements](review/thresholds.json). Each condition has 512 cohorts of 24 synthetic invoices. The test covers 24 equal-width amount bands. Each qualifying proposal then sees 256 simulated requests. The comparison agent is modeled at 96% accuracy, with access to current exceptions and input context. A stop counts as a miss. These assumptions isolate the risks of hard coding a policy. They are not estimates of production quality.

| Condition | Drafts out of 512 | Drafts worse on future traffic | Future rule accuracy |
| --- | ---: | ---: | ---: |
| Stable policy | 512 | 0 | 100% |
| Correct boundary absent | 0 | 0 | No draft |
| Ambiguous cutoffs | 0 | 0 | No draft |
| Exceptions in 2% of requests | 332 | 25 | 97.96% |
| Exceptions in 10% of requests | 53 | 53 | 89.32% |
| Policy boundary changed after testing | 512 | 501 | 91.68% |
| Missing field in 8% of future requests | 512 | 498 | 92.00% |

In the changed-policy condition, 10,424 future requests lost a previously correct decision. An ordinary schedule simulation would not reveal that loss. Monitor the queue and rerun independent, labeled comparisons when either the policy or the input format changes.

[RouteLLM](https://arxiv.org/abs/2406.18665) studies a learned router between models and the cost of quality targets. Here the candidates are explicit business rules. [Dwork et al.](https://arxiv.org/abs/1506.02629) explain why repeated adaptive reuse of a holdout can bias conclusions. This split protects one selection within one registered experiment. It does not prevent an author from overfitting across experiments.
