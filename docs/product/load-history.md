# Replay a load history

Two instruments use the same correction design. A constant input leaves both inside their error limits. A timed reversal sends one over its limit. The distinction matters whenever a system accumulates earlier inputs and the sign of their effect can change.

[Open Rotating frames](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=stability&panel=histories) or open Stability → Propagation on a saved model. Use Edit loads, set the rate bounds and deviation limits, preview and choose Use in model. Choose Load histories for the signed analysis. The [feedback comparison](propagation.md) is a useful first check for larger models.

## The question

Compare two trajectories of the same fixed affine model from the **same initial state**. The disturbed trajectory receives an additive vector of independent rates. The difference z satisfies

```text
z'(t) = A z(t) + u(t)
z(0) = 0
|u_j(t)| ≤ b_j
|z_i(t)| ≤ L_i    for each monitored state i
```

Each b is in units of its state per model time. L is an absolute deviation in the state’s own unit. An omitted rate is zero. An omitted limit leaves the state unmonitored. A zero limit permits no deviation. A bound on error alone says nothing about absolute levels. Re-evaluate the nominal trajectory after a design change.

Use 1–16 fixed affine stock or finite lag states. A completely zero dynamic matrix has no scale for the default time step and is rejected. Instantaneous switches, saturated actuators, lags with a complete transport history and input constraints coupling multiple channels need their own models. The analysis permits instantaneous reversals and independent measurable rate deviations. A physical input that also has a slew limit may be unable to reproduce a reported violation. Check the input against its actual operating constraints before acting. The exported replay does not dispatch commands.

## Replay the two instruments

Each instrument contains two reusable velocity channels and rotates at its own angular rate. The left frame uses ω = 0.5 per second and the right uses 0.75. The disturbance on each x rate can vary independently from −1 to +1 m/s². Both y rates receive zero extra input. The x and y limits in m/s are (0.82, 0.45) and (0.78, 0.55).

1. Select `left.x.error`. The first strict witness on the default grid uses −1 through the first 11 cells, then +1 through cell 61. The switch is at 0.6875 s. The resulting error exceeds 0.820402 m/s at 3.8125 s. The other instrument receives zero in this replay. Choose Near limit to see the small difference. Lines between samples are visual guides.
2. Refine twice. This keeps the 32 s horizon. Every allowed input satisfies this coordinate through 3.75 s. A switch at 0.625 s produces a strict breach at 3.765625 s. The earliest violation can lie between the two times. Replay to horizon constructs a different sequence to maximize the selected target at the end.
3. Choose Peaks. Every constant input stays under 0.818 m/s. A changing input can exceed 0.834 m/s. The bands refer to peaks through each time, so different points can use different input histories.
4. Reset the grid. In Settings, use 64 divisions and a budget of eight. The first two trials fail. Raising `left.x.decay` from 1 to 1.03125 in the third trial brings all four monitored states within their limits. The right instrument stays unchanged. Preview setting reassembles the whole model. Use in model changes only the local draft.
5. In Evidence, inspect the incoming rate contributions, final deviations and digest. Export history includes the model, grid, optional search and result. Opening that file recomputes the evidence. Review it before replacing a draft. Use Fractions for exact boundary comparisons.

## Why a changing rate can do more

For a target i and duration T, linear superposition gives

```text
z_i(T) = Σ_j ∫₀ᵀ [exp(A s)]_ij u_j(T−s) ds

varying peak through T = Σ_j b_j ∫₀ᵀ |[exp(A s)]_ij| ds
constant peak through T = max_{0≤t≤T} Σ_j b_j |∫₀ᵗ [exp(A s)]_ij ds|
```

For a fixed target time, an independent rate can follow the sign of its impulse coefficient in **reverse lag order**. Negating all rates reaches the negative extreme. The varying envelope is nondecreasing. For constant inputs, cancellation can make the peak earlier than the end of the interval. No single history has to realize all target peaks simultaneously.

For the default left frame the x impulse is exp(−t) cos(ωt). Direct integration gives the all-time peaks

```text
p = π / (2ω)
constant = (1 + ω exp(−p)) / (1 + ω²)
varying  = (1 + ω / sinh(p)) / (1 + ω²)
```

They are approximately 0.817286 and 0.834636 m/s. This continuous-time example is an independent check on the general procedure. The induced peak-gain viewpoint also informs [Balakrishnan and Boyd, On computing the worst-case peak gain of linear systems](https://web.stanford.edu/~boyd/papers/wc_ell_one.html). Their discrete problem and the interval implementation here have different assumptions.

## How Fabric1 encloses the answer

1. Choose the largest power-of-two step h with h‖A‖∞ ≤ 1/8 and divide it by 2 to the power of the refinement level. The result uses 64–4096 cells in powers of two, with count times the cube of the state count at most 1,500,000. Increasing count alone lengthens the horizon. Doubling count and increasing refinement by one preserves the horizon.
2. Compute interval enclosures of the transition, the whole-cell mean impulse and the impulse at any time inside the first cell. Round every signed operation outwards on a 144-bit fractional grid. After Taylor order 28 the row norm of the omitted terms is at most 2/(8²⁹ 29!). A missing directed path makes an entry exactly zero at every time.
3. Advance by binary powers. The absolute mean of each cell is a lower bound for its mean absolute value. A staircase input achieves that lower bound, taking zero if a sign cannot be decided. If a cell has a fixed sign throughout, its absolute integral equals the absolute signed integral. Otherwise use the cell’s upper magnitude. For a constant input retain the signed prefix and bound partial prefixes inside every cell.
4. Reconstruct the input in forward time. Combine the interval responses of consecutive blocks and replay every state. A reported breach needs the final interval’s lower end strictly above the limit. The safe time uses a simultaneous upper bound on every earlier instant for that target. Refinement does not promise an exact physical crossing time.
5. For the all-time varying response H, a nonnegative finite-horizon upper bound L and M = |exp(AT)| give H ≤ L + MH componentwise. If the upper row norm q of M is below 1, the geometric series converges. Begin with max(L)/(1−q), account for disconnected states, then tighten with eight positive substitutions. Use the bound on MH for the remaining tail. The all-time constant bound also uses the absolute signed response at T. If q is at least 1, a missing tail leaves only a finite result, unless a breach has already been established.
6. Check one setting at a time in increasing fractions of each declared range. Recompile the entire assembly and its grid at each trial. Stop on a verified choice, the requested budget, the work limit or the last trial. A smaller invalid or unresolved trial prevents a claim of minimality. The order compares fraction of range, never operating cost or combinations of changes. The time step can change when the matrix changes. Only all-time guarantees pass the search.

| Status | Interpretation |
| --- | --- |
| `within` | The upper bound covers all time for every declared limit. |
| `breach` | At least one allowed input strictly violates a limit. Read the specific target and horizon. |
| `finite` | Every time through the horizon is covered. The unobserved tail remains unknown. |
| `open` | An upper bound exceeds the limit without a strict witness. |
| `unrated` | There is no limit to check. |

The summary lists the state indices in `requires_change` only if the constant bound is within the limit for all time and the changing input has a strict breach. Read the individual rows when combining multiple statuses.

## Requests for people and agents

Use an Admetos session with `systems:read`. Pass the following to `inspect_assembly`. Replace the example source with a real authorized system. Remove search for the smallest first response.

```json
{
  "source": "drift",
  "view": "structure",
  "structure": {
    "histories": {
      "grid": {"target": 0, "count": 512, "refine": 0, "stop": "first"},
      "search": {"divisions": 64, "budget": 8}
    }
  }
}
```

Use outer offset and limit for paged detail. Repeat the checked grid, optional search and summary’s `expected` inside `histories`. Choose one `show` value.

| Query | Evidence |
| --- | --- |
| `states`, `range`, `terms` | Coordinates and limits, one exact target, or per-source contributions |
| `pattern`, `trace`, `final` | Signs for half-open tick ranges, signed target samples, or all final states |
| `samples`, `kernel` | Finite peak bands, constant bounds and the numerical settings |
| `trials`, `forecast` | Search attempts and all-state forecast for the selected setting |

Use only the returned `selection` inside `histories` for a preview. It binds the original release ID, grid, search and report ID. For detail on that candidate, add its own expected and show. A requested save needs `systems:design` and `save_assembly` with the original source, `patch.loadHistory.selection` from the search and `patch.loadHistory.checked` from the preview. Changed inputs and stale evidence fail closed. Saving never authorizes a deployment, actuation or external dispatch.

The local revision keeps the reviewed grid and search when you open a record. A saved system retains its load plan. Keep the exported JSON to reproduce the analysis independently of the session. The 3 MiB file includes model data. Protect it at the same level as the source. Digests check consistency and do not establish authorship.

## Reproduce the checks

Run from the repository with dependencies installed and Python mpmath available.

```sh
node node_modules/vitest/vitest.mjs run tests/unit/load-history.test.ts
python3 -B scripts/verify-histories.py --cases 4096
python3 -B scripts/verify-history-networks.py --cases 1024
lean -DwarningAsError=true kernels/structure/LoadHistory.lean
```

The first independent check compares continuous analytic peaks on 4,096 damped rotations, including unequal axes and either direction. It checked 1,064,960 sample bounds, 5,438 tail enclosures and 1,804 strict crossing replays. The second uses augmented high-precision matrix exponentials on 1,024 signed networks. It checked 3,580 state rows at 935,424 quarter steps across the run, with 371 exact zero upper bounds. Numerical tests can expose errors but cannot prove the general continuous bound. The Lean 4 file verifies 13 algebraic statements about discrete inputs, block composition, bounds and the geometric argument under explicit assumptions. It does not verify the numerical implementation or the ODE compiler.
