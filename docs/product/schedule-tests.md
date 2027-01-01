# Schedule comparisons in nested systems

[Open the two labs](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=schedules) · [Open the paired press line](https://docs.admetos.si/pipes/lab#/studio?example=shifts&view=schedules) · [Inspect the simulation record](review/schedule-tests.json)

## What a test establishes

Fix the system, clock, state bindings, policy and workloads. Each turn chooses one stream and advances that stream by one batch. The other streams retain their position. The same sequence of commands can expose different state transitions, capacity demands and trajectories in two designs. A passing policy can still have a worse service guarantee.

Use **Checks → Schedules**. Examine the stream timing and design requirements, choose the controls and run the generated orders. Select a branch to see all continuations with that start. To test only that branch, fix the initial choices. Download Plan JSON to repeat the setup on the same saved source. The exact release matters because each stream points to a named scenario.

After a comparison, open [Dispatch policy](turn-policies.md) to ask which turns must be controlled, find the largest set of orders you can keep under those rights, or check the policy inside a copy of its parent.

### Fleet service

The two labs share equipment across six teams. They already satisfy the same six required shifts with 156 attempts. Each new turn advances East or West by a grant, score and return. Each lab cycles through language, vision and planning. Six independent choices give 64 orders. The designs are fixed before the first test.

| Observed property | Local counters and short returns | Shared counter and more choices |
| --- | ---: | ---: |
| Reachable states | 850 | 619 |
| Guards | 22 | 6 |
| Orders passing at the original step | 19 of 64 | 64 of 64 |
| Missed commands | 255 | 0 |
| Guaranteed return to the service cycle in events | 19 | 37 |
| Worst individual service gap in events | 24 | 45 |

Select order 1. East starts and West takes the next five turns. The first mismatch is the seventh command. At 2.1 s, `west.grant_vision` is blocked by a guard while the service tracker is in `wait_3`. Compare the same command in the other design. The trace shows the command, result and relevant state. Recheck the full receipt before a decision. A matching replay of one case covers only that case.

The full screen has 128 trials at a single step. Split the study by first lab and enable **Original and half-step** to check both resolutions. With West first the count goes from 13 to 32 passes. With East first it goes from 6 to 32. All 45 gains reproduce. A team with a strict wait requirement should check the longer service gap before choosing the shared counter. A bound in event transitions needs explicit assumptions to become a deadline.

### A mechanical system

Each turn makes a pair on two presses. A overlaps the two strokes for 0.4 s. B staggers them. A separate background program transfers a pair and reloads the presses 0.3 s after each transfer that leaves time for a reload. The two cells have independent clamps and rams. A controller period of 0.1 s fixes event timing at each solver resolution.

The panel supplies up to 4,000 W. A continuous allowance of 2,200 W feeds a second test. A stock accumulates excess input power and dissipates with a 2.5 s time constant. Its peak must stay at or below 650 J, checked both by measurement and by an always condition. For each 2 s turn the analytic energy at the end of the potential overlap is

```text
H(next) = H(previous) exp(-2/2.5) + pulse
pulse(A) = (3570 - 2200) × 2.5 × (1 - exp(-0.4/2.5))
pulse(B) = 0
```

The initial stock is zero. Total electrical work is 9,048 J for every order. Each controller fires all 42 attempts. The candidate passes four state rules, compared with one for the original system. Both satisfy the physical and timing criteria on only eight of the 16 orders.

Order 0 (AAAA) reaches 882.13 J at 6.9 s. Replay it, select **Peak excess energy** and choose **Go to reading**. Compare with order 5 (BABA). For this sample all orders with two adjacent overlapping turns fail. The pattern depends on power, starting stock, cooling and timing. These are illustrative equations. They cannot establish an equipment rating.

## Iterate with counterexamples

1. In a connected workspace, save the source and record the comparison before changing it. The public lab keeps edits in the current tab.
2. Select a conflicting or instructive order. Choose **Keep this order** and supply an unused ID. The new scenario contains the commands, expectations, period and state bindings. The draft starts from the original source.
3. Choose **Require in next test** to include the new scenario when compiling both designs. Check the price and run the test again. If the added requirements are inconsistent, inspect them in [Progress policy](requirements.md).
4. Review the per-case changes, drift and worst gap. Keep any previous failure as a regression test. Reserve a different operational test for the next decision.

On the fleet, keeping order 1 takes the reference from 19 to 40 passes and its largest gap from 24 to 36. A second retained failure raises it to 44. Choosing the last failing order in each round yields 26 passes after two rounds. Choosing the middle failure yields 38. These results use exposed inputs. They compare ways to pick a witness and do not estimate performance on fresh work.

## Agent protocol

Use the [test-schedules skill](../../src/skills/test-schedules/SKILL.md) with the studio profile. An organization gateway can further restrict available calls. The following requests use short symbolic variables in the text. Supply the actual returned IDs in calls.

| Operation | Request |
| --- | --- |
| Create an authorized example copy | `save_assembly` with `{"source":"bursts"}` or `{"source":"shifts"}` |
| Calculate the work before a write | `inspect_experiment` with the saved `release`, `view:"plan"` and `spec` |
| Run a bound comparison | `run_experiment` with the same `release`, `spec` and returned `expected` |
| Inspect one branch | `inspect_experiment` with `study`, `view:"schedules"`, `offset` and `limit` |
| Replay one order | Add `index` and optionally `candidate` and `phase:"finer"`. Use `firstMismatch.step` as the offset for a focused page. |
| Diagnose the physical result | Use `order.designs[i].trial` or `.fine` as the index for `timing`, `resolution` or `events`. These are trial indexes. |
| Check the entire record | `inspect_experiment` with `view:"replay"` and `study`. Look for reuse in the history. |
| Save one input on a copy | `derive_assembly` with `study` and `order:{"index":1,"id":"east_leads"}`. Reprice the returned `repeat` specification against the new version. |

Use `{"preset":"orders"}` or `{"preset":"orders","prefix":[1]}` on the unmodified fleet. Use `{"preset":"press"}` on the unmodified press sample. Presets refuse modified sources. A full specification for the second example follows.

```json
{
  "schedules": {
    "lanes": [{"source":"together","batch":8},{"source":"apart","batch":8}],
    "slots": 4,
    "cadence": 2,
    "ambient": "feeders",
    "candidate": {"rule":"pair","preference":"preserve"}
  },
  "finer": true
}
```

Omit both policies to exercise only the original. An omitted reference uses the original controller. A nominated candidate remains selected even on a loss. Both policies must target the same rule or service set. They may differ in order, memory or preference. Up to eight named requirements constrain policy design. No generated order is supplied to the compiler. A required input that coincides with a generated order disqualifies the result from confirmation.

## Coverage and limits

- Use two to four distinct timed sources and one to twelve turns. Each batch has one to 64 commands including a required fire or block. Commands in the batch remain in source order. Each batch is placed at the stream's original first lead time plus the turn offset. Times must lie on the controller grid. Each stream needs enough batches for the most demanding allowed order. Inputs never wrap.
- Set a separate optional background scenario for sensors, transfers or delayed triggers. Background commands appear before generated commands at a tie. Bindings and controller periods must agree. Conditional triggers can repeat. Their actual attempts appear in the trace.
- For `b` streams and `k` free turns, there are `b^k` orders. Prefix digits are fixed, then the first free turn varies fastest. Full index equals the prefix rank plus `b^prefixLength` times the local index. Preserve the plan alongside a local index. Distinct orders that send identical inputs are rejected.
- Each request is bounded to 64 orders, 128 trials, 128 commands per order, 12,000 recorded attempts and separate work budgets of six million sampled values and controller inspections. Preflight includes the requested walks and their real replays for policy preparation. Existing model and state exploration limits also apply.
- Unstable comparisons include calculation failures and excess drift, changed command outcomes or event times outside tolerance. A stable criterion failure stays a failure. Confirmation requires paired clocks, verified state rules, every selected case passing, a gain, no regression or unstable comparison, no repeated requirement and no reduced timing exposure. Prior-study reuse is a separate review gate.
- The history compares clocked inputs and bindings, ignoring names and expectations, on sources that differ only in scenario definitions. An incomplete history cannot establish independence. The ledger does not infer the origin of external data.

## Reproduce the checks

```sh
node scripts/verify-schedules.mjs > schedule-tests.json
diff -u docs/product/review/schedule-tests.json schedule-tests.json
npx vitest run tests/unit/system-studio-schedules.test.ts --testTimeout=30000
lean kernels/progress/Orders.lean
```

The verifier compares all 1,024 decisions from the earlier independent serial generator (794 passes), reproduces the first blocking guard in all 45 fleet failures, runs four two-round adaptations and checks the press against the pulse solution. The largest absolute peak errors were below 0.000000042 J at 0.025 s and 0.000000003 J at half that step. Third-step diagnostics recheck the timing and measurement verdicts.

Lean 4.37.1 verifies the [finite index model](../../kernels/progress/Orders.lean), including valid digits, inverse ranking and the partition index formula. This proof does not cover the TypeScript translation, physical model or runtime. Use the [MLflow importer](../../connectors/mlflow/README.md) for numeric comparisons and the private saved source for causal replay.
