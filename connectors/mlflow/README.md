# Track Fabric1 simulation evidence in MLflow

This optional Python connector takes the numeric file downloaded from **System studio → Checks → Evidence**. It works with [MLflow 3.19.0](https://github.com/mlflow/mlflow/tree/v3.19.0). No MLflow service or SDK is required to run the studio.

## Import locally

Use a separate environment and an access-controlled directory outside version control. The example assumes Python 3.12 and a download named `fabric1-evidence.json` in the working directory.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r connectors/mlflow/requirements.txt
.venv/bin/python connectors/mlflow/import_evidence.py fabric1-evidence.json --check
.venv/bin/python connectors/mlflow/import_evidence.py fabric1-evidence.json --directory ./study --traces
.venv/bin/mlflow ui --backend-store-uri "sqlite:///$PWD/study/fabric1.db" --host 127.0.0.1
```

Review the selected design, then expand the failed cases. Runs preserve hierarchy through MLflow parent tags. Candidate records carry version fingerprints and numbered controls. Child cases record scenario ordinals, solver samples, criteria, violations and declared reservation counts. With `--traces`, spans follow the containment tree. Their durations measure ingestion. They cannot substitute for execution telemetry. Code assessments are deterministic checks on imported numbers, independent of a language model. The source tag records simulation provenance.

Completed imports are looked up by packet digest and mode in the selected experiment. Re-importing identical bytes with the same mode returns the prior study. Use one writer per packet. Concurrent independent writers can race. Failed imports remain visible for diagnosis. The run-only and trace imports have separate identities.

## Review an event sequence

Use **States → Scenarios → Trace → Evidence** for the run on screen, including the half step when selected. For the complete comparison use **Checks → Experiment → Export evidence → Study**. A standalone replay has no formal verification verdict.

1. Inspect the parent metrics for reachable states, number of rules passed, controller status, order agreement and the largest change in event time. The reported confirmation is a tag. An unconfirmed screening run can finish successfully.
2. Select a case. The three metric histories `event.command`, `event.result` and `event.simulated_time` have matching integer step indices in attempted order. Several attempts may have the same simulated time. The result is 1 for fired, 0 for blocked and -1 for unavailable. The expectation uses -1 for observation without an assertion. The separate index maps each command number to an event in the numbered scenario.
3. Check the missed command and safety violation counts, then inspect numerical criteria and resources. The source for code assessments identifies the packet format. The importer recalculates misses and drift, checks case membership, verifies sample counts and matches the controller timing summary to the event histories. It cannot independently derive the model or prove that a reported safety violation count is correct.
4. Run `.venv/bin/python connectors/mlflow/test_import.py` to exercise the local parser. It needs only Pydantic. No tracking server is contacted by validation.

## Check both step sizes

A paired design study emits `fabric1.evidence.v3`. Use the same invocation as above. Each design and its corresponding half step use the same model and condition indices. Only the baseline and frozen selection appear in validation. A shared baseline and selection are stored once.

- The root records the pair count, drift and timing limits, regressions and unstable validation baselines.
- Candidate runs contain `design_pairs`, `pairs_passed` and `repeatable`. A repeatable failure may be useful evidence against a design.
- At each half step inspect `pair_passed`, `repeatable` and the available `relative_drift`, `same_sequence` and `event_shift` metrics. A missing event shift can indicate a command or outcome mismatch.
- The importer reconstructs the ranking from design pairs, then rechecks the baseline comparison at both resolutions. A third-step diagnostic run in Studio stays separate. Export a new study to compare a new protocol.

The accompanying examples include `regen.json`, a small paired comparison, and `hold.json`, which fails both drift and timing. A local MLflow 3.19 check of the first packet created one study, two variants, eight case runs and eight reconstructed traces. Repeating the import with the same flags returned the original study.

## Compare alternative architectures

Use **Checks → Architecture → Search designs → Evidence → Study** to export a `fabric1.evidence.v4` file. Installation costs and choices refer to a sealed numeric library. A zero choice keeps the installed component. A positive choice indexes the permitted alternatives at that position, starting at one. Private names, equations, operating labels and service credentials stay out of this packet.

- The parent carries `budget`, `positions`, `search_complete` and `frontier_size`. The design runs include the proposal method, ordinal rank, priority, cost, number of replacements, frontier membership and mission probability when supplied.
- Each trial retains capacity, targets and the corresponding time-step comparison. A candidate can appear on the frontier without any reserved run. Check the parent's confirmation tag and selected index before using it.
- The parser recounts affordable combinations, reconstitutes each rank, checks proposal parents and scope membership, and recomputes the screening choice, frontier and reserved comparison. It cannot reconstruct the original graph or its physics from these numeric summaries. Use the signed-in Fabric1 replay to re-evaluate the actual source.
- A partial study shows the best observed designs. It makes no claim about untested combinations. An installation cost is in the model's units and does not represent MLflow, compute or vendor spend.

## Check calibrated parameters

**Checks → Calibration → Fit parameters → Evidence → Study** exports `fabric1.evidence.v5`. The download includes readings, timestamps, predictions and tolerances. Protect the file. Run the example with `examples/cooling.json` from the connector archive.

- The study reports `signals`, `design_readings`, `reserved_readings` and `repeated_reserved_traces`. Every model run has an `admissible` flag based only on the design pairs. Losing models have no reserved scores apart from the original.
- Find `normalized_rmse`, `peak_residual`, `trace_readings` and `outside_tolerance` on each successful case. A half-step run also carries `signal_drift` relative to the provided tolerance. For example, 0.01 is one percent of the measurement tolerance.
- For each numbered channel, the case logs RMSE, mean absolute error, bias (observed minus predicted), peak magnitude, tolerance and out-of-tolerance count. These use the original units. Resolve ordinals through the separate private index. Raw observations and model names stay out of tracker metrics.
- Independent checks cover numeric shape, clocks, alignment, prediction drift, design-only ranking, validation regressions and exact repeated traces. A consistent packet cannot prove the origin of measurements or the correctness of the source. Use [Fabric1 calibration](../../docs/product/calibration.md) to inspect the residuals and reproduce the study.

## Data and trust

- A numerical export uses `fabric1.evidence.v1`. A scenario run or study adds a numeric protocol and event log in `fabric1.evidence.v2`. The parser rejects additional fields, non-finite values, invalid ordinals, inconsistent thresholds, invalid hierarchies and oversized inputs. Only numerical evidence, fixed labels, version hashes and structural counts are accepted. There is no model loader or code execution step.
- The optional `sampledForcing` flag records sampled step and pulse gates. The scenario `period` keeps the controller clock distinct from the solver step. The importer checks clock compatibility and logs `controller_period` on the parent run. These fields are optional for earlier exports.
- Keep the private lookup index separate. Even a numeric packet can disclose sensitive volumes, limits or organizational structure. Files are portable evidence and can be modified. Check an important claim against the authenticated original and a server replay.
- Telemetry is disabled by the importer. By default it opens a SQLite database in the specified directory. To use a remote service, an operator must deliberately supply `--remote` and a trusted HTTPS `MLFLOW_TRACKING_URI`. Configure authentication using the service's supported secret injection mechanism. Never embed credentials in a URL, packet, model or repository.
- Use least-privilege permissions, validation of server certificates and a retention policy. Run locally with synthetic evidence before transferring anything externally. MLflow tracking, Admetos execution telemetry and monitoring are separate integrations.
