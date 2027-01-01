# Compare repair evidence in MLflow

[Try the comparison](https://docs.admetos.si/pipes/lab#/studio?example=inference&view=reliability&panel=repairs&report=tracking) · [Agent procedure](../../src/skills/plan-repairs/SKILL.md) · [Connector](../../connectors/mlflow/README.md#compare-repair-plans-and-hourly-rates)

## Decide what the comparison means

Keep the installation, failure tree, inspection schedule, starting conditions and hourly rates fixed when comparing staffing and priority. Choose a time budget, a tolerated breach probability and a percentile before examining the alternatives. A model with a lower mean can have more risk in the tail. The rule selected after inspection minimizes the expected minutes of downtime within the supplied family. It makes no promise about the worst cases.

1. Choose **Reliability → Repairs → Budgets → MLflow**. Start with the replicated service, one crew, 35 minutes, a 20% risk limit and the 95th percentile.
2. Choose **Test one more crew**. The common axis ends at 30%. The line in each bar is the risk limit. Case 1 is the reference. Its bar reaches 25.06%. Plan 2 reaches 16.49%. The numerical margins do not overlap.
3. Use **Set reference** on the second case. The change in breach probability is now +8.57 percentage points. Exclude cases that belong to a different decision. **Restore all** restores the other cases. Up to ten calculations are retained while this budget panel stays open.
4. Choose **Export comparison**. Keep the case order, model revision and reviewed curve references in a separate authorized record. No automatic upload occurs.

| Example | Mean lost | More than 35 min | 95th percentile | Average of worst 5% |
| --- | ---: | ---: | ---: | ---: |
| One crew | 31.23 min | 25.06% | 170.05 min | 239.95 min |
| Two crews | 17.38 min | 16.49% | 104.40 min | 159.88 min |

Two is the fewest crews among the **tested** cases within this limit. A decision also needs the cost of staffing, evidence that the rates still apply and an owner's judgment. See [outage risk](outage-risk.md) for the distribution, error terms and endpoint masses.

## Separate evidence for the clocks

In **Rate evidence → Files**, choose **Export metrics**. The two examples fit 60 days, then check a further 30 days. Both have the same fit. The later gain in nats is +128.89 for the stable example and −160.88 under changed conditions. The second score favors retaining the original rates. Inspect the exposures and assumptions before revising any system. [Rate evidence](repair-rates.md) gives the observation model.

The file contains group sizes, crew constraints, the baseline rates, a coverage choice, two duration windows, counts and combined time in each state. IDs, absolute timing, event times, installation names, private rules and model references remain with the reviewer. These aggregate data still warrant access control. A group with a single member can reveal the timing or number of its failures.

## Automate the arithmetic

Use the [agent kit](../../integrations/fabric1/README.md#compare-repair-evidence-in-mlflow) in a trusted Node process. For the replicated example, inspect this read-only `plan_repairs` request with the appropriate installation and the `systems:read` grant.

```json
{"source":"inference","query":{"preset":"inference","show":"summary"}}
```

1. Keep the source, boundary and reviewed policy digest. Call `exposure-cost` with that digest in `expected` and the decision thresholds in `risk`. If the quote fits the authorized computation budget, use `exposure-file`. Check each reference independently. Keep large files local.
2. Invoke `await outageMetrics(records, trustedCurveReferences, {budget:35, allowed:0.2, level:0.95})`. Place the reference first. The reviewed records must share a source digest, horizon, inspection count and state count. One crew count must identify one request and policy. Rule 0 means responsive. Other rules are numbered on first appearance. These checks cannot infer the contents of a private request from a digest. The caller must verify the common assumptions.
3. For rates use `await rateMetrics(totals, trustedRequest, originalGroups, coverage)` on the result of `tallyClocks`. Check the supplied baselines and ordering against the reviewed repair model. The receiver cannot reconstruct the model or private event sequence.
4. Use the compact result of the local check in the decision record. Only an independently authorized operation can write to a tracker. There is no change to the MCP grants and no execution through the connector.

## Record and verify

On Linux or macOS, use a private directory with Python 3.12 and a trusted source for the dependencies. From the connector folder run the following against the bundled synthetic cases.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python import_repairs.py examples/repairs-outage.json --check
.venv/bin/python import_repairs.py examples/repairs-stable.json --check
.venv/bin/python import_repairs.py examples/repairs-drift.json --check
.venv/bin/python import_repairs.py examples/repairs-outage.json
.venv/bin/python import_repairs.py examples/repairs-outage.json --audit
.venv/bin/mlflow ui --backend-store-uri sqlite:///.fabric1-mlflow/fabric1.db --host 127.0.0.1
```

A `fabric1.repair-metrics.v1` file has one of two shapes. Both require `external_action_authorized` to be false. Total input is capped at 256 KiB. The checker rejects unexpected keys, duplicates, out-of-range values and inconsistent totals. The default experiment is **Fabric1 repair studies**.

| Kind | Parent | Children | Independent calculation |
| --- | --- | --- | --- |
| `outage` | Horizon, states, inspections, risk limit, budget and counts by result | One run per curve, with relative changes, means, margins and endpoint probabilities | SciPy BPoly, direct integration and bracketed quantile roots. An atom at the horizon contributes to the integral. A shift cannot lose more time than its length. |
| `rates` | Timing, coverage, observation gaps and held-out score | One run per group with failure and repair rates, exposures, scores and findings | Log marginal likelihood on an independent log-rate grid bracket and root inversion. A zero-rate contradiction or unobserved exposure can make a score undefined. |

Use the `curve.exceedance` history to compare plans at 101 percentages of the shift. Step 100 means the shift length, with strictly zero chance of exceeding it. `curve.budget_min` gives time at each step. The separate `chance` metric uses the requested budget without rounding. Point differences subtract case 1. The conservative interval for the difference is [case lower − reference upper, case upper − reference lower]. The reference compared to itself has difference zero. These margins address numerical error only.

The checker writes no raw files or trace bodies. `--check` runs without importing the MLflow SDK. `--audit` rechecks a finished parent and its children against the supplied packet, including parameters, latest scalar readings and every curve step. It does not attest all metadata or every historical write to a scalar. A failed tree is ineligible for reuse. Duplicate complete parents or a missing child require investigation. Retain the numeric file and control read and write access to the directory. Use one writer per remote experiment. The file hash identifies parsed numeric inputs in the experiment. Equal inputs across installations may coincide and are not proof of two independent observations.

## Verification

- Reproduce the two curves and rate examples with `tests/unit/repair-tracking.test.ts`. The browser test checks reference selection, omitted cases, an exact endpoint and the files on four viewport widths.
- In the connector directory use `FABRIC1_MLFLOW_LOCAL=1 .venv/bin/python -B -m unittest discover`. Checks cover point masses, continuous curves up to degree 144, unknown exposures, input bounds, a changed history, a missing child, a failed import and replay through a temporary SQLite database.
- The connector targets [MLflow 3.19.0](https://github.com/mlflow/mlflow/tree/v3.19.0). It uses the [tracking client](https://mlflow.org/docs/latest/api_reference/python_api/mlflow.client.html) and [SciPy piecewise Bernstein functions](https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.BPoly.html). The system model remains in Fabric1.
