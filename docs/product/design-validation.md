# Comparing designs at two time steps

[Open Studio](https://docs.admetos.si/pipes/lab#/studio?example=regen&view=experiment) · [Operating guide](https://docs.admetos.si/pipes/design-validation) · [Agent instructions](../../src/skills/verify-a-design/SKILL.md)

The regenerative drivetrain is a worked example of testing a structural change. Each channel receives the same revised converter definition. The winding states, electrical loads, cooling and switching conditions are separate. The shaft and controller couple the two channels. A shared change affects both copies and can change which switches fire.

## Use it on your system

1. Define the operating envelope, outcomes, limits, acceptance criteria and validation cases before searching. Keep the model version. If the study is numerical only, omit the scenario. For an event experiment, set a fixed sampling period divisible by both solver steps if the controller clock must remain unchanged.
2. In Checks open Experiment. Enable the half-step check and **Compare every candidate at both steps**. Start with one or two axes and a small set of independent cases. Compare designs.
3. Select a row. It opens the first failed pair or the first pair if all pass. Review the measured shortfalls, event expectations and controller checks. Open Held out and compare the original and the selected design on the same operating point.
4. Select **Check a third step** to run that one design and condition again at one third of the starting time step. It identifies the first event difference in the original pair, shows the largest reading discrepancy at finer resolution and leaves the receipt intact. Smaller steps can still miss events or change behavior. The diagnostic is subject to the simulator bounds.
5. Record the study, verify its [history](study-history.md), and [commission a review](study-review.md). Publish a draft or operate machinery only under the appropriate independent approvals. Fabric1 does not operate the illustrated hardware.

### What the engine decides

The two passes share settings, the model version, random seed and event instructions. A pair passes when both runs complete and meet their criteria, each reading agrees within its drift budget, and any commands occur with matching count, order, outcomes and acceptable time shifts. The relative discrepancy for a reading is `abs(x/s - y/s)` with `s = max(1e-12, abs(x), abs(y))`. A change across zero may score poorly even when both absolute values are small. Finer grids can change how a random process is sampled. Equal seeds alone cannot guarantee equal continuous-time noise.

Rank by fewest failed design pairs. Next minimize calculation failures, worst and total violations, normalized shortfalls and the worst signed objective across both steps. Prefer the smallest normalized parameter change on a tie. Freeze the selection. Run only the selected and original design on reserved cases. A comparison fails if the selection loses at either resolution. A missing or numerically unstable original also blocks confirmation. A repeatable failure to meet a target remains usable as a comparator. The selected version must pass all applicable checks, including any state rules. A passing study concerns only the specified model, conditions and thresholds.

The interface bounds an interactive request to 128 runs, 6 million estimated sampled values and 12,000 attempted events. With paired mode, budget two runs per design-condition combination plus four per reserved condition. The half step costs twice as much in estimated samples. Repeated baselines are charged once when the original wins. Work estimates assume validation will need both comparators until the design round ends.

The agent tool `run_experiment` accepts `paired: true` in the spec. In `inspect_experiment`, request `view: "candidates"` for design counts and the first failing row. Use `view: "cases"` for case indices. The finer-phase scenario index counts design then validation. The comparison arrays in `view: "spec"` count validation only. Indexing starts at zero. `view: "resolution"` takes a case index and runs one diagnostic. `view: "replay"` recomputes the saved receipt. Existing studies keep their original identifiers. The paired engines are versioned independently.

Exported `fabric1.evidence.v3` files omit names and equations. Their numeric values, axis defaults, operating conditions, structure and event timing can be sensitive. The [MLflow importer](../../connectors/mlflow) checks membership, reconstructs pair outcomes, recalculates the ranking and verifies regression and uncertainty indices without executing equations. It cannot establish who created the file or whether the equations model reality. Use a server replay for provenance.

## Experiment record

The two-drive example covers a 30-second cycle. RK4 advances the equations at 25 and 12.5 ms. The controller samples every 25 ms in both runs. Its discrete abstraction has 13 reachable states and six passing rules. A bound on a discrete model does not prove continuous safety. Thermal protection, current limiting, speed and tracking all matter. The study requires each current magnitude to stay within 56 A, each monitored temperature at or below 360 K, final speed between 1,690 and 1,750 rpm and tracking error at or below 2 in the designated window. Check every reported reading for at most 1% relative drift. Event timing may move at most 25 ms.

The starting limiter controls one direction. A search over 48 gain and thermal-capacity settings found a best result of one of seven design cases at the original step. Changing inductances in the next 36-design grid lifted that to six, with reverse current reaching 62.57 A. Testing both steps reduced that selection to three of seven. A second limit based on estimated winding resistance, back EMF and rail voltage raised it to five of seven. It still failed the timing test. This motivated a new comparison that considered timing during selection.

The last grid evaluated 36 designs at both steps over the seven design points. The offline search ranks pair count first, then failed criteria count, standby faults, peak tracking error and copper loss, with the lowest grid index breaking exact ties. The selected configuration uses gains 1 and 1.3, both windings at 0.03 H and standby heat capacity 240 J/K. The limiter acts on both current directions. Operation assumes an ideal supply can absorb returned energy. The example omits switching transients, supply dynamics, saturation, component aging and independent field calibration.

| Sample | Original | Retuned, one direction | Retuned, two directions |
| --- | ---: | ---: | ---: |
| Seven design cases | 1 | 0 | 7 |
| Thirty reference cases with some design overlap | 8 | 2 | 25 |
| Twenty cases inspected during development | 7 | 3 | 18 |
| Twenty-nine new cases held back from the last search | 7 | 5 | 26 |

These are counts of passing paired simulations. The rows overlap or differ in purpose. They cannot be pooled to estimate a fleet failure rate. The 29-case maximum current magnitude was 50.41 A after the intervention. Two cases had 50 ms timing discrepancies. The third had a 1.011% discrepancy in peak negative standby current. All three fell within tolerance comparing 12.5 with 8.333 ms. They remain recorded failures of the original experiment.

A subsequent check used 41 further distinct operating conditions, the frozen choices and a controller period of 25 ms. The original passed 11 at either step pair. The revised design passed 30 using 25 and 12.5 ms, then 40 using 12.5 and 8.333 ms. Ten recovered and none moved from pass to fail. At 0.5401951 Ω and 3.7310976 N·m added load, peak standby torque changed from 7.762 to 7.866 N·m, a 1.326% discrepancy. The result remains open. The points are deterministic stratified samples across resistance and applied load. They supply no probability distribution or hardware guarantee.

## Reproduce locally

Run in the repository after installing the pinned JavaScript dependencies. The longer scripts perform separate bounded integrations offline. The interactive product deliberately limits work per request.

```sh
node scripts/verify-dynamics.mjs | diff - docs/product/review/dynamics.json
node scripts/verify-regenerative.mjs | diff - docs/product/review/regenerative.json
node scripts/diagnose-regenerative.mjs | diff - docs/product/review/diagnostic.json
node scripts/verify-resolution.mjs --plan
node scripts/verify-resolution.mjs | diff - docs/product/review/resolution.json
node scripts/benchmark-dynamics.mjs
```

[Design search](review/regenerative.json) covers 1,950 integrations including repeats. Append `--all` instead of the pipe to retain all case records. [Disagreement diagnosis](review/diagnostic.json) adds nine integrations. [Resolution study](review/resolution.json) adds 246 integrations and a fingerprint of the inputs. These tests use the same solver. Repeating them cannot detect every shared modeling error.

The numeric engine binds parsed arithmetic to a closed set of operations and resolves model references to numeric positions before stepping. It never compiles user text into executable source. Stock, delayed signal, transfer and public stepper results remain observable. The [compatibility matrix](review/dynamics.json) matched commit `68bde33` across 56 simulations and 4,567,394 recorded sample entries with identical full-result digests in the tested Node environment.

For the standby repeated-trip example on one shared Linux host the [measurement log](review/simulation-times.json) records 16 timed calls per variant and resolution, after warm-ups, in original, revised, revised, original order. Median process CPU fell from 856.22 to 184.48 ms at 25 ms and from 1,465.11 to 344.70 ms at 12.5 ms. Other browser jobs were active. These numbers describe this fixture and runtime only. They do not predict hosted throughput, cost or a service guarantee.
