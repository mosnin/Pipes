# Shock response

[Try the replenishment network](https://docs.admetos.si/pipes/lab#/studio?example=supply&view=response) · [Operator guide](https://docs.admetos.si/pipes/transients) · [Agent procedure](../../src/skills/measure-transients/SKILL.md) · [Numerical checks](review/response.json)

A supplier can run out of headroom even if all four sites eventually return to their usual backlog. Run the example, select Supplier, then compare the time of its highest backlog with the time of the largest combined disturbance. Review shows which runs breached the actual supplier target. The peak response limit and the system targets answer different questions.

## What the example measures

One reusable site definition sits inside two regional systems. The retail system contains a store and distribution center. The production system contains a factory and supplier. Each site has its own state, inputs and constants. The signals cross the parent boundary through ports. A positive backlog deviation produces additional orders upstream.

The four deviations from 100 items satisfy `dx/dt = (-I + 3N)x` in days. Here `N` is a one-step lower shift. All eigenvalues are −1. The shift couples stages in a single direction and the matrix is non-normal. Its matrix exponential is `exp(-t) (I + 3tN + (3t)^2 N²/2 + (3t)^3 N³/6)`. It can grow over a short interval even though every deviation eventually decays. The model illustrates propagation in a stylized linear cascade. It has no calibrated purchasing, capacity or transport policy.

| Quantity | Result under the default settings |
| --- | --- |
| Stocks and outputs | All four backlogs, each scaled by ten items |
| Change | At day 2, distributed across sites with scaled Euclidean length one |
| Strongest single source | About 6.406 times the original scale in the local estimate |
| Joint peak | About 6.784 times the original scale on day 4.775 |
| Supplier maximum in the positive replay | About 164.062 items on day 4.875. Its limit is 145 |
| Return to band | Day 12.975 with at least one day within 0.1 through day 16 |
| At the end | About 0.009943 times the original scale |

The solver estimates and replays the disturbance numerically. It does not use this closed form. The example has a separate analytic argument for decay. Recovery of an arbitrary model over a finite simulation cannot establish long-term stability.

## Design a test

1. Open Feedback or Behavior and choose Shock response. Choose Edit test to set the operating constants, optional controller scenario and shock time. A time must fall on a sample before the end of the source clock. Start with a deterministic model. Supply a fixed forcing trace when comparing scales and time steps.
2. Choose one to eight visible stocks and a physical amount for each. The solver adds the change before observing that instant and sampling the controller. It retains hidden delay states and prior history. This is an external change in state. It can add material to an otherwise closed system.
3. Choose one to sixteen observed signals and their scales. Include a rate, computed response or agent rule when it matters. Match sources uses the same stock set and scales. Only that matched test reports state amplification. Different input and output sets produce a scaled input-to-output response.
4. Define the limit, recovery band and minimum dwell before inspecting the result. A replay exceeds the limit at the first sample strictly above it. The final return must remain at or below the band through the final sample for at least the declared dwell. Always inside, still outside, insufficient observation time and returned are distinct outcomes.
5. Compare Mix + with Mix −. Inspect each row for the signed change in physical units and the time of its greatest absolute change. The combined peak and individual peaks need not coincide. Use Coupling to inspect instantaneous effects by source and how well combinations can be distinguished over time.

### One direction cannot cover every interaction

Choose Local peak to replay a fixed direction selected at the largest estimated local gain. The dashed local peak curve can use a different direction at each time. Fixed mix uses one direction throughout. Least visible uses the weakest direction over the observed window. For Custom mix supply one signed weight per source. The solver divides each weight by the Euclidean length of the weight vector before multiplying by the source scale. Thus weights 3 and −4 become 0.6 and −0.8. Each test replays both the selected vector and its opposite at full magnitude.

If the output is `(a - 5) * (b - 5)` and both stocks start at five, moving either one alone shows no change. The whole local sensitivity matrix is zero. With two or more sources the default then tests equal weights together, revealing a change of 0.5 for unit scales. The custom mix above produces −0.48. A different interaction could still vanish in both tests. Repeated singular values allow more than one leading direction. The implementation picks a deterministic representative.

## Computation

Let `s_i` be a stock scale, `q_j` an output scale and `h` the probe fraction. Each run starts from the same source, settings and controller. Let `y_j(±h s_i,t)` denote an output after changing only source i. For every post-shock time, including the shock sample, form

```text
J[j,i](t) = (y_j(+h s_i,t) - y_j(-h s_i,t)) / (2 h q_j)
G(t)      = transpose(J(t)) J(t)
gain(t)   = sqrt(largest eigenvalue of G(t))
```

The fine clock and half-sized probes define the displayed estimate. A cyclic symmetric Jacobi solver acts on at most eight columns. The largest singular value gives the local maximum over unit Euclidean inputs at that sample. For a chosen unit direction d, the linear prediction is `J(t)d`. Replay measures `(y(t) - baseline(t)) / q` component by component. These are different computations, including for a switched or nonlinear model.

The whole-window matrix is the trapezoidal time average of `G(t)`. Its eigenvectors are orthogonal directions in scaled source coordinates. The square roots of the eigenvalues are their root mean square responses. Visibility counts values strictly above `max(1e-10, 1e-6 * largest RMS)`. This is a numerical resolution rule for selected sources and sensors. It cannot certify observability of every hidden state, and it does not estimate real measurement noise.

### Quality checks

- Repeat the nominal baseline and signed probes at the original step and half step. Repeat the fine probes at half amplitude. Replay both full directions at both time steps. Four sources cost 30 simulations. Full-scale single-source tests reuse the two signed probe pairs. No campaign can exceed the shared study work limit.
- Compare trajectories at the same physical times. Compare the two local peak estimates, baseline drift, response columns, full replays, probe size and sign, and the full replay against the local prediction. Baseline drift is in output scales. Relative comparisons have an absolute floor of one scaled unit. The default review threshold is 0.02.
- Preserve model target failures even when the numerical checks agree. Flag changed controller events, failed obligations, unavailable resources, protected stocks below zero, loss of numerical precision and disagreements about limit or return classification.
- At a transport discontinuity the solver retains left and right values at the same source timestamp. Runge–Kutta closes the preceding interval with the left limit. The arriving observation uses the right limit. Off-grid events still have sampling error. Inspect a refined clock before interpreting their timing.

## Exchange with an agent

Use the studio profile and `systems:read`. Ask `simulate_assembly` for a plan first. Send the same source, optional patch and settings on follow-ups. Put the returned `fr_` ID in `response.expected` so a source or test change forces a new plan. An explicit spec contains its own operating settings and exercise. The optional `mix` is either `"least-visible"` or an object keyed by every stock path.

```json
{"source":"supply","response":{"view":"plan"}}
```

Request the summary before any detailed reruns. The effects and trace views accept a sign. The trace view takes a top-level watched path and 2 to 256 samples. The matrix view accepts a zero-based fine index from the shock. Sources, effects, trials and changed events support pagination. The response test is read only and issues no runtime commands.

```json
{"source":"supply","path":"sourcing.supplier.orders","samples":8,"response":{"view":"trace","sign":"plus"}}
```

Replay exports contain the source digest, normalized specification, response plan ID and expected result checksum. Import verifies the source and plan, simulates again, then compares the result. A changed solver or floating point implementation may cause an exact checksum mismatch. The file is unsigned and supplies neither identity nor authority. Save the source separately and protect exports. CSV carries validated signal paths, nominal values, signed changes and the local prediction, without untrusted names or formulas.

## Reproduce the independent checks

```sh
npx vitest run tests/unit/system-studio-response.test.ts
STRUCTURES_PRO=../structures-pro node scripts/verify-response.mjs
```

The [runner](../../scripts/verify-response.mjs) uses a pinned Structures Pro checkout. The [Python reference](../../scripts/response-oracle.py) independently evaluates the weighted shift exponential and applies NumPy SVD directly to the propagator and the stacked, weighted time samples. With seed 390217 there were 7,746 simulations across the sample, 256 networks and a two-tank observation test. There were 111,688 post-shock fine samples in the network sweep. The largest signed trajectory error divided by that trajectory's largest reference magnitude was below 6 × 10⁻⁸. All 256 network ranks and 2,048 independent matrix ranks agreed. Zero matrices use an absolute comparison. See the [record](review/response.json) for versions and errors.

In the tank experiment, two equal and opposite disturbances produce the same combined level but call for draining different tanks. Structures Pro finds no common intervention from the total. An individual level before commitment makes the choice possible. A late reading does not. This finite decision experiment has no authority over physical equipment.

## Research and design

- [Himpe and Ohlberger, A Unified Software Framework for Empirical Gramians](https://arxiv.org/abs/1301.6879) and [Himpe, emgr](https://arxiv.org/abs/1611.00675) motivate trajectory-based observation checks. Fabric1 uses scaled centered differences and a finite, time-averaged sensitivity Gramian.
- [Tarnowski, Transient amplification in balanced neural networks](https://arxiv.org/abs/2011.08215) illustrates why decaying modes can still yield substantial transients. The example here uses a separate four-stage cascade.
- [Tedrake, Lyapunov analysis](https://underactuated.mit.edu/lyapunov.html) distinguishes finite simulation from a stability argument.
- The pstack principles [Explain the number](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/principle-explain-the-number) and [Attack the premise](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/principle-attack-the-premise) informed the independent comparison, unit checks and example with zero local sensitivity. No external code runs in the application for these checks.
