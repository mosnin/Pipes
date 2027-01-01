# Track Fabric1 simulation evidence in MLflow

This optional Python connector takes the numeric file downloaded from **System studio → Checks → Evidence**. It works with [MLflow 3.19.0](https://github.com/mlflow/mlflow/tree/v3.19.0). No MLflow service or SDK is required to run the studio.

## Connection effects

Start from **System studio → Library**. Convert a component with another clock, or turn on **Review all insertions** for a component in the same unit. Choose the public signals to test. Under **Connection effects** select one measurement and download **MLflow metrics**. An agent can request the same `packet` from `inspect_assembly` with `structure.clock.show` set to `tracking`, the reviewed `request`, its `expected` value and a zero-based `measure` from the first 64 measurements.

From this directory, start with either included packet.

```sh
python import_connections.py examples/connection-cases.json --check
python import_connections.py examples/connection-cases.json --directory ./private-review
python import_connections.py examples/connection-cases.json --directory ./private-review --audit
python import_connections.py examples/connection-temperature.json --check
```

In these two files the first bit returns the temperature rise to the scheduler. The second sends its heat load back to the radiator. The pair reduces throughput by about 2,629.53 cases beyond their separate effects. Enabling both raises peak temperature by about 1.84 K relative to the default standalone component on the same grid. This is a hypothetical model of a queue and a heat exchanger.

The strict 32 KiB packet contains positions, numeric readings, check counts and calculated effects. Keep the separate model review in an authorized workspace to recover the signal names and units. Do not publish private measurements. A packet has no system names, execution authority, raw traces, model IDs or connection credentials. Two different sources with identical numeric packets share one record. A match verifies arithmetic and tracking consistency only. Reproduce the study from the two models to confirm provenance.

Each row of `main.runs` corresponds to the binary mask given by its position, starting at zero. The least significant bit selects signal A. The columns are value, passed checks, total checks, negative stock count and resource shortage count. `half` records the same cases at half the time step when available. The importer checks all rows and reconstructs individual effects, order-averaged shares and pair effects using exact rational sums over every possible order (at most 720). Failures remain in the comparison. Missing, nonfinite or inconsistent effects stop the import. An absent half-step comparison remains absent.

The local MLflow parent contains the measured change, pair effects, counts and history by mask. Each child contains the signal's effect alone, its average share and its effect when added last. Check `held_sets`, `changed_verdicts` and `max_drift` before comparing changes. Shares give one allocation. Single effects plus pair terms give another. Adding both double counts the change. A matching reimport audits finished runs, parameters, metrics and ordered histories under a local file lock. The connector uses the private SQLite directory even when a tracking URI is present.

## Compare measurement panels

A sensor that happens to detect one overload can still miss another one. Use one target start and keep the passing family, prices and error assumptions fixed while comparing panels. The importer accepts only a `fabric1.measurement-proof.v1` numeric ledger. It rejects a studio export containing the system names and configuration.

1. For a saved joint capacity study run the command below from a reviewed Pipes checkout. It replays the simulation, reconstructs the numerical circuit and checks it with Lean 4 before printing a ledger. Choose a new output file and protect the ledger as study data.
2. For an agent study request `panel_proof` for the digest and `panel_ledger` for the structured packet. Pin the source, study and digest. Verify the packet locally before tracking it. The ledger path checks the supplied circuit and skips simulation.
3. Use a separate, access-controlled tracking directory and the Python environment described below. Run the importer from the connector folder.

```sh
# From the checkout, use one of the following input paths
node scripts/check-measurements.mjs --emit-ledger saved-study.json > panel.json
node scripts/check-measurements.mjs received-ledger.json "$SOURCE_SHA256"

# From connectors/mlflow, try both included ledgers
python import_measurements.py examples/measurement-panel.json --check
python import_measurements.py examples/measurement-panel.json
python import_measurements.py examples/measurement-overlap.json
python import_measurements.py examples/measurement-panel.json --audit
```

The Python checker recomputes counts in the circuit. It independently checks the selected price, the surviving cases after each removal, all necessary sets and the lower bound. For a blind spot it counts passing starts that can give the same readings as the target across every available input. It does not reconstruct the source, recalculate physical errors or verify the Lean digest. Treat the result as conditional on the supplied inputs. The command reports `source_verified: false` even when you already ran Lean separately.

In **Fabric1 measurement plans** inspect the parent and the child for each measurement. For the 24-yard example with error ±2 kW there are initially 17,850,625 passing starts. The four selected readings reduce the ambiguous counts to 274,624, 4,224, 64 and 0. Without any one of them, 64 alternatives remain. The plan costs 12. In the ±2.5 kW example, 15 passing starts can still match the target on every candidate. No measurement order can resolve that case.

The order study minimizes the sum of each reading price multiplied by the number of ambiguous passing starts just before taking it. This gives equal weight to each declared start. It does not assume a frequency of occurrence. The price optimization selects a panel first. The order optimization then considers permutations of that panel only. A dynamic program checks all subsets for up to 12 selected channels when circuit size times subset count is at most 1,500,000. Larger plans retain the supplied order and report `declared_only` without a claim about optimal order.

The parent histories `prefix.cost` and `prefix.ambiguous_fraction` begin at step zero. The children record numeric channel ordinals, cost and remaining counts. Exact populations and order scores are stored as decimal parameters because metric values are floating point. No case names, target IDs, readings, graph, raw file, source hashes or proof program are attached. A one-way digest of the numerical study identifies reruns. Costs, counts and ordinals can themselves be sensitive. Restrict access to the local database.

## Compare case families

Open **Evaluations → Answer tests → Try 96 routing trials**. Choose **Export aggregates**. The full answer report includes trial details and is deliberately rejected. The bundled example uses the same aggregates with fixed illustrative latency values.

Run these commands inside the connector folder using the environment below.

```sh
.venv/bin/python import_agreement.py examples/agreement.json --check
.venv/bin/python import_agreement.py examples/agreement.json
.venv/bin/python import_agreement.py examples/agreement.json --audit
```

The sample improves 12 cases and loses four. Those twelve wins are variants of one incident. Families fall from 12/13 to 9/13. The correct response is to hold the change. The eight holdout families fall from eight passes to five.

The importer accepts up to 32 KiB of strict aggregate JSON. It checks project counts, repetitions, paired gains and losses, sign tests, Wilson bounds, paired standard error under independent cases, cross-split totals, category feasibility, and consistency of the review rule. A tracking run groups the entire comparison with a child per nonempty split. Use the parent for the overall result. Count each split once. A repeated import checks and reuses the finished tree.

**Data boundary.** This command uses local SQLite in `.fabric1-mlflow` or a private directory chosen with `--directory`. It ignores a tracking URI in the environment. It sends no case inputs, family keys, answers, traces, code or artifact files to a tracker. The stored counts, timings and label-agreement statistics can reveal outcomes for small groups. Protect the folder, including its database and backups. Keep it outside a served directory.

**Evidence boundary.** A consistency check cannot reconstruct private outcomes, authenticate a person, prove the reference answers are correct, or verify that groups were independent. It checks ranges for statistics that require the private rows, including clustered error and class balance. An audit compares the stored parameters and metrics with the submitted aggregates. Neither check authorizes a deployment.

## Import an agent study or batch

Use **Evaluations → Agent study** or **Study batch**. Run a check, expand **Timing and MLflow evidence** and download the numeric file. In the agent kit, use `--capture` and convert the private receipt offline with `node client.mjs metrics < receipt.json > study.json`. Never pass a raw report, request or receipt to the tracker.

The following commands assume a private folder, Python 3.12 and the files of this connector. Run them here with the three synthetic examples or supply your own numeric file. Use a new virtual environment if needed.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python import_studies.py examples/schedule-assembly.json --check
.venv/bin/python import_studies.py examples/schedule-partial.json --check
.venv/bin/python import_studies.py examples/schedule-retest.json --check
.venv/bin/python import_studies.py examples/schedule-assembly.json --directory ./review --traces
.venv/bin/mlflow ui --backend-store-uri "sqlite:///$PWD/review/fabric1.db" --host 127.0.0.1
```

The first three checks use SciPy to recalculate the count totals, confidence limits, service mix, limiting path and decision. The fourth writes runs, metric histories, reconstructed traces and one arithmetic assessment per assignment with evidence. Omit `--traces` for runs only. No network destination is accepted from a packet. The importer supports local SQLite by default and a separately configured HTTPS tracking server only with `--remote`. Keep a single writer for each packet.

Open **Fabric1 scheduling studies**. The five-report example has 6,144 path cases. **Assignment 1 → Source 1** shows path 2 below the 90 percent requirement at a lower bound of 88.94046 percent. Use the history of `slow.proposed.deadline` to see deadline misses per path. The two-call example has three pending rows and retains the original ten comparisons. The retest has two assessments in one assignment. It is a different experiment.

- `tool_time_ms` sums elapsed time at the calling client. Calls can overlap. The MLflow span clock records reconstruction. The p95s and costs in path metrics describe simulated cases.
- Check `status.*`, `with_evidence` and `failed_calls` before comparing `latest_margin_pp`. A positive margin alone cannot authorize release. Step numbers on condition metrics identify paths. Inspect the original receipt privately for names.
- Only enumerated outcomes and numerical fields are accepted. The checker cannot establish input provenance, independence, the prior gate bit, or actual elapsed time. Protect the export as sensitive operational data. Keep source IDs, goals and tokens outside the tracker.
- The importer accepts up to 2,000,000 bytes in `fabric1.schedule-metrics.v1`. Repeated normalized JSON with the same mode and experiment reuses a completed run. Different timings are a new record. Use `FABRIC1_MLFLOW_LOCAL=1 .venv/bin/python -B -m unittest discover` to verify a fresh local tracker.

Read the [complete scheduling evidence guide](https://docs.admetos.si/pipes/study-tracking) before using a remote tracker.

## Import a studio experiment locally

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

## Compare equipment and controls together

Use **Checks → Architecture** on the [crane](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=architecture). Choose **Search designs → Evidence → Study**. In this connector directory try the included numeric file first.

```sh
.venv/bin/python import_evidence.py examples/crane.json --check
.venv/bin/python import_evidence.py examples/crane.json --directory ./review --traces
```

An architecture study with shared numeric settings uses `fabric1.evidence.v9`. The axes list holds control ordinals and deduplicated levels, installed value first. Each choice vector lists component indices then level indices in request order. Only the components affect installation cost. All changed decisions count when breaking ties. The parser checks the rank, budget, prices, level identity and separation of operating cases and controls before opening MLflow.

The root run records the selection. A child run for each design includes `settings_changed` and `replacements` separately. Inspect `combinations_observed`, `combinations_usable` and `combinations_expected`. Each `changeN.required` is defined only for a passing screening result with a reliable single reversal. N starts at zero and indexes the combined choice vector. Average contributions (`changeN.mean`) and `interaction` use all matched subsets, both clocks and the worst screening reading. No reserved outcome affects these metrics. Unobserved averages are absent. Missing data must never be interpreted as zero.

The crane has 27 designs, 116 runs and eight matched subsets for the selected design. The selected joint delta is about −0.335423 m·s and interaction is about −0.434301 m·s. The angle and rate controller has a positive average error contribution, yet its removal fails two case pairs. These are model predictions under the stated assumptions.

## Check calibrated parameters

**Checks → Calibration → Fit parameters → Evidence → Study** exports `fabric1.evidence.v5`. The download includes readings, timestamps, predictions and tolerances. Protect the file. Run the example with `examples/cooling.json` from the connector archive.

- The study reports `signals`, `design_readings`, `reserved_readings` and `repeated_reserved_traces`. Every model run has an `admissible` flag based only on the design pairs. Losing models have no reserved scores apart from the original.
- Find `normalized_rmse`, `peak_residual`, `trace_readings` and `outside_tolerance` on each successful case. A half-step run also carries `signal_drift` relative to the provided tolerance. For example, 0.01 is one percent of the measurement tolerance.
- For each numbered channel, the case logs RMSE, mean absolute error, bias (observed minus predicted), peak magnitude, tolerance and out-of-tolerance count. These use the original units. Resolve ordinals through the separate private index. Raw observations and model names stay out of tracker metrics.
- Independent checks cover numeric shape, clocks, alignment, prediction drift, design-only ranking, validation regressions and exact repeated traces. A consistent packet cannot prove the origin of measurements or the correctness of the source. Use [Fabric1 calibration](../../docs/product/calibration.md) to inspect the residuals and reproduce the study.

## Audit a resilience search

Use **Checks → Resilience → Run search → Export evidence → Study**. The `fabric1.evidence.v6` file stores physical offsets in source order, output targets and scales, clock bounds, the initial design size, signed trials at two time steps and generated case indices. The last two checks are maximum scaled deviation from shock onset and maximum deviation from the deadline through the end. The vector entries, fixed targets and simulation parameters can reveal operational data. Keep the ordinal legend private.

```sh
.venv/bin/python connectors/mlflow/import_evidence.py examples/resilience.json --check
.venv/bin/python connectors/mlflow/import_evidence.py examples/resilience.json --traces
```

- The importer reconstructs each pre-challenge ranking from the available prefix. It checks signs, peak and tail consistency, time samples, normalization, shared operating settings, both step sizes, generated cases, validation overlap and the stopping rule. It rejects any assertion of confirmation with unresolved challenges. Independent simulation replay requires the exact saved version and original experiment in Fabric1.
- The parent run reports simulations including probes, counterexamples, generated cases and per-round design numbers, estimated gains and fine-step peaks. Child runs store the physical changes as `delta0`, `delta1` and so on. Each case records the peak, time, signed dominant change, maximum after deadline and final distance. A missing `returned` means it ended outside the recovery band.
- In the included replenishment example, design 2 passed the original conditions but failed a new direction at 2.008×. Design 3 passed that pair, a fresh challenge and a reserved direction at both signs. A local MLflow 3.19.0 trace import produced 58 case traces and 464 spans across the nested scope tree. The other 60 runs informed the challenge search and are counted separately. Repeating the import reused the prior result.
- A clear search describes the tested scenarios. It gives no bound on untested inputs, continuous time between samples or field performance. The export cannot verify the origin of the numbers or the behavior of undisclosed equations.

## Reconstruct timing requirements

Use `examples/transfers.json` for the selected design that kept its transfer coverage. Compare `examples/suppressed.json`, where the candidate passed each sampled rule but the controller exercised fewer conditions.

```sh
.venv/bin/python connectors/mlflow/import_evidence.py examples/transfers.json --traces
.venv/bin/python connectors/mlflow/import_evidence.py examples/suppressed.json --traces
```

- Version seven adds a timing section around the underlying v1 through v6, v8 or v9 study. The rule table lists owning scope, row count and implication count. The private name index stays with the operator.
- In each case, read `timing0.passed`, `timing0.misses`, `timing0.activations` and `timing0.critical_tick`. A missed trigger can coexist with a passing disjunction. The verdict covers the full expression. Inactive requirements, open intervals and failed expressions do not qualify as passes.
- The top-level `timing_reduced_conditions` counts fewer activations per rule and implication on the same phase, condition and clock. The second study has six such comparisons across two deadlines. Inspect the `timing.t0` evaluator span under the owning system. Traces represent the reported calculations, never connected devices.
- The importer checks scope references, time indices, trigger totals, signed boundaries, rankings, pass counts and the coverage gate. A null margin means that side is unbounded. The string `"-0"` distinguishes strict failure at equality. Numerical summaries alone cannot verify signal provenance or reproduce individual samples. Use the exact saved release and its case in Fabric1 to reconstruct them.

## Compare schedules

Choose **Checks → Schedules → Run schedules → Record or export** and export the study. The example files contain synthetic measurements. Keep the private lookup table in Fabric1.

```sh
.venv/bin/python connectors/mlflow/import_evidence.py examples/orders.json --traces
.venv/bin/python connectors/mlflow/import_evidence.py examples/press.json --traces
```

- Version eight stores stream batches once. The importer reconstructs each order, offsets and timed attempts. It checks the number and shape of cases, command expectations, duplicate orders, measured drift, clock agreement and totals against the reported decision. The timing envelope uses version seven with a version eight base.
- For the fleet in `orders.json`, compare `orders_passed` at both models with `longest_gap`. The first turn is East. The reference passes 6 of 32 orders and the candidate passes 32. The worst service gap increases from 24 to 45 events. The parent records 26 gains. Weigh the extra wait against the gains.
- For the press in `press.json`, the two controllers satisfy the commands in all 16 orders. Only eight meet the 650 J limit and the associated timing check. Compare order 0 with order 5 and inspect the timing spans.
- Conditional sensor inputs, delayed causes, target identities and proof of state exploration stay on the original system. The numeric importer checks consistency, including the recorded order of attempts. For provenance or exact replay of the controller, review the signed installation and its saved source. Neither example is a hardware test.

- Version nine adds numeric settings to component choices. The rule and clock checks remain active.

## Compare repair plans and hourly rates

From **Checks → Reliability → Repairs**, use **Budgets → MLflow → Export comparison** or **Rate evidence → Files → Export metrics**. Keep the group order and the label for each case separately. The first included plan is the reference. The order matters.

Run the following in this directory on Linux or macOS. Use Python 3.12 and a virtual environment with the pinned MLflow version. Use an approved package source.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python import_repairs.py examples/repairs-outage.json --check
.venv/bin/python import_repairs.py examples/repairs-stable.json --check
.venv/bin/python import_repairs.py examples/repairs-drift.json --check

# Record one approved comparison locally and inspect the saved values.
.venv/bin/python import_repairs.py examples/repairs-outage.json
.venv/bin/python import_repairs.py examples/repairs-outage.json --audit
```

The checker accepts only a `fabric1.repair-metrics.v1` file up to 256 KiB. It recalculates the curve statistics or fits the clocks using SciPy. Use `--check` to read the report without opening MLflow. No raw events, names, requests, hashes from the studio, code, destinations, model artifacts or trace bodies are accepted. Protect the file. Counts, durations, policy comparisons, costs of downtime and capacity assumptions may identify an installation indirectly.

The default experiment is **Fabric1 repair studies**. Override it with `--experiment` and choose a private parent directory with `--directory`. The tracker defaults to SQLite at `.fabric1-mlflow/fabric1.db`. The optional `--remote` uses an explicitly configured HTTPS tracking URI. Keep authentication in the approved client environment. Use a separate experiment when access or retention differs. Never put tokens into names, URIs or files.

Each comparison creates a parent run and a child per plan or component group. **Plan 1** sets the baseline. Plot `curve.exceedance` against step, from 0 to 100 percent of the shift. `curve.budget_min` gives the corresponding minutes. Read `chance` for the selected budget, even if it falls between those steps. `delta.chance_low` and `delta.chance_high` compare the numerical margins. **Group 1** is the first group in the installation order. Its metrics have separate `failure.` and `repair.` prefixes. Read the parent result alongside `gain_nats`. Impossible or unobserved cases can leave the gain undefined.

The importer uses the sorted numeric packet and experiment to find completed runs. It checks every child, parameter, latest metric and curve point before reuse. A changed or missing result, or two matching completed roots, causes a failure. Investigate rather than silently replacing evidence. The importer marks an interrupted tree failed when it can. Only a completed parent counts. A single lock coordinates writers sharing one local directory. Use a single writer per remote experiment across hosts.

The audit requires the original numeric file. It verifies stored values within numerical tolerance. It cannot establish the provenance of the file, attest to the tracker or prove that a decision is safe. A run never grants dispatch permission.

## Data and trust

- A numerical export uses `fabric1.evidence.v1`. A scenario run or study adds a numeric protocol and event log in `fabric1.evidence.v2`. The parser rejects additional fields, non-finite values, invalid ordinals, inconsistent thresholds, invalid hierarchies and oversized inputs. Only numerical evidence, fixed labels, version hashes and structural counts are accepted. There is no model loader or code execution step.
- The optional `sampledForcing` flag records sampled step and pulse gates. The scenario `period` keeps the controller clock distinct from the solver step. The importer checks clock compatibility and logs `controller_period` on the parent run. These fields are optional for earlier exports.
- Keep the private lookup index separate. Even a numeric packet can disclose sensitive volumes, limits or organizational structure. Files are portable evidence and can be modified. Check an important claim against the authenticated original and a server replay.
- Telemetry is disabled by the importer. By default it opens a SQLite database in the specified directory. To use a remote service, an operator must deliberately supply `--remote` and a trusted HTTPS `MLFLOW_TRACKING_URI`. Configure authentication using the service's supported secret injection mechanism. Never embed credentials in a URL, packet, model or repository.
- Use least-privilege permissions, validation of server certificates and a retention policy. Run locally with synthetic evidence before transferring anything externally. MLflow tracking, Admetos execution telemetry and monitoring are separate integrations.

## Delayed dispatch

Open **Reporting delay** after a schedule comparison. Download **Metrics JSON** or use `inspect_experiment` with `dispatch.show:"reports"` and `dispatch.reporting.output:"metrics"`. Save just the returned `metrics` object. In the directory containing this README run the following commands after installing the pinned requirements.

```sh
python import_reporting.py examples/reporting-early.json --check
python import_reporting.py examples/reporting-late.json --check
python import_reporting.py examples/reporting-robust.json --check
python import_reporting.py examples/reporting-early.json --directory ./private-review
python import_reporting.py examples/reporting-early.json --directory ./private-review --audit
```

The first three commands perform numeric checks without contacting a tracker. The last two use a private local SQLite experiment named **Fabric1 reporting delay**. They do not use the remote tracking option. Use a new directory you control, protect its permissions and avoid shared mounts.

The input keeps private numeric outcomes. Store it with the original experiment. Names, identifiers, descriptions, free text, policies, prompts and tokens are excluded. The importer records numeric parameters and aggregates, a digest and one child per distinct assignment on the cost and delay frontier. It does not upload the packet or the outcome table. A repeat import checks each recorded series before reusing the completed run. A changed or incomplete history stops reuse.

The checker re-enumerates outside requests. It considers each possible choice shared by histories with the same observations, then minimizes worst cost across those choices. It verifies the selected order for each history, constraints, optimality, the perfect-information floor, the estimate for unresolved cases, all permitted control assignments and their price plateaus. It cannot verify the physical model or tell whether an outcome was measured correctly.

- **Early** controls turns 3, 4, 5 and 6. Cost is 34 through delay +3.
- **Late** uses the same controls and delay +4. Each outside request can pass on its own. No policy can cover them all.
- **Robust** controls turns 1, 4, 5 and 6. Delay +5 costs 30 even though no reports can arrive in time. The spend limit of 33 leaves 3 units free.

Read `delay.covered` and `delay.cost` together. The step is the number of extra turns. A cost history stops at the first infeasible delay. Its last value cannot be used to price a later failure. The scalar `cost` is absent when the selected delay fails. Parameter `control` is a mask over free turns, with the earliest free turn in the low bit. Reason codes are 0 for coverage, 1 for a missing passing order, 2 for a resource limit and 3 for an observation conflict. In the file, -1 represents an omitted limit or unavailable cost. It is never a substitute for a measured zero.

## Sensitivity reviews

Open **Checks → Sensitivity** in a simulated system. Select a measurement and a setting. **Test change** includes a finite replay. Expand **Check the estimate** and download **Metrics JSON**. The matching agent request is `inspect_assembly` with `view:"structure"` and `structure.sensitivity` containing the previous `request`, `expected` and `show:"tracking"`. Save only `packet`.

```sh
python import_sensitivity.py examples/sensitivity-drive.json --check
python import_sensitivity.py examples/sensitivity-header.json --check
python import_sensitivity.py examples/sensitivity-pool.json --check
python import_sensitivity.py examples/sensitivity-drive.json --directory ./private-review
python import_sensitivity.py examples/sensitivity-drive.json --directory ./private-review --audit
```

The 32 KiB input limit applies to the encoded file. `--check` verifies the numbers without a tracker. The other commands use the private local SQLite store. Every packet stays on hold. The packet contains numerical readings and can be sensitive even though paths, expressions, labels, IDs, receipts and units have been omitted. Keep the measurement, unit, source and receipt separately inside the workspace. Use **Export review** only for a separate, authorized review of the named quantities.

The parent run records the sampled slope, its half-step counterpart, the initial term, time windows, probe directions and raw trial values. Window and case histories use independent zero-based indexes. The first two case entries are the base run on the original and half step. Later pairs follow the saved scenario order. Each complete pair has one child with the realized changes, drift, newly missed and restored measurements. An interrupted final pair stays in the parent history.

- The drivetrain reduces current and loses tracking. Both base runs still meet three checks out of four.
- The header has 321 tied peaks. Its local slope is zero. The two one-sided slopes disagree.
- The compute pool adds 360 completed cases on both clocks. Its slope is 7,200 and the setting change is 0.05.

The importer recomputes the time sum, cancellation, one-sided probes, linear prediction and case totals. It rejects unknown fields, nonfinite or excessive values, overlapping windows, contradictory pass counts and false completion. Reimporting the same evidence verifies the existing record, including individual history steps. A locally consistent packet cannot establish the source, physical model or authorization. See the [simulation method](../../docs/product/sensitivity.md).

## Design tuning

Use **Checks → Tuning → Metrics JSON** or the `packet` from a reviewed `inspect_assembly` tuning request with `show:"tracking"`. Keep the source and the named review private. The smaller file contains measurement counts and numerical results. It can still reveal operating limits.

```sh
python import_tuning.py examples/tuning-held.json --check
python import_tuning.py examples/tuning-crane.json --check
python import_tuning.py examples/tuning-packing.json --check
python import_tuning.py examples/tuning-surge.json --check
python import_tuning.py examples/tuning-drive.json --check
python import_tuning.py examples/tuning-crane.json --directory ./private-review
python import_tuning.py examples/tuning-crane.json --directory ./private-review --audit
```

The first crane study clears its design limits but fails two reserved replays. The second study includes the heavy load in its design and checks a new intermediate load. Its parent contains four rounds and 66 units of work. The three child runs each pair the original step with the half step. Contrast the packing network, where the first round needs a coordinated move, with a drive study that runs out of work before clearing every check.

The importer reads at most 64 KiB. It verifies the trial count, work allowance, continuity between rounds, interval and tolerance, order of cases and accounting for losses and gains. Each case is identified only by ordinal and role. Histories use `has_model` to distinguish an absent local model from zero in the numerical series. A missing replay is held. A replay with every measurement passing may still have a protection issue.

`eligible_draft` describes a simulated revision. All exports retain `status=hold` and prohibit external actions. The importer checks internal consistency. Use **Check file** with the named review on the original revision to recompute the study. The tracker has no authority to accept a design.

### Stress grids and feedback stability

Use **Checks → Tuning → Stress** to construct joint operating tests. The v2 packet includes a grid, feedback evidence, or both. Existing v1 exports still work. The joint tests below use paired regional dispatchers. Import them in one private directory to compare them.

```sh
python import_tuning.py examples/tuning-stopped.json --check
python import_tuning.py examples/tuning-wide.json --directory ./private-review
python import_tuning.py examples/tuning-decay.json --directory ./private-review
python import_tuning.py examples/tuning-wide.json --directory ./private-review --audit
```

| Example | Evidence in the local tracker |
| --- | --- |
| `tuning-stopped` | One revision is allowed. Two grid replays still fail. |
| `tuning-wide` | Three passes use 51 search credits, 15 screening credits and 58 verification credits. All 20 time-window replays clear. Two feedback modes grow in each condition. |
| `tuning-decay` | Requiring decay changes the selected setting. Each of ten conditions has six decaying modes. |
| `tuning-axis`, `tuning-recover`, `tuning-persistent` | The initial simulation passes. Requiring decay distinguishes a stabilizing change from a range that only permits persistent or growing behavior. |
| `tuning-unsupported` | The decay check cannot establish an affine model. The chosen result remains unavailable and the draft stays blocked. |

The parent records final search rounds. Each case child holds two replay results and, when requested, mode counts for a fixed set of inputs. A missing verdict has its own resolved flag. The `unavailable` and `nondecaying` counts refer to selected settings. Scenarios are timed changes and have no fixed-input verdict. Each pass child records charges, its decision and the ordered screening history. Slots and goal numbers in the export start at zero. Use `has_reading` to distinguish missing readings from zero. A slot of zero means Grid 1. A promoted slot of −1 means no promotion.

The importer reconstructs membership after every pass, checks screen completeness, validates the largest observed miss and accounts for paired replay. It rejects inconsistent dimensions and a draft that claims required decay when a mode grows, persists or has no verdict. A small score after a finite interval cannot establish decay. Recheck the named study in Fabric1 to reproduce the dynamics. No mode counts or metrics authorize an external action.

## Track continuous limits

Use **Continuous limits → Record → MLflow metrics** or `inspect_assembly` with `structure.continuous.show` set to `metrics` and the expected review identifier. Save only the returned `packet`. The [study guide](https://docs.admetos.si/pipes/continuous-limits) explains the timing assumptions. Input files and the local tracker can contain sensitive measurements.

```sh
python import_continuous.py examples/continuous-refined.json --check
python import_continuous.py examples/continuous-refined.json --directory ./local
python import_continuous.py examples/continuous-refined.json --directory ./local --audit
```

Each study has one parent with a refinement history and one child per output. Compare the number of open windows alongside resolution. The parent reports the width of the first possible crossing window when the review found a witness. Child runs retain lower and upper limits, directional crossings, the inner and outer bounds on extrema and any tail bounds. No system names, paths, input schedules, equations or receipt identifiers are included.

The importer requires a numeric packet under 32 KiB. It checks consistency and reconstructs the three outcomes in decimal arithmetic before logging approximate numeric metrics. For independent model review, keep the full receipt in approved storage and use **Check file** with the matching revision. Logging the packet cannot verify a model or authorize a change. Reimporting an unchanged packet audits and reuses the original runs. A missing history or an unexpected logged value fails the audit.

## Price readings before choosing

Open **System studio → Checks → Policy → Record → MLflow metrics**. The download carries the numerical deadline curve, elapsed steps, fees and regret by condition. The file omits identifiers and readings. Values can still be sensitive. The local importer groups rows by the number of readings and writes at most nine child runs. It checks the loss totals, ordering, deadline, tolerance and stored histories. It cannot verify classifications or recreate a system. Recheck the full review in Studio before making a decision.

```sh
python import_choice.py examples/choice-sensors.json --check
python import_choice.py examples/choice-sensors.json --directory ./review
python import_choice.py examples/choice-sensors.json --directory ./review --audit
```

The [examples](https://docs.admetos.si/pipes/operating-policy) cover a ready rule, a wait limit of three, unresolved continuous limits, a service desk and a missing volume report. The delay allowance and regret cap describe the policy. They do not represent a measured service level.
