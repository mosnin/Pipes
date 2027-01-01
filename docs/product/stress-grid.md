# Stress test an installed system

[Two dispatch regions](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=tuning&panel=stress) · [Crane under load](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=tuning&panel=stress) · [Read-only agent skill](../../src/skills/stress-test-a-system/SKILL.md)

A shared controller can couple two otherwise independent teams. Delaying either team's report may cause little harm. Delaying both changes what the controller sees and how much work it assigns. The stress test changes inputs together, finds a case the proposed design misses, then tries again with that case included. It keeps a separate test in reserve.

## Reproduce the failure

1. Open Fleet dispatcher. In **Checks → Tuning → Stress**, choose **Two regions**. The east and west regions use copies of the same three-stage definition. Each has a queue, a monitor and a pool of agents. The shared controller sees the average report. The limit is 1.5 tasks above the operating point in either queue.
2. Review the test plan. Each of the two report offsets takes three values. The base already accounts for zero on both axes. This leaves eight joint tests. A separate pair stays outside the search. A phone shows the table under **Plan**.
3. Select **Run search**. On the first pass, setting just one offset to −0.5 yields a peak of about 1.29 tasks. Setting both to −0.5 gives 2.34. Choose Grid 8 to see why that condition joined the design.
4. Select **Wider test**. It replaces the study inputs. The monitor offsets now take 0, −0.55 or +0.25. Run again and compare the three passes. The first failure moves Grid 8 into design. After the next search Grid 4 is the largest remaining miss. The third candidate meets all twenty replays over 24 hours. Look at the two growing feedback modes.
5. Choose **Require decay and rerun**. The selected gain changes from 8.92622 to 7. All six modes decay in every tested condition. Open **Feedback modes** to compare the original and proposed settings. Review the gain and the replay table before applying it to a draft.
6. Export a named review. Use **Check file** on the same source to reconstruct the search. The settings in the file cannot bypass a failed replay or a changed receipt. Keep the review private. Export **Metrics JSON** separately for [local MLflow tracking](../../connectors/mlflow/README.md#stress-grids-and-feedback-stability).

| Dispatcher study | Additional design cases picked in order | Selection and screening | Replay | Result |
| --- | --- | ---: | ---: | --- |
| Two regions | Grid 8 | 42 | 58 | Meets the window. Two growing modes. |
| Wider test, one revision | Grid 8 | 29 | 58 | Held. Grid 4 fails at both time steps. |
| Wider test, two revisions | Grid 8, Grid 4 | 66 | 58 | Meets the window. Two growing modes. |
| Wider test, decay required | None | 13 | 58 | Meets the window and fixed-input decay checks. |

## Design a test for a different system

- Use [Design tuning](design-tuning.md) to choose up to twelve adjustable settings. The grid can change one to six other inputs. Include the nominal value of each to see isolated disturbances. A factor can have one fixed, non-nominal value. Up to sixteen distinct additional combinations are allowed.
- Treat each case as one assignment over **all** installed paths. A change to one copy and an independent change to its neighbor define a third, joint case when applied together. Reject duplicate levels, duplicate assignments and any overlap with an adjustable copy of a tuned setting. Reserve at least one separate assignment. Pick a new reserved input when an earlier test informs a changed design.
- Use **Maximum revisions** to control the number of restarts. Zero preserves the original search and runs every paired test. The base always remains. Up to four other cases can drive the search, including any already specified in **Cases**.
- Separate a decision about a finite horizon from a requirement that perturbations decay. **Report decay** is advisory. **Require decay** refuses a candidate with a growing mode, a mode on the imaginary axis or an unavailable classification. Selecting this mode can also trigger a change when the original readings already pass. A fixed affine analysis cannot establish decay for timed switches, resets or unsupported nonlinear rates.
- A finite product covers exactly the combinations tested. Use targeted adverse cases for gaps between levels. **Focus on corners** is useful when a specific argument establishes that extrema occur on the boundary. The same conclusion need not hold inside a nonlinear system.

## How a pass works

The designer starts at the referenced source. A bounded search uses the base and its current design cases. After it meets the requested conditions, the screen can run the remaining grid points at the original step. It selects the largest relative miss, using the first grid slot on ties. That assignment becomes an additional design case in a new search from the same source. Every earlier design assignment remains. Invalid simulations and protected behavior have separate diagnostics. A failed or incomplete final replay keeps the candidate out of the draft.

The verification allowance is set aside first. Given $N$ total conditions, the study reserves $4 + 6(N-1)$ credits to compare the original and frozen candidate at both time steps. The original coarse readings from a screened grid point can be reused in its final comparison. A later candidate still pays for a fresh screen. At most 128 credits and six million units of model work are available. The feedback checker has separate arithmetic limits. Exhausting the search allowance does not prove infeasibility.

For the wider example, three searches cost 7, 14 and 30 credits. Their two screens cost 8 and 7. The final replay costs 58. Total cost is 124. Limiting revisions stops further selection. A final replay still covers all conditions, including points that never joined the design. The half step and reserved assignments never enter the search objective. Deliberately choosing a later range from a held-out result consumes that evidence.

## Why 24 hours can mislead

For the shipped dispatcher all three time constants are one hour. Let $q_i,r_i,p_i$ denote signed backlog, report and pool deviations. A dot denotes change per hour. The shared command is $g(r_e+r_w)/2$.

$$
\dot q_i=-q_i-p_i,\qquad
\dot r_i=q_i-r_i,\qquad
\dot p_i=g(r_e+r_w)/2-p_i .
$$

The difference system has three eigenvalues at −1. The mean follows the cubic $(s+1)^3+g=0$. For positive gain the oscillating pair has real part $\sqrt[3]{g}/2-1$. At 8 it persists. Above 8 it grows. Holding one neighbor fixed halves the effective loop gain and can miss this behavior. Always inspect the coupled installation.

In this example the initial queue offsets are 1 and 0 and both pools start at zero. Let $m$ be the mean initial report and $a=\sqrt[3]{g}$. Set $w=\sqrt3 a/2$, $c=(1/2-am)/3$, $d=(1+am)/3$ and $f=-2wm/3$. The two backlog trajectories are

$$
q_{e,w}(t)=e^{(a/2-1)t}\left(d\cos(wt)+f\sin(wt)\right)+c e^{-(1+a)t}\ \pm\ \tfrac12 e^{-t}.
$$

Each value at a fixed time depends affinely on the mean report. Checking both means at the endpoints therefore bounds every mean between them for this specific linear model. This argument relies on the stated initial conditions and fixed coefficients.

[Independent calculations](review/refinement.json) compare 440 readings across 92 cases with that closed form. Maximum discrepancies are below 0.000068 tasks at a step of 0.05 hours and 0.0000042 at half the step. The script evaluates the endpoints of [−0.55, 0.25] every 1/512 hour and reports the linear interpolation allowance $\sup |q''|h^2/8$. For gain 8.92622 a sampled value reaches 1.50738 tasks at 25.140625 hours, beyond the simulated horizon. At gain 7 the largest sampled value in the first 24 hours is 1 task, the interpolation allowance is below 0.0000032 and the amplitude bound after 24 hours is below 0.214. These are floating-point diagnostics. The decay sign comes from a separate exact arithmetic check of the affine rates. Neither calculation establishes physical safety.

## Agent and evidence boundaries

The [skill](../../src/skills/stress-test-a-system/SKILL.md) includes the exact request. With `systems:read`, use `inspect_assembly` and set `view` to `structure`. Supply only `structure.tuning`. At Admetos use the installed `pipes_inspect_assembly` definition. Tools may be absent or restricted on a given installation.

| tuning.show | What the agent receives |
| --- | --- |
| `plan` | Input and replay counts, credits and revision room. No dynamics, review receipt or write authority. |
| `brief` | Cost, proposed moves, promoted slots, first failure, feedback issues, source and receipt in one read. |
| `passes`, `screen`, `grid` | The sequence of decisions, per-pass conditions and final assignment results. Slot 0 means Grid 1. |
| `stability`, `cases`, `findings` | Fixed-input modes, paired checks or single measurements. |
| `tracking` | Numeric v2 packet. It omits names, source, input values and credentials. |
| `patch` | Only with a matching review receipt and an eligible proposal. A separate designer can call `save_assembly`. |

Use the same request and `expected` when reading results. Each call recomputes the review. A changed source, branch of the study, feedback rule or assignment invalidates the old receipt. For pages use outer `offset` and `limit`. Prefer one brief and a focused follow-up. A reviewed version still requires separate permission for publication and execution.

## Reproduce and challenge the result

```sh
node scripts/verify-refinement.mjs > /tmp/fabric1-refinement.json
cmp /tmp/fabric1-refinement.json docs/product/review/refinement.json
lean -j1 -DwarningAsError=true kernels/structure/Refinement.lean
node node_modules/vitest/vitest.mjs run tests/unit/tuning-exchange.test.ts
(cd connectors/mlflow && python -B -m unittest test_tuning)
```

[Lean 4](../../kernels/structure/Refinement.lean) checks the partition, isolation of reserved cases, progress under promotion, final coverage and credit arithmetic in the abstract exchange model. It also proves the endpoint implication when a value is a convex combination at every sample. The proof assumes a correct encoding and affine combination. The TypeScript and the floating-point trajectories are checked separately.

The design adapts three ideas.

- [Solar-Lezama et al., Combinatorial Sketching for Finite Programs, §5.4](https://people.csail.mit.edu/asolar/papers/asplos06-final.pdf) motivates adding a concrete counterexample to the next synthesis problem. Here the screen is deliberately finite and the search is bounded.
- [Gorissen, Yanıkoğlu and den Hertog, A Practical Guide to Robust Optimization](https://arxiv.org/abs/1501.02634) separates uncertainty choices and decision timing. An installed gain stays fixed across the conditions it must handle.
- [Tsang, Shehadeh and Curtis, An inexact column-and-constraint generation method to solve two-stage robust optimization problems](https://arxiv.org/abs/2207.03291) motivates disciplined separation of candidate improvement and challenge testing. This implementation reports measured outcomes and work. It makes no global optimality claim.
