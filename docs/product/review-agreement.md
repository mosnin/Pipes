# Compare related cases without counting variants as separate incidents

An expanded support router recognizes the word “charge”. It also sends questions about chargers to Billing. With one case per ticket, that change can look like progress. Grouping variations of the same incident changes the conclusion.

[Open Answer tests](https://docs.admetos.si/pipes/lab#/evaluations?view=answers) and choose **Try 96 routing trials**. The sample runs deterministic, fictional cases in this tab. Costs and timings are illustrative.

| Measure | Baseline | Candidate |
| --- | ---: | ---: |
| Correct trials | 24/48 | 40/48 |
| Cases correct on both repetitions | 12/24 | 20/24 |
| Reliable incident families | 12/13 | 9/13 |
| Holdout families | 8/8 | 5/8 |
| Balanced accuracy | 73.3% | 81.0% |
| Cohen’s κ | 0.269 | 0.639 |

The first twelve tickets describe the same double charge. The gain is one family. Four unrelated hardware questions regress. The paired test on the five changed families gives p = 0.375. The observed losses block the review even though the small study cannot establish a population effect. Open **Cases → Regressions** to read those project histories.

## Plan the comparison

1. Choose a published, read-only baseline. Publish the candidate or obtain a limited test authorization. Use cases that were kept out of tuning. Exclude secrets and any content the worker cannot process.
2. In **New answer test**, select two versions and their output tasks. Choose a grading rule. Enable **Compare case families**. Rule searches and review cutoff searches require separate studies.
3. Predeclare a stable private family key, up to 80 characters. Assign the same key to related tasks, such as translations, repeated incidents or variants of one source document. Use unrelated synthetic keys for independent cases. Normalized equivalent inputs cannot cross families. Human review is still needed to recognize paraphrases.
4. Choose **As registered** or **Independently reviewed**. The second is a declaration by the registrant. Preserve the separate evidence for who reviewed the references. A registration cannot prove that a person checked them.
5. Set the minimum percentage before seeing outcomes. The review criterion applies it to the lower 95% Wilson bound for the candidate’s held-out families. A perfect score can fall short at small sample sizes. Use at least two development and six holdout families. The total includes both versions and all repetitions, up to 120 projects, 64 cases and five repetitions. For two versions and two repetitions the practical limit is 30 cases.
6. Register and check the project limit and spending ceiling. Launching is a separate action. Workers process the case input. Reference answers and family keys remain in the private register on the server. In the browser sample all state is local and inspectable.

The JSON importer accepts either simple pairs or a family on every row. Use **Import cases** to replace the current rows with a JSON array up to 220 KB. This abbreviated example illustrates grouping. It has too few families for a review.

```json
[
  {"input":"I see a duplicate charge","expected":"Billing","family":"order-dispute"},
  {"input":"My card was charged twice","expected":"Billing","family":"order-dispute"},
  {"input":"My charger is missing","expected":"Support","family":"missing-accessory"}
]
```

## Understand the evidence

The split uses the normalized family key alone, with a fixed deterministic bucket. It preserves membership when cases are reordered or added. Family keys are normalized with NFKC, lowercase, trim and whitespace folding. The split is reproducible and can be inspected. It provides no secrecy. Keep the mapping stable and avoid repeatedly selecting changes on the same holdout.

- **Trial accuracy** counts all completed, failed and canceled attempts. Failed or canceled attempts miss. A case is reliable only if every repetition passes. A family is reliable only if every related case is reliable. Larger groups face more opportunities for failure.
- **Mean family accuracy** averages each family’s proportion of correct trials, giving each family equal weight. It distinguishes a single failure from a whole family of failures.
- **Balanced accuracy** is mean recall over the reference classes present in that view. **Cohen’s κ** adjusts for expected agreement from the marginal class frequencies. Both are trial-level diagnostics for labels and routes. Failures and outputs outside the registered vocabulary are separate non-reference categories. Kappa is undefined when chance agreement is one.
- **Case sensitivity** removes one entire family at a time, then recomputes the difference in reliable case proportions. The example spans −33.3 to +39.1 percentage points. The paired standard error is 35.4 points when residuals are grouped by incident, versus 15.5 points under independent sampling. The estimates are fragile with few or unequal groups. The removal range is not a confidence interval.
- **Family comparison** uses a two-sided exact sign test on the discordant family pairs. Both versions must have the same cases and repetitions. The Wilson interval and sign test rely on independent families. The holdout alone supplies the minimum and gain tests. Any observed case loss, failed project, or detected parent overlap blocks review. Both splits must be present. Read the full reason before acting.

A passing comparison invites review. It does not publish a candidate, change traffic, or authorize external work. Check operating cost and p95 latency, review failures separately and test on fresh families after revisions.

## Work with agents

Load [check-review-agreement](../../src/skills/check-review-agreement/SKILL.md). The complete four-tool task uses `get_system`, `register_benchmark`, `launch_trials` and `get_benchmark`. Separate the register, dispatcher and worker where possible. Scope a results reader to `get_benchmark` with `systems:read` and `runs:read`. Its discovery list measured 200 o200k_base tokens on this checkout. The four descriptions measured 1,424 tokens. Client context, calls, responses and worker consumption are additional.

Pass `agreement` with `reference` and integer `minimum` to `register_benchmark` along with a `family` on every case, the baseline and a stable key. On retry reuse the same registration key and the approved launch slot ranges. Each launch takes 1–4 projects. Use `get_benchmark` with just the benchmark for progress. After completion choose one reading.

| Request field | Result |
| --- | --- |
| `split: "summary"` | Decision, counts, lower bound and paired p-value |
| `split: "holdout"` | The held-out comparison, or null when empty |
| `split: "development"` | The development comparison, or null when empty |
| `split: "all"` | Combined results |
| `full: true` | Detailed report including trial slots |

Use one selector at a time. A split request rejects pagination, full results and cutoff arguments. Use the Admetos aliases only after confirming installation and grants in the target workspace.

## Track a result

Select **Export aggregates**. Only the aggregate document works with [the local MLflow importer](../../connectors/mlflow/README.md#compare-case-families). The full answer report can include project IDs. Restrict both files. Summary values can disclose outcomes in very small groups.

## Reproduce the checks

```sh
python3 -B scripts/verify-agreement.py --studies 4096
```

With the [MLflow dependencies](../../connectors/mlflow/requirements.txt), add `--connector`. The test regenerates synthetic case labels, clusters, predictions, failed runs, costs and timings. A separate Python implementation checks the counts, cross-family residual covariance, influence range, class statistics and exact paired probability. The default seed 118 produced 271,790 simulated project outcomes. This is arithmetic validation on synthetic data.

## Sources

- [Miller, Adding Error Bars to Evals, §2.2](https://arxiv.org/abs/2411.00640) motivates pairing observations and accounting for shared source material.
- [Grouped cross-validation](https://scikit-learn.org/stable/modules/cross_validation.html#cross-validation-iterators-for-grouped-data) discusses keeping dependent samples together. Fabric1 uses a fixed two-way family bucket.
- [MLflow’s scorer-alignment work](https://github.com/mlflow/mlflow/commit/e9e44f4835e3f648354723cfba41d34cd21af862) informed the separation of reference gathering, agreement checks and held-out comparisons. Fabric1’s local connector uses MLflow 3.19.0 tracking APIs. It does not install experimental scorer code.
