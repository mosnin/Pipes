# Check an agent study in MLflow

[Try the recovery example](https://docs.admetos.si/pipes/lab#/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10) · [Plan a batch](batches.md) · [Review one study](README.md) · [Tracking connector](../../../connectors/mlflow/README.md)

## What a reviewer can answer

A service team can meet every individual deadline while a handoff across teams still has insufficient evidence. Test the scheduling decision and the cost of getting to it separately. There are three clocks.

| Question | Measurement | Interpretation |
| --- | --- | --- |
| How long did the call take for the operator? | `tool_time_ms` and operation spans with `recorded_ms` | Client elapsed times, including waits. Concurrent calls overlap. The sum is not end-to-end latency. |
| Can this policy meet its targets? | Pass counts, simulated p95 duration and modeled costs | Paired scheduling simulations on each path and in each condition. Outcomes depend on the model. |
| How long did the import take? | MLflow run and span timestamps | Time spent in the importer. Reconstructed spans cannot be substituted for production traces. |

Use Admetos monitoring and observed service outcomes for live operations. The study importer never changes a Fabric1 system, a release or a grant. It cannot authenticate that a packet came from a particular workspace.

## Reproduce a decision

1. Open **Evaluations → Study batch** and load the service recovery example. Keep all five rows. Set the service mix to 70, 20 and 10 percent and the shift to ten percentage points. Keep five calls, two concurrent studies and **Stop at reports**.
2. Run the checks. The four original definitions meet their own requirements. The parent is held on path 2. Expand **Timing and MLflow evidence** to see five successful reads, five assessments and 6,144 simulated path cases. Choose **Download MLflow evidence**.
3. Run the local arithmetic check below on the numeric file. A consistent packet can report an unsuccessful study. Check coverage and the decision before taking action.
4. If recording is authorized, import once into a private local experiment. Open **Assignment 1 → Source 1**. Inspect `proposed.bound`, `proposed.margin` and `proposed.path`. In a metric such as `slow.proposed.deadline`, step 2 is path 2. Use metric history to see every path. The list summary can show only the last step.
5. Compare the same request with a two-call limit. Three rows stay pending. The parent bound stays 88.94046 percent against 90 percent. The original ten comparisons stay reserved. A separate single-study retest uses different evidence. Do not treat it as superseding the held batch.

## Check from a terminal

Use Python 3.12 and a private working directory on Linux or macOS. From the repository root, enter `connectors/mlflow`. After extracting the [download](https://docs.admetos.si/pipes/fabric1-mlflow.zip), use the same `connectors/mlflow` directory. Prefer a fresh virtual environment and pin your deployment dependencies.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python import_studies.py examples/schedule-assembly.json --check
.venv/bin/python import_studies.py examples/schedule-partial.json --check
.venv/bin/python import_studies.py examples/schedule-retest.json --check
```

A signed-in operator can substitute a downloaded `fabric1-schedule-metrics.json`. The check needs SciPy and no tracker. The following separate commands write to a local SQLite database and serve it on loopback only.

```sh
.venv/bin/python import_studies.py examples/schedule-assembly.json --directory ./review --traces
.venv/bin/python import_studies.py examples/schedule-partial.json --directory ./review --traces
.venv/bin/python import_studies.py examples/schedule-retest.json --directory ./review --traces
.venv/bin/mlflow ui --backend-store-uri "sqlite:///$PWD/review/fabric1.db" --host 127.0.0.1
```

Use **Fabric1 scheduling studies**. Expand the run, then the assignments and their assessments. Runs without traces and runs with traces have separate replay identities. Identical normalized JSON and mode reuse a completed run in the same experiment. Timing is part of the record. A new observation can have a different identity. Import with one writer per experiment and file, especially when using a remote tracker.

| Included example | Calls | Assessments | Path cases | Remaining | Smallest latest margin |
| --- | ---: | ---: | ---: | ---: | ---: |
| `schedule-assembly.json` | 5 | 5 | 6,144 | 0 | −1.05954 pp |
| `schedule-partial.json` | 2 | 2 | 3,072 | 3 | −1.05954 pp |
| `schedule-retest.json` | 3 | 2 | 3,072 | 0 | +1.359 pp |

Margins at the root use percentage points. Each assessment stores a fractional margin. A case counts one path, one scenario and one paired draw. Cases can reuse underlying scenarios. This count is not an independent sample size. `latest_losses` and the minimum margin take the last available assessment per row. Use `status.*`, `failed_calls`, `with_evidence` and `assignments` together. Missing rows are never inferred to have passed.

## Use a small read grant

In the extracted agent kit, use the intended Admetos gateway or Fabric1 MCP endpoint. The client still applies the server grant. A request referencing a report needs only `get_evaluation` and `systems:read`. Review the planned actions before using a goal, an assembly or a version without a report. These can require writes.

```sh
umask 077
node client.mjs study-plan < request.json
node client.mjs study --capture < request.json > receipt.json
node client.mjs metrics < receipt.json > study.json
```

For a preassigned set of saved reports, use the same two-step export.

```sh
node client.mjs batch-plan < batch.json
node client.mjs batch 5 2 --capture < batch.json > receipt.json
node client.mjs metrics < receipt.json > study.json
```

`--capture` opts into a larger reply. Normal calls keep the smaller summary. `--brief` omits the evidence required for verification. The **metrics** command works offline, requires at least one successful assessment and accepts a receipt up to 8 MiB. The tracker accepts only the numeric projection up to 2,000,000 bytes. Neither file grants permission to retest or release. For a pause before any evidence, use the assignment checkpoint.

## What the numbers prove

The client verifies count conservation, policy equality, the condition mix, lower bounds, limiting path, tolerance and verdict before accepting a captured assessment. It checks that a confirmation tests the proposed policy. The Python importer independently obtains one-sided limits from the inverse beta function and exhausts whole shifts from 0 through 100. It also checks the method sequence, successful reads and attempt totals. Invalid input cannot select an experiment, invoke a tool or write to a tracker.

The packet records the outcome of the initial scheduling gate as one bit. The checker cannot establish the truth of this bit, the inputs to the simulation, the underlying raw observations, the accuracy of cost or timing data, or the independence of the trials. Keep the private result and original identifiers in the authorized workspace for replay. A positive trace assessment means the latest numerical schedule cleared the simulated threshold. An independent reviewer still owns the release decision.

## Numeric format

- `fabric1.schedule-metrics.v1` contains a batch flag, service mix, shift, comparison count, call cap, concurrency cap, peak concurrency, actual calls and rows in assignment order. Fixed enum values describe outcomes and verdicts. There is no arbitrary text field.
- Each step holds a method code (0 design, 1 compose, 2 evaluate, 3 read, 4 retest), a success bit and elapsed milliseconds. No attempt is recorded for a pending row.
- A reading contains trials per condition, target, verdict, the prior gate bit, settings for both schedules and two boundary vectors. A vector contains a one-based limiting path, lower bound, largest supported shift (−1 if the center fails), and three percentages giving a limiting mix.
- Each path has normal, slow and outage rows. A row starts with paired gains and losses. It then gives six measures for each policy, current before proposed. They are passes, misses by deadline, budget or other failure, p95 milliseconds and total cost in microdollars. Counts on each side sum to the trial count.
- The record omits prompts, goal text, path names, labels, record IDs, raw tool arguments, workspace references, keys and credentials. Arbitrary user text is never included. Numeric volumes and thresholds can still be confidential. Follow the applicable retention policy.

## Verification

From the repository root run `node scripts/scheduling-examples.mjs EMPTY_DIRECTORY` to generate new examples using the real simulator. Tool times vary. Run `npx vitest run tests/unit/study-tracking.test.ts` to check all remaining values. Inside the connector use `FABRIC1_MLFLOW_LOCAL=1 .venv/bin/python -B -m unittest discover` to replay all three examples through a temporary local tracker and verify 672 metric samples, 27 spans and eight assessments. The data come from simulated systems only.
