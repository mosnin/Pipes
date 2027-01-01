# Timing contracts

[Open drive transfer timing](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=timing) · [Agent skill](../../src/skills/check-timing/SKILL.md) · [Tracker connector](../../connectors/mlflow/README.md)

A maximum winding temperature says little about how quickly the motor cools after a transfer. In the model, all six aggregate requirements pass. Two responses still miss a deadline. Select **Checks → Timing** and leave **Repeated trips and recovery** selected.

| Reserve transfer | Due | First qualifying reading | Delay | Verdict |
| ---: | ---: | ---: | ---: | --- |
| 10.075 s | 12.075 s | 12.250 s | 2.175 s | 175 ms late |
| 16.775 s | 18.775 s | 18.625 s | 1.850 s | Met |
| 21.625 s | 23.625 s | 23.700 s | 2.075 s | 75 ms late |

At tick 483, the main winding is still at 313.20043 K. At tick 490 it finally meets the 313 K limit. The first transfer is a particularly useful test of a partial trace. Stop at tick 482 to see an open obligation. Move forward one sample. The failure now holds even if the motor cools immediately afterward.

## Use one definition in several systems

1. Use **New contract** and choose the owning instance. Signal paths are relative to that component. All referenced variables must be observable in its subtree with matching units. A required clock unit travels with the contract.
2. Start from an operating limit or a response template. Give each row a stable ID and refer only to earlier rows. Use **Insert signal** to extend a condition. **Wrap in rule** inserts a rule after the selected row and connects existing consumers to the wrapper. Every row must contribute to the last expression.
3. On a repeated component, **This instance** isolates the selected occurrence. **All instances** changes the shared definition. The same ceiling under primary and reserve is evaluated on two independent time series. Extracting a valid subsystem preserves its relative requirements.
4. Inspect the timeline and choose a sample. Each column evaluates the row as if it started at that time. The contract itself starts at the first sample. Idle shows an implication whose condition is false. Use **Deciding samples** to follow the path from a result to the bound on one measurement. A tied explanation is one valid path. It does not establish uniqueness or causality.
5. Export or import a timed signal file on the model step. Imported traces stay in the timing panel. Running a design experiment still uses simulated data. Export CSV for every row, tick, verdict and margin of the displayed prefix.

## Semantics

A contract is a finite acyclic expression over a uniform discrete clock. The implementation draws on [Maler and Nickovic, 2004](https://doi.org/10.1007/978-3-540-30206-3_12), [Donzé and Maler, 2010](https://doi.org/10.1007/978-3-642-15297-9_9) and [Deshmukh et al., 2015](https://arxiv.org/abs/1506.08234). We use sampled, bounded operators and conservative intervals. Statements about continuous trajectories between samples require additional assumptions.

| Operator | Value at tick i |
| --- | --- |
| `gte`, `lte` | A signed distance from the limit in units of the specified positive scale |
| `not` | Negation, swapping the lower and upper sides of a bound |
| `and`, `or` | Minimum or maximum of the two margins |
| `implies` | Maximum of the negated condition and the response |
| `rise` | True now and false one sample earlier. At tick zero only the current value is used |
| `always`, `eventually` | Minimum or maximum over every tick in the inclusive interval |
| `until` | Best eligible finish, limited by the weakest guard from now through the tick before that finish |

A window with offsets a and b uses the samples from ceiling(a / Δt) through floor(b / Δt) relative to the anchor, with a small clock tolerance. Empty grid intervals are invalid. For **until**, a positive lower bound still requires uninterrupted service during the waiting period. A condition that fires on every high sample will create many obligations. Use **rise** when only a change matters.

The monitor assigns unobserved samples an unbounded interval. Unknown future rows can be correlated. Conservative interval propagation may leave a formula open even when stronger symbolic reasoning could settle it. Evidence is constrained to the chosen prefix, including when a longer trace is in memory. A **pass** requires the lower bound to satisfy the root and every implication to have at least one observed trigger in its reachable windows. A **fail** requires the upper bound to violate the root. An **open** interval still straddles the decision. A true root with an inactive condition is **untested**. The exposure rule is a product acceptance policy on top of the logical semantics.

An inclusive equality is positive zero. Negating it gives a strict failure at negative zero. The evidence packet encodes that value as the string `"-0"`. A null lower or upper margin represents an unbounded side. Margins are comparable only to the extent that the author chose meaningful scales. Counts of conditional misses may include a branch that does not decide a disjunction. Elapsed time reports the first confirmed eligible arrival, even after the deadline, separately from the strongest margin.

## Replay a design

**Compare designs** uses a baseline contact value of 11. Set it to 13 for the proposed change. The candidate meets its sampled targets but covers fewer triggers. In the nominal case, both requirements see two transfers instead of three. Under the reserved fan setting 23, the 28-second window still sees three but the 26-second interlock sees two. The same loss at half step gives six reduced comparisons. Each reduction blocks confirmation. Try 14 for a candidate that preserves coverage.

The study compares counts at the same instance, condition, phase and clock. An equal count does not establish the identity or independence of events. An intentionally eliminated trigger deserves a separate stress case. After recording a study, choose **Replay case timing** to reconstruct the exact candidate, operating condition, disturbance and time step. The monitor must reproduce that case’s timing receipt. **Recheck results** verifies the whole study. Repeated or reused validation evidence can still block a review. Review tasks check timing and trigger coverage independently before synthesis and a human decision.

## Agent and file access

Use the [check-timing skill](../../src/skills/check-timing/SKILL.md) with the studio MCP profile. A read grant is sufficient for an unsaved patch or a recorded case in the same workspace.

```json
{
  "source": "transfers",
  "exercise": "recurring",
  "timing": { "contract": "recovery", "view": "activations" },
  "limit": 3
}
```

- **inspect_assembly** returns instance paths under `view:"contracts"`. Use **simulate_assembly** with `timing:{}` for the summary. Supply **expected** inside timing on subsequent pages. The fingerprint binds the ordered signal paths, units, source, origin, clock, prefix and samples. A change outside the prefix is ignored. An equal fingerprint alone does not authenticate a sensor.
- For details choose **program**, **rows**, **runs**, **conditions**, **activations**, **samples** or **explain**. Set **tick** on rows or explain. For open results request either side with **low** or **high**. Pagination uses the outer offset and limit. Use **finer** only for simulated input. The browser can handle larger signal files than some MCP clients or transports.
- A saved **inspect_experiment** with **view** set to **timing** takes a zero-based **index** and optional timing query. Neither external signals nor clock overrides are accepted. The **coverage** view returns up to the first 128 reduced comparisons. The numeric packet includes the underlying counts for all cases.
- A file with format `fabric1.timed-signals.v1` includes the exact source release, origin (measured or simulated), start, dt, time unit and one signal column per required absolute path, with unit and values. Columns align at every sample. Import requires the original step and up to 160,000 values in 4 MiB. Missing, duplicated, misaligned or nonfinite values are rejected. Avoid uploading confidential or identifying measurements to a shared tracker.
- [MLflow evidence v7](../../connectors/mlflow/README.md) wraps the relevant base study format. Case records hold status, deciding tick, activation and failure totals, lower and upper margins, inactive count and per-condition counts. Signal paths remain in the private index. The importer can check the consistency of these summaries but cannot infer their provenance or recover the raw waveform.

## Implementation and independent checks

[Windows](../../src/domain/studio/temporal/window.ts) use monotone deques for minima and maxima. For **until**, a block records its weakest hold and best discharge. To append B to A, keep the lesser hold and the greater of A’s discharge or B’s discharge limited by A’s hold. A two-stack queue maintains this composition in order. The per-row work is linear in the observed sample count. Later samples collapse to a sentinel, so a distant deadline allocates no extra future trace. Evaluating a new prefix recomputes the monitor. The UI replays recorded data. It does not actuate equipment.

[Lean 4](../../kernels/timing/Timing.lean) verifies associativity, monotonicity, grouping and threshold semantics over integer ranks, including the waiting period. It does not verify the TypeScript runtime, floating-point integration, completeness of a model or the safety of equipment. An independent [Python reference](../../scripts/timing-oracle.py) checks interval endpoints and the narrowing of intervals as evidence arrives.

```sh
npx vitest run tests/unit/system-studio-timing.test.ts
LEAN=lean node scripts/verify-timing.mjs
```

With Lean 4.37.1 the verification run compared 1,137,216 small-window values, 145,248 bound endpoints and witness paths across 300 randomized programs and 819 recordings. It checked 25,264 interval refinements and repeated 24 study cases. These finite tests complement the ordered algebra proof.
