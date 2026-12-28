# Stability across handoffs

[Open Dispatch handoff](https://docs.admetos.si/pipes/lab#/studio?example=handoff&view=stability&panel=switching) · [Study a fixed setting](stability.md) · [Check a deadline](timing.md) · [Agent skill](../../src/skills/verify-handoffs/SKILL.md)

A service desk alternates between adding agents and processing work. Staffing reacts to the latest backlog. Processing uses the available capacity to clear the queue. Both assignments can run indefinitely without destabilizing the modeled service. Passing control back and forth too often amplifies disturbances.

**Regime changes** checks the timing of that exchange. The decision applies to a family of continuous, affine state equations connected by a directed graph. The analyst supplies one or more allowed exits per regime, or leaves a regime with no exits. A delay on the outgoing regime is its minimum hold. A regime can stay active longer, even permanently. Two to eight regimes can share a model. All preserve state when the settings change.

## Start with the two desks

1. Open **Checks → Stability → Regime changes**. The example has two instances of the same desk. Each contains a backlog and an agent pool. Use **Fixed settings** to verify that all fixed phase choices from 0 through 1 have four decaying modes.
2. On **Handoffs** start with one extra task in the east. Put the cursor at period 2. The deviation at the end of the first two hours is about −2.03003 tasks. After five complete hourly cycles it is about −25.6382 tasks. The sign names a side of the operating target. It does not mean an actual negative queue.
3. Select West under **Boundaries**. Its own dynamics admit arbitrary switching. Select East. It reproduces the growing cycle. These tests hold the outside state differences at zero. Return to the full system before adopting a design.
4. In **Holds**, compare 42 and 43 ticks. The system clock advances three minutes per tick. Repeating two holds of 2.1 hours still grows. A minimum of 2.15 hours guarantees decay for every allowed handoff, including unequal waits. This is the first sufficient shared floor on that grid with the other assumptions unchanged.
5. **Proof** shows the actual cycle, period matrix and a sign test. **Floor proof** shows the proposed energy matrices. Choose a regime and expand a pivot to inspect its bounds. Export a certificate for an independent calculation.
6. Choose **Test 2.15 h floor**. Check that the policy now gives verified holds. Use **Keep policy** to store that graph in the full system draft. Save a new version after review. A policy records the timing assumption. It cannot reschedule work, place orders or deploy controllers.

## Read the comparison

The blue line follows the selected cycle. The dashed line uses the same order of work with each short hold extended to the proposed floor. The horizontal coordinate counts periods. The clock above each curve gives its actual elapsed time. By period 10 the original service has run 10 hours and the guarded service 21.5 hours. The guarded deviation is about −0.89905 tasks. Waiting longer can cost throughput. Check service deadlines and capacity before keeping any change.

Use **Replay** to change the disturbed state, signed amount, cycle length and individual waits. Each departure must respect the directed edges and minimum hold, including the return to the start. A single entry holds a regime fixed. The graph plots sixteen equal subintervals per period. Signed log displays sign(x) log(1 + |x|). The cursor and CSV retain physical units. Peak readouts use the sample times. A different replay leaves the policy proof and its original witness intact.

Use **Policy** to add or remove a regime, edit a name, change the minimum hold or override any independent constants. A selected matrix cell permits the row to hand off to the column. An empty row can never leave. Start each regime from the base model's settings, then apply only its own overrides. All regimes are possible initial conditions. The model can retain a failing policy through its source for research. The reviewed save operation only accepts a changed whole-system policy after a fresh decay check.

## What the outcomes mean

| Result | Evidence | Limits |
| --- | --- | --- |
| Arbitrary switching | One quadratic energy strictly decreases for every listed rate matrix and every convex mixture of those matrices | Interpolating arbitrary parameters need not give a convex mixture of matrices |
| Verified holds | A decreasing energy for each regime plus a checked inequality for every allowed exit | Changing the allowed path, shortening a wait or resetting state requires another analysis |
| Growth on repeat | A specific legal cycle has a period multiplier outside the unit disk | Some directions can still decay, including the zero disturbance |
| Fixed regime fails | One regime can persist indefinitely with a growing or imaginary-axis mode | A neutral mode alone does not imply exponential growth |
| Inconclusive | The bounded search found neither a proof nor a failing cycle | Isolate a subsystem, change the assumptions or seek a stronger certificate |

All conclusions compare two trajectories under **the same regime sequence and switching times**. If their equations are dx/dt = Aᵢx + bᵢ, their difference satisfies dy/dt = Aᵢy. The offsets cancel even when the two regimes have different equilibrium points. Decay of this difference does not prove tracking of changing targets, safe peaks or absence of overshoot. State-triggered changes on different clocks, transport histories, reset maps, saturation and infinitely many switches in a bounded time are outside this test. The check uses the signed affine dynamics of [Feedback stability](stability.md), including finite stock and lag states. Up to ten active coordinates can participate.

## Check the example by hand

Write the two signed deviations as backlog and available capacity. For desk gain g the two rate matrices have diagonal entries −1 per hour. Staffing adds g times the backlog to the capacity rate. Processing subtracts g times capacity from the backlog rate. In the east g = 4. In the west g = 1.5.

```text
A_staff = [ −1   0 ]       A_work = [ −1  −g ]
          [  g  −1 ]                [  0  −1 ]

M(h) = exp(A_work h) exp(A_staff h)
     = exp(−2h) [ 1 − g²h²   −gh ]
                [ gh            1 ]
```

For each fixed phase p between staffing and processing the characteristic polynomial is (s + 1)² + g² p(1 − p). All its roots lie in the open left half plane. For hourly handoffs in the east, the growing eigenvalue of M is −(7 + 4√3) exp(−2). Its magnitude exceeds 1.88497. For the equal-hold cycle in that desk the sign of det(I + M) is the sign of 2 cosh(h) − 4h for positive h. This changes near 2.126799893 hours. The implementation separately checks growth at 2.126799 and decay at a floor of 2.126800 for the example. The graph proof covers unequal waits as well.

## How the proof works

* A fixed regime can run forever. Check each characteristic polynomial with the exact [Routh calculation](stability.md). One nondecaying regime is sufficient to rule out the guarantee.
* First seek P positive definite with −(AᵢᵀP + P Aᵢ) positive definite for all i. The energy V(y) = yᵀPy decreases at every time. Linearity extends this condition to every convex mixture of the matrices.
* Otherwise seek a positive definite Pᵢ in each regime with the corresponding decrease condition. For an allowed transition i → j after at least hᵢ, set Fᵢ = exp(Aᵢhᵢ). Require Pᵢ − FᵢᵀPⱼFᵢ positive definite. A longer wait factors into additional time in regime i followed by exactly hᵢ. The extra interval only decreases the starting energy. Finitely many strictly contracting exits give a uniform factor below one. A run with finitely many changes settles in its last regime. A run with infinitely many changes contracts after each switch.
* The search uses cyclic projections and, on small problems, central cuts in the trace-one space. It proposes symmetric forms on a dyadic grid. No approximate eigenvalue, optimizer tolerance or convergence claim certifies a decision. Outward-rounded arithmetic checks every matrix inequality by positive pivots. For the continuous transition maps, scale the matrix to infinity norm at most one half, enclose 28 Taylor terms plus the identity, add a tail of at most 2/(2²⁹ 29!) per entry and repeatedly square. Each endpoint in the exported interval proof is an integer divided by 2¹¹².
* Search short closed walks and hold patterns for a witness. For a period matrix M, a negative det(rI − M) or det(rI + M) at r ≥ 1 proves a real multiplier outside the unit disk. For repeated or complex pairs use |tr(Mᵏ)| ≤ n ρ(M)ᵏ with k doubling through 256, where n is the state count and ρ is the spectral radius. Each test uses a strict bound. A failed test does not exclude growth.
* A shared floor changes each hold to the larger of its existing value and the new floor. Increasing the floor can only remove paths. A proof and a growing witness at adjacent ticks therefore establish a minimum. Without the neighboring witness, the reported floor is sufficient. The search caps matrix size, precision, projection work, cycles and clock candidates. No guarantee depends on finding a best solution.

## Agent access and replay

Ask `simulate_assembly` with `systems:read` for `{"source":"handoff","switching":{}}`. Read `result`, `expected` and the recommended floor, if present. Keep this reference for follow-ups. For a new policy, the book's optional `switching` field and the tool's `switching.plan` both take the object below.

```json
{
  "modes":[
    {"id":"staff","name":"Staff","settings":{"phase":0},"hold":1,"next":["work"]},
    {"id":"work","name":"Work","settings":{"phase":1},"hold":1,"next":["staff"]}
  ]
}
```

Choose `show` equal to `tree`, `regimes`, `matrix`, `edges`, `witness`, `energy`, `floor`, `response`, `samples` or `file`. Pass the exact `expected` inside `switching`. Lists use the outer `limit` and `offset`. A different scope such as `east` or a changed plan needs a new summary. Use the proposed floor plan in a new root-level check. Only with design permission and authority to create a draft, call `save_assembly` with the reviewed source and `patch.switching` containing the same plan and the new reference. Verify the returned version. No new runtime grant is needed for this design change.

Replays carry the plan, scope and revision. They cannot transfer a proof to different equations. Certificates add the full analysis. The model is pinned separately. Use the exported CSV or specify the disturbance again to reproduce a custom plot.

## Verification

```sh
npx vitest run tests/unit/switching.test.ts
python3 scripts/verify-switching.py < certificate.json
node scripts/sample-switching.mjs | python3 scripts/challenge-switching.py
```

Use trusted files with the independent checker. It uses SymPy and mpmath to recompute the supplied rational matrices, frozen counts, energy conditions and cycle growth. It checks fixed pivots using exact principal minors and switch conditions using interval Cholesky on independently recomputed exponentials. Load the file in Studio to verify the original version and plan. The separate stress comparison adds NumPy and SciPy.

The seeded run compared 2,996 exponentials and 1,000 products with SciPy. All 319 numerically growing products had witnesses. Across 96 policy checks, ten gave growing cycles, 33 had a nondecaying fixed setting, 18 had common energies, 33 had dwell proofs and two remained unresolved. Twelve verified floors included eight adjacent-tick witnesses. The independent comparison exercised 6,528 longer or unequal holds and rejected five edited certificates. These are development cases.

[The Lean argument](../../kernels/switching/Handoff.lean) checks how a protected transition extends to longer waits, how the energy bound composes along any finite graph path and why adjacent ticks imply minimality. It assumes a semigroup flow and the verified energy inequalities. It does not formalize model extraction, the floating-point search or interval implementation. Run `lake env lean -DwarningAsError=true /absolute/path/to/kernels/switching/Handoff.lean` in a compatible Mathlib environment. Tested with Lean 4.36.0-rc2.

Sources include Boyd et al., [Linear Matrix Inequalities in System and Control Theory, §5.1](https://web.stanford.edu/~boyd/lmibook/lmibook.pdf), Briat and Seuret on [mode-dependent dwell times](https://doi.org/10.1109/TAC.2012.2220031), and Ahmadi et al., [Joint spectral radius and path-complete graph Lyapunov functions](https://arxiv.org/abs/1111.3427).
