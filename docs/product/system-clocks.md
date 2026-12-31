# Connect systems across clocks

[Open the two-way example](https://docs.admetos.si/pipes/lab#/studio?example=compute&view=library&clock=radiator) · [Agent instructions](../../src/skills/align-system-clocks/SKILL.md) · [Numeric tracking](../../connectors/mlflow/README.md#connection-effects)

An inference scheduler and a cooling circuit can each meet their targets in isolation and still miss a throughput goal when they exchange information. This exercise tests the coupling, keeps both versions, and records what changed. All rates and limits are illustrative. No live inference worker or physical controller is connected.

## One experiment, three comparisons

Open **Inference shift**, choose **Library**, and select **Convert** next to **Rack cooling circuit**. Select both signals and choose **Check conversion**. From a different installation, select its boundary first. **Review all insertions** also enables **Connect** when the clock names already agree. An ordinary same-unit **Insert** keeps the existing direct library behavior.

1. **Conversion** checks the original component against its converted version on corresponding native samples. For the rack, 0.025 hour becomes 90 seconds. Its heat output still reads in kWh per hour. The transfer that changes storage integrates in kWh per second.
2. **Numerical change** compares the original parent with the disconnected installation on the common step. The simulation starts at zero. Both intervals are multiples of 30 seconds, so the 60-second parent step is divided into two and the converted rack interval into three. The parent supplies the method, forcing convention, initial seed and 7,200-second horizon. Every 180 seconds all original sample boundaries coincide. The new integration evaluates both systems at each step and at the solver's internal stages.
3. **Connection effects** compare the default and connected installations on that same grid. Move the cursor on **Effect of the connections** or use the arrow keys. The chart displays the measured signal, including for a maximum or integral. The table applies the named reading and window. In the review, component integrals are reported back in the component's original units. The joined definition expresses them on its new clock.

```mermaid
flowchart LR
  subgraph shift["Inference shift, 60 s"]
    In["Arrivals"] --> Queue["Waiting cases"]
    Queue --> Service["Completion rate"]
    Service --> Done["Completed cases"]
    Limit["Temperature policy"] --> Service
    Service --> Heat["Heat signal"]
  end
  subgraph rack["Rack circuit, 0.025 hour"]
    Stored["Stored heat"] --> Temp["Rise"]
    Temp --> Sink["Heat exchanger"]
    Sink -->|"Rejection"| Stored
  end
  Temp -->|"A · K"| Limit
  Heat -->|"B · kWh/hour"| Stored
```

### Why measuring both signals matters

The queue receives 2.8 cases per second with an additional 1.4 from second 1,200 through the interval ending at second 4,800. Total arrivals are 25,200. Stored heat responds to input minus rejection. A rising temperature restricts service above 4 K. This delayed response closes the information loop through a state variable.

| A · report temperature | B · send heat | Cases completed | Peak rise |
| --- | --- | ---: | ---: |
| Off | Off | 25,200.000 | 5.298 K |
| On | Off | 25,199.973 | 5.298 K |
| Off | On | 25,200.000 | 8.011 K |
| On | On | 22,570.439 | 7.139 K |

The difference in completed work is about −2,629.561 cases. The two signals together account for −2,629.534 beyond the isolated effects. There is an equal amount of unfinished work in the queue for the overall change. A coupled model sacrifices service, which also reduces peak temperature compared with sending heat alone. The queue is continuous here. Fractional values are possible.

The normal example allows 18,000 completions and all four joined checks pass. To try a stricter target, set the original **Cases completed** minimum to 24,000 and repeat the connection review. The original passes. The connected model misses the target and insertion is held. Download the standalone conversion, adjust the policy and test again. **Insert checked system** opens a draft in the parent. **Undo** and **Redo** include the step and the new definition closure.

## Signal and case rules

- A signal must connect complementary public information ports at the selected boundary using matching symbolic dimensions. One side is a sibling port and the other is a public port of the new component. Choose a single driver per input. There is no implicit gain or offset, conversion of port data or transfer of material. The first 256 matches are listed. Select at most 16. Validate that the physical meanings agree even if the dimensions agree.
- Select a single installation to isolate reused ancestors. Select all copies to edit their shared definition. The same links then apply to every occurrence. Each retains its own state. New algebraic cycles, invalid overrides and incompatible pool definitions fail the ordinary assembly checks.
- Standalone conversion checks the baseline, the component's declared scenarios and each alternative. The joined check tests the parent's baseline and each parent scenario. Scenarios and study plans attached to the source stay there. The review lists those plans and identifies a shorter or longer parent window.
- Failed conversion, a lost passing parent measurement or timing rule, a changed parent event trace, a new capacity shortfall or a newly negative protected stock prevents insertion. Existing failures and newly added component requirements still need separate review. The review compares event attempts, outcomes, missed commands and violations in grid coordinates. It is a check on finite runs.
- The detailed comparison runs on the parent baseline. It uses all samples for measurements. The chart keeps up to 241 points for each of the first 16 measured signals. The complete review includes the first 64 readings in the effects analysis.

### Shares and interactions

For one through six selected connections, the review can simulate all subsets on the parent grid. The connection order follows the selected signal list. Let \(v(S)\) be one measurement with signals in \(S\) enabled. For each order of connection, a signal receives its marginal change when added after its predecessors. The average over all orders is its Shapley share, computed by [the same order engine](../../src/domain/studio/contributions/orders.ts) used to [explain changes in installed settings](contributions.md).

**Interactions** shows a second account. For each pair, evaluate the difference

```text
v(S + i + j) - v(S + i) - v(S + j) + v(S)
```

where S contains the signals preceding the earlier of the two in an order. Average over all orders. Each higher-order contribution is divided among the pairs it contains. All pairs plus the isolated effects add up to the total change. Shares already include the interactions. Do not add the two accounts. Read the **Combinations** rows for a concrete witness. Each combination is counted even if a requirement fails. If any subset cannot be simulated, no partial allocation is reported. This is model attribution under stated assumptions.

Half-step replays are performed for all subsets when the budget permits. A result can be sensitive to resolution even when all checks pass. Compare the outcome, shares and pair terms. A change in a pass decision between the two grids is called out separately. A small difference is useful evidence of numerical repeatability. It cannot certify the true error or physical behavior.

## Conversion method and verification

For a declared equality of \(u\) source units and \(v\) parent units, multiply a duration by \(v/u\) and a native transfer rate by \(u/v\). The amount per interval is unchanged. The converter rewrites the expression tree for time, the step, ramps and gates. It keeps the original rate address for public readings, information delays and clipping. A separate transfer has the parent rate dimension. It scales material delays, measurement windows, integral thresholds, event times, timing contracts, dwell times, drift rates and variant snapshots. The converted JSON is ordinary model source. If initialization reads time, keep its generated conversion constant fixed.

Milliseconds, seconds, minutes, hours, days and weeks have exact fixed ratios, including documented spelling variants. Custom or calendar periods require two positive whole counts up to one billion each. Only declare one month equal to 30 days if every period in the simulation follows that convention. Source and parent must share a starting instant. The search rejects near matches whose accumulated phase would drift, and requires a common step within 20,000 parent intervals. Conversion refuses stochastic equations that would change their stream. Changing a path or seed can affect a random model on matching units. Freeze inputs when comparing designs.

For positive integer step numerators on any common denominator, their greatest common divisor gives the coarsest common refinement. [Seven Lean statements](../../kernels/structure/Clock.lean) prove alignment, necessity of the subdivision factor, minimality, rejection over budget, preservation of boundaries, transfer invariance and accumulation for exact arithmetic. The TypeScript decimal search and the numerical solver are checked separately.

Replay compares every original signal, all timestamps, boundary rates, material in transit, delay outputs and measurements. The absolute difference is divided by the largest of one and the magnitudes being compared. All normalized differences must be at most 10⁻⁸. Decisions must also agree. The library test uses one model month equal to 30 fixed days. Its [recorded result](review/system-clocks.json) covers 45 systems, 90 cases, 528 event attempts and 3,384,478 numeric comparisons. The largest normalized discrepancy is under 1.91 × 10⁻¹².

A second implementation integrates temperature directly and derives the queue from arrivals minus completions. The simulation instead integrates stored heat and separate stocks for waiting and completed cases. At 30, 15, 7.5 and 3.75 seconds, all four connection choices match the independent calculation across 129,744 values within 3.87 × 10⁻¹¹ in absolute terms. Each run checks conservation of work. At the finest step the fully connected model finishes 22,570.440 cases.

```sh
node scripts/verify-clock.mjs
lean -j1 -DwarningAsError=true kernels/structure/Clock.lean
npx vitest run tests/unit/clock-review.test.ts
```

Each model is subject to the normal sample, definition, depth and transfer limits. Standalone and combined checks each have a six-million-work ceiling. The connection study reserves the upper cost of the remaining subsets before launching. A study too large for all combinations can still show the main before and after comparison. Narrow the parent boundary, shorten the window or reduce selected signals to examine joint effects.

## Compact agent exchange

Use the studio profile and `systems:read`. Discover the prefixed `pipes_inspect_assembly` name through Admetos. Use `inspect_assembly` directly on the application. Supply version IDs from the current workspace in place of the two example names.

```json
{
  "source": "compute",
  "view": "structure",
  "structure": {
    "clock": {
      "request": {
        "child": "radiator",
        "signals": [
          { "from": "rise", "to": "pool.rise" },
          { "from": "pool.heat", "to": "load" }
        ]
      }
    }
  }
}
```

| Goal | Field inside clock |
| --- | --- |
| Find possible connections | Set `show` to `signals` before adding chosen pairs to `request.signals`. |
| Choose the boundary | Set `request.path`, optional `id` for the new instance and `all` for shared copies. For a standalone conversion use only a target and optional equality in the request. |
| Pin the review | Keep the summary's `expected` alongside the request. A changed parent, child, ratio or placement requires a fresh review. |
| Inspect evidence | Use `cases`, `rates`, `parent` or `measurements`. Start at `limit:4` on the outer request. Pass the returned `next` as `offset`. |
| Read the chart | Use `trace` and set `index` to the numeric signal returned in the measurement row. |
| Explain a reading | Use `effects` or `combinations` with `expected` and zero-based `measure`. In this case `2` selects completed cases. The lowest mask bit is the first signal. |
| Record the numeric result | Use `tracking` with the same measure and expected value. Save only `packet` for [local MLflow](../../connectors/mlflow/README.md#connection-effects). |
| Save a reviewed draft | Request `patch` with `expected`. A designer sends the same source and the returned patch alone to `save_assembly`. The service reconstructs the result before saving. |

The unformatted example patch is 224 bytes. The two-way model occupies 6,212 bytes. The receipt identifies the recipe and model snapshots. It conveys no authorization or signature. Confirm the saved ID against the reviewed result and continue through the normal review and release process. Local downloads can contain sensitive numeric evidence. Keep them within the approved workspace.

## Design sources

- Gomes, Thule, Broman, Larsen and Vangheluwe, [Co-simulation: State of the art](https://arxiv.org/abs/1702.00686), sections 4.2 and 4.3. The distinction between exchange boundaries, internal steps and algebraic loops motivates explicit alignment and the resolution check. Fabric1 uses a single assembled solver here. It does not exchange data between independently running simulators.
- The [FMI 3.0.2 specification](https://fmi-standard.org/docs/3.0.2/), section 2.4.3, describes explicit unit definitions and conversion factors. Fabric1 uses symbolic dimensions at the public port and a fixed ratio for time. This feature does not implement FMU import or the FMI runtime.
