# Feedback stability

[Try Fleet dispatcher](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=stability) · [Agent skill](../../src/skills/check-stability/SKILL.md) · [Shock response](transients.md) · [Signal planning](signal-planning.md)

A dispatch team combines reports from two regions and moves spare agents to clear backlogs. Each region tracks its targets when the other holds steady. When both respond, their delayed reports reinforce each other. An initially small disturbance grows. How much can the team increase its response before losing stability?

**Stability** in System studio checks this question over an unlimited time horizon for continuous affine systems at fixed settings. A new component, a different connection and a change in a time constant can each alter the answer. The check works on the mounted system, including each occurrence of a reused definition.

## Reproduce the failure

1. Open **Checks → Stability**. **Dynamics** starts with the full system at gain 10. Two modes grow and four decay. Move the time cursor. The solid line shows the east backlog after adding one task in the east. The dashed line holds west state deviations at zero. After 24 hours the two offsets are about 1.4866 and −0.011374 tasks.
2. Open **Coupling**. Select a cell to inspect the rate changed by a one-unit change in its column. Open East or West to isolate a boundary. Each has three decaying modes. Return to the full system and compare groups. Growth first appears when both regions participate.
3. In **Range**, inspect [0, 8) and (8, 16]. Test exactly 8. Two modes lie on the imaginary axis. In this example their oscillation persists. Test 6. All six modes now decay. For both mathematical boundaries use **Plan**, enter −4 as the lower bound, then **Check plan**.
4. In **Evidence**, check the equilibrium, characteristic polynomials and signs. Export a certificate for the exact calculation. A replay carries the version and plan. Use **Export CSV** in Dynamics to keep the response to one disturbance separately.
5. After reviewing a new value on the full system, use **Keep settings** and save a version. Run its normal targets and test the largest anticipated disturbance. A decaying system can still overshoot. Change the system back with Undo before reopening an old replay.

## Why composition matters

Each region has three states measured in signed task deviations. With the stage times fixed at one hour, let q stand for backlog, r for the report, a for available agents in task equivalents and g for dispatch gain.

```text
dqᵢ/dt = −qᵢ − aᵢ
drᵢ/dt =  qᵢ − rᵢ
daᵢ/dt =  g (r₁ + r₂)/2 − aᵢ
```

Subtract the two sets of state equations. The dispatch term cancels, leaving a characteristic polynomial (s + 1)³. Add them and the dispatch term remains. The common polynomial is (s + 1)³ + g. Holding one region steady leaves (s + 1)³ + g/2 in the active region. This explains why inspecting two individual regions at gain 10 misses the growing modes.

| Gain | Common component | Difference component |
| --- | --- | --- |
| −1 | Zero root | Decay |
| 6 | Decay | Decay |
| 8 | Roots −3 and ±i√3 | Decay |
| 10 | Two roots with positive real part | Decay |

Strict decay requires −1 < g < 8. The equation counts units of work and its correction as signed offsets. Use a separate model for nonnegative staffing and nonlinear saturation.

## What gets checked

* The resolved equations take the form dx/dt = A x + b. The state vector includes stocks and each finite information or material lag stage. Algebraic ports and variables are substituted before extracting A. Material in transit contributes state in its own units. A finite transport pipeline would need its history. Hidden equations, variable clamps, changing inputs, lookup tables and nonlinear rates are outside this test.
* Two trajectories with identical settings have a difference y satisfying dy/dt = A y. All initial differences decay exactly when all eigenvalues have strictly negative real part. The counts include multiplicity. A mode on the axis rules out strict decay. Repeated axis roots can also give polynomial growth. Check Ax + b = 0 separately for the whole-system steady state.
* Isolating a boundary holds the omitted **deviations** at zero. Every instantaneous path still transmits its signal. This selects a principal submatrix. Unplugging wires or running the original definition with default inputs answers a different question.
* At one boundary the groups are its own states and each direct child's complete subtree. Up to six groups, check all nonempty combinations. An inclusion-minimal failure has no smaller failing subset. A larger set can restore decay, so a failed subset never eliminates its supersets. Above six groups, select combinations directly. An incomplete search cannot establish minimality.

## How to check the math

1. Split A into strongly connected blocks. In each block choose a positive common denominator L. Compute the monic p(s) = det(sI − LA) by exact Faddeev–LeVerrier recurrence. Positive scaling preserves the side of the imaginary axis. The last matrix of the recurrence must vanish.
2. Use fraction-free Bareiss elimination to obtain leading Hurwitz determinants Δⱼ. The Routh signs come from 1, Δ₁, Δ₂/Δ₁, … . When any determinant vanishes, compute its first nonzero coefficient for p(s + ε) and p(s − ε) using exact interpolation. The degree in ε is at most j(j + 1)/2. For infinitesimal positive ε, the first count of sign changes gives growing modes. The other gives growing plus axis modes.
3. For one adjustable constant, require the selected matrix to depend affinely on that constant. Normalize the interval to t in [0, 1]. Use the union of possible couplings to form blocks. The last Hurwitz determinant of a block of order n has degree at most n times the smaller of the number of changing rows and changing columns. Each characteristic coefficient comes from minors multilinear in those rows and columns. Interpolate with a shared positive scaling.
4. Multiply the block factors, remove repeated factors and count roots with a Sturm sequence. Isolate distinct boundaries including endpoints. An interior root can leave both neighboring intervals stable. A vanishing determinant can also mean an opposite pair of roots away from the axis. Every root excludes strict decay. If a block factor vanishes identically, no strictly stable setting exists in that family. A sample in each open interval fixes its growing count because the spectrum varies continuously and an axis crossing requires a root. Exclude unresolved brackets when choosing commands. Recheck the precise decimal point used for a draft.

The plot exercises the model independently of its algebraic verdict. It checks the offset and columns against the simulator, then integrates one disturbance with classical RK4 at two step sizes. The response reports the finer values, peak estimates and the largest discrepancy at common times relative to each peak. The CSV holds 241 common plot times. A small discrepancy gives evidence of convergence for this experiment. It does not bound all intersample peaks. A test at a fixed setting says nothing about arbitrary sequences of changes.

Limits include 96 state coordinates, 20 per coupled block, degree 32 for the combined range polynomial, bounded exact arithmetic and a work budget. Narrow the range or isolate a smaller assembly when the computation stops. Treat every interruption as unresolved.

## Ask an agent

Use `systems:read` with `simulate_assembly`. The compact request is `{"source":"regulator","stability":{}}`. For an explicit range use this call.

```json
{"source":"regulator","stability":{"plan":{"settings":{"gain":10},"sweep":{"path":"gain","lo":0,"hi":16}}}}
```

Reuse the same source and plan with the returned `stability.expected` input on every follow-up. Read the value from the summary's `expected` field. Start with `show:"tree"` and `limit:3` at the outer level. Pass the returned `next` as outer `offset`. Use `subsets`, `range`, `matrix`, `proof`, `response` or `samples` for the specific evidence. The last requires a step from 0 to 240. A trace may give `duration` and one to sixteen distinct `pulses` with `input` and `amplitude`. Use `show:"file"` to return a compact replay. The pin covers the system and calculation. Record any requested trace separately.

Changing `scope`, `keep`, settings or bounds starts a new summary. The root uses an empty scope. Use absolute instance paths and `@` for locally owned states. To apply a new setting from a permitted workspace, first request a new summary with `plan:{"settings":{"gain":6}}` and the exact saved source. Check the full result. With `systems:design`, send `save_assembly` the same source and `patch.stability` containing that plan and its returned `expected`. The service reruns the calculation, rejects partial or nondecaying results and verifies the saved equations with the simulator. Check the new version's operating requirements separately. This change cannot issue a dispatch.

## Independent checks

From the repository root with dependencies installed, use a trusted certificate and an isolated environment for expensive symbolic work.

```sh
npx vitest run tests/unit/stability.test.ts
python3 scripts/verify-stability.py < certificate.json
node scripts/sample-stability.mjs | python3 scripts/challenge-stability.py
```

The certificate check uses SymPy to reconstruct the algebra from the exported rational matrix. Use Studio to verify the matrix belongs to the source. The generated comparison adds SciPy and NumPy. It checks 1,800 integer matrices with 7,806 modes and 420 parameter families against independent calculations. Numerical comparisons away from the axis supplement exact tests at degeneracies.

[The Lean calculation](../../kernels/stability/Fleet.lean) checks the reduction from the two amplitude equations and the open stability window under the stated real root-existence assumptions. From a compatible Mathlib checkout use `lake env lean -DwarningAsError=true /absolute/path/to/kernels/stability/Fleet.lean`. Checked with Lean 4.36.0-rc2. This example proof does not verify the system parser, TypeScript implementation, numerical trajectory or a physical installation.

Further reading includes Kinkhabwala on [hierarchical analysis of network stability](https://arxiv.org/abs/1308.4288), Barkovsky on [Hurwitz theory](https://arxiv.org/abs/1010.0784), the Illinois [Routh criterion](https://courses.grainger.illinois.edu/ece486/fa2025/documentation/handbook/lec07.html) and Tedrake on [Lyapunov analysis](https://underactuated.mit.edu/lyapunov.html).
