# Calibrate a nested system

[Open the cooling study](https://docs.admetos.si/pipes/lab#/studio?example=cooling&view=calibration) and choose **Fit parameters**. Explain a pair of measured signals with two constants that live in different nested components. Inspect where the fit breaks, which other settings remain plausible and whether the same choice survives a whole new operating run. The example uses synthetic observations.

## What is being estimated

A compute rack contains a thermal mass with effective heat capacity C in kWh/K. Its coolant loop removes heat at conductance G times pump setting s, with G in kW/K. Power P enters a lumped thermal store. With coolant temperature T₀ and zero initial excess energy,

- Stored energy is E = C(T − T₀).
- Heat removed is Q = Gs(T − T₀).
- The rate of change of E is P − Q.
- For a constant load, Q(t) = P(1 − exp(−Gst/C)) and T(t) = T₀ + Q(t)/(Gs).

Measure both early and late. At time zero all parameter combinations in the example have exactly the same response. Late temperatures are mostly sensitive to conductance. The rise time helps constrain heat capacity. Real equipment has other heat paths, changing inlet temperature, sensor offsets, transport delays and safety constraints. This model cannot establish safe operating limits.

| Role | Load in kW | Pump setting | Readings |
| --- | ---: | ---: | ---: |
| Design D1 | 20 | 1 | 22 |
| Design D2 | 12 | 0.75 | 22 |
| Design D3 | 32 | 1.1 | 22 |
| Reserved V1 | 38 | 0.9 | 22 |

The [fixture](../../src/domain/studio/calibration/bench.ts) uses the closed form with deterministic perturbations and rounding. The [simulated system](../../src/domain/studio/examples/cooling.ts) integrates a stock with flows. The fitting engine receives only the observations, operating settings, source version, tolerances and search grid. Its clock is in hours. The integration steps are 0.05 and 0.025 hours.

## Bring your own data

1. Confirm the model clock, units, initial state, any event schedule and operating limits. Decide on measurement tolerances and held-out runs before fitting.
2. Under **Checks → Calibration**, choose one or more computed signals. A parameter or a fixed source cannot be an observation. Enter the absolute tolerance for each signal in its declared unit. No rescaling, automatic unit conversion, missing value fill or interpolation occurs.
3. Select one or more parameters to estimate. Their values form a Cartesian grid. The original setting is always included. List separate operating conditions using controls outside this grid. Every condition must differ even after defaults are removed.
4. Use **Template** to get the literal column names in order. Enter one complete operating trace per condition. Time must increase strictly within each trace and land on original simulation ticks. Times may differ across traces. Commas, brackets, quotes and percent signs inside units are escaped in the header. Use **Edit JSON** to work with a complete study specification instead.
5. Keep raw measurements and private model names in an authorized environment. File selection reads the local file into the editor. Recording a workspace study stores measured values, predictions and settings. Exporting study evidence includes numeric readings. The private index maps ordinals to names.

```csv
case,time[hour],outlet[k],loop.removed[kwh/hour]
D1,0.05,294.41,2.51
D1,0.45,299.99,13.43
D1,2,303.07,19.71
```

This excerpt covers one trace. A tab-separated file with the same columns also works. Each trace has up to 256 rows, with at most eight signals sampled together. Up to six parameter axes and 32 design plus 32 validation conditions are supported within shared limits of 128 simulations, 2,048 observations and 12,000 predictions. The model work limit also applies. Reduce dimensions or divide work into separate exploratory studies when necessary. Once examined, those cases cannot support a fresh validation claim.

## Decision rule

For each channel, residual equals observed minus predicted. Normalize a residual by the prespecified absolute tolerance. A trace passes when every normalized magnitude is at most one. Any number of missed readings in that trace counts as one failed trace criterion. Ordinary requirements, event checks, negative quantities and capacity declarations remain active. Each pair must also agree within the step tolerance. Prediction drift is the maximum absolute change in a prediction divided by the channel tolerance. At a drift setting of one percent and a 0.3 K tolerance, the maximum permitted change is 0.003 K.

1. Run all combinations on each design case at both steps. Prefer fewer failed pairs, fewer calculation errors, fewer worst-case then total violations, smaller aggregate shortfalls and finally smaller worst normalized root mean square error across design traces and both steps. Break ties by distance from the installed controls. An exact baseline tie keeps the original.
2. Report all sets that meet every design limit and the range spanned by those sets. Keep correlations in view by inspecting **Parameter sets**. Independently combining two admissible endpoints could yield a failing combination. These ranges describe the tested grid only.
3. With at least two design cases, exclude each full condition in turn and rerank from the other design results. Record whether the same set won and whether that fold's winner passes the omitted case. These checks reuse simulations. They give a sensitivity diagnostic and provide no new independent measurements.
4. Freeze the choice. Test only the unchanged baseline and the chosen model against each reserved trace at both steps. Require a changed setting, a passing selection, stable baseline integration, no worse validation score or trace RMSE at either resolution, no repeated reserved trace and applicable protocol checks. Failure cannot launch another selection pass.
5. Review time structure in residuals, bias, changing spread by prediction and the worst individual miss. An average can obscure a short excursion. A weakly constrained system may need a more informative input or sensor. Record a new study for every change and collect new reserved runs.

The [NIST model validation guidance](https://www.itl.nist.gov/div898/handbook/pmd/section4/pmd44.htm) motivates examining residual structure. See the discussions of [nonconstant variation](https://www.itl.nist.gov/div898/handbook/pmd/section4/pmd442.htm) and [measurement drift](https://www.itl.nist.gov/div898/handbook/pmd/section4/pmd443.htm). This finite screening procedure does not assume independent observations within a time series, fit a noise distribution or estimate statistical confidence intervals.

## Measured results

The example tests nine sets in 58 simulations. Set 4 has C = 0.8 and G = 2. Only this set passes all three design conditions. All three omitted-condition comparisons select it and it passes V1 at both time steps.

| V1, half step | RMSE | Mean absolute error | Bias | Largest absolute error | Tolerance |
| --- | ---: | ---: | ---: | ---: | ---: |
| Temperature in K | 0.07350 | 0.06336 | 0.003916 | 0.13124 | 0.3 |
| Removed heat in kW | 0.14867 | 0.12559 | 0.008867 | 0.26483 | 0.6 |

Run `node scripts/verify-calibration.mjs` for the [independent check](review/calibration.json). It compares 4,392 simulation samples against the analytic response at nine parameter pairs, four operating settings and two time steps. The maximum discrepancy in temperature falls from 0.0001042 K to below 0.000006 K at half step. Another 36 experiments span the nine parameter pairs and four noise amplitudes. All recover the generating pair. Four retain the original. For each experiment a second test adds 3.5 kW to the reserved heat readings. Every shifted test fails acceptance, with identical parameter rankings and omitted-condition decisions. The verification total is 4,232 simulations. This exercises one synthetic family, with the generating parameters on the grid.

## Agents and records

Use the [fit-a-model procedure](../../src/skills/fit-a-model/SKILL.md) in the Studio profile. Request `inspect_assembly` with `view:"signals"` first. A recorded `run_experiment` returns the choice, design counts and small diagnostics. Use `inspect_experiment` with `view:"fit"` and no index for the admissible ranges and a page of candidate scores. Supply an index from `view:"cases"` to read channel summaries and a page of signed observations. Use `view:"spec"` for trace lengths, comparison flags and folds, `view:"resolution"` for a further step and `view:"replay"` to recompute. The original experiment uses the versioned engine `fabric1.calibration.v1`.

A [review system](study-review.md) uses a matched replay, checks for insufficient evidence and routes provenance and parameter questions to independent readers. Each receives fixed questions, counts and record references. History checks compare complete numeric traces on the same release after normalizing clock ticks and signal order. They ignore conditions, tolerances and scenario labels. The history index stores workspace-scoped digests and returns counts. An exact match is a reason to investigate. Natural repeats are possible. Renamed signals, partial copying, modified readings, a different version or earlier studies outside the recent window may go undetected. A human must verify instrument provenance and independence.

The optional [MLflow importer](../../connectors/mlflow/README.md) independently checks numeric consistency of a v5 packet. A local check imported four studies, 36 model runs and 230 simulation cases. The 115 pairs retained their prediction drift. Importing the same study again returned the existing record. This test exercised a disposable local SQLite tracker.
