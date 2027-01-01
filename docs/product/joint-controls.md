# Joint controls across nested systems

[Open Regional service](https://docs.admetos.si/pipes/lab#/studio?example=regional&view=joint) · [Agent procedure](../../src/skills/coordinate-controls/SKILL.md) · [Operating limits](operating-limits.md) · [Adaptive control](measurement-policies.md)

One service desk can respond to a demand surge by increasing its local processing rate. A company running several desks has more choices. It can move capacity between locations, hire a reserve service or change several settings together. Local solutions may spend the same reserve twice.

**Joint controls** minimizes a linear cost across continuous settings while respecting the installed systems' stock, input, output and shared limits. It checks the specified model. A feasible allocation is a design proposal. It never operates a device or schedules a shift.

## Explore the example

1. Open **System studio → Checks → Joint**. In the compact layout choose **All evaluation tools → Coordinate controls**. The example has a company, two regions and two copies of a service desk. Open **Map** to inspect a region or the desk it contains.
2. In **Region**, read east capacity horizontally and west vertically. The shape is a projection. Every point admits at least one full allocation. The other settings are free to change except for pins outside the two plotted axes. Every displayed solution and every certificate honors all pins. The hollow marker only identifies the current pair. Its presence inside the shape does not certify the other installed settings.
3. Choose **Boundary coordinates** for keyboard access to a vertex. Each comes with one complete allocation. Select **Check pair** to pin the displayed decimal coordinates and optimize the remaining controls. A vertex can require a nonterminating decimal. The pinned result is checked again, so rounding can change feasibility.
4. Select **Reset**. Enter 14 under **Pin** for remote reserve and choose **Check pins**. Open **Proof**. Remote capacity is physically limited to 14 cases per hour and can exceed its command by 0.2. Its command cannot exceed 13.8. The pin demands at least 14. No reallocation at the other desks can resolve this conflict.
5. Release pins. Under **Limits → Failed**, inspect the upper boundary of the east queue. Choose **Compare at this limit**. The example starts with 100 cases, availability 0.8 and demand of 12 per hour. The installed plan has an outward rate of 2.296 cases per hour under the adverse errors. At the first 0.125-hour sample it has already crossed the limit. At 24 hours it reaches about 121.356. The proposed plan holds at 100. The example uses synthetic rates.
6. In **Plan**, change the shared reserve, prices or error allowances. The maximum applies to the sum of installed values times their coefficients. Zero or empty coefficients have no effect. For a lower requirement, negate all coefficients and the maximum. **Check plan** clears temporary pins. **Keep plan** retains the design. **Apply to draft** also writes the checked decimal centres. Inspect the result, undo if necessary, then save a new version. No model change is sent to equipment.

### Reproduce the allocation

Each desk stores a queue between zero and 100 cases. Demand ranges from eight to 12 cases per hour and availability ranges from 0.8 to 1. At saturation the desk needs at least 15 cases per hour of installed capacity before availability losses. East receives 60% of remote capacity and 25% of mobile capacity. West gets the balance. The supply ceiling for the two reserves together is 18. Total capacity cannot exceed 36.

| Control | Current | Error | Cost per unit | Least-cost command |
| --- | ---: | ---: | ---: | ---: |
| East local | 9 | ±0.1 | 5 | 6.04 |
| West local | 9 | ±0.1 | 4 | 6.96 |
| Remote | 4 | ±0.2 | 2 | 13.8 |
| Mobile | 4 | ±0.2 | 3 | 3.8 |

The current plan costs 101 and fails both upper queue limits. The feasible minimum costs 97.04, or 2426/25. Both regional requirements bind along with the remote ceiling and the total reserve ceiling. Click **Fractions** to inspect the exact quantities.

Pinning east at 7.44 and west at 5.56 moves the optimum to 102.44. The projection is useful for seeing viable combinations, even when their costs differ. Repeating the entire service twice in a larger system yields eight independent settings. Each occurrence retains its own ceilings. A higher-level dollar or capacity limit couples them.

## Build a model

Define `operating` in the component that owns each stock. Every stock needs lower and upper bounds. Declare uncertain external inputs and bounded outputs as needed. An input driven through a port becomes a requirement on the driving signal, so its declared interval never silently narrows the external disturbances. An existing `operating.tune` on a component becomes an installed control.

A definition can carry a `joint` object. Each control has a local path, physical low and high bounds, marginal cost and maximum independent absolute error. Cost is charged to the requested centre. Limits apply to installed values, including error. A root plan includes all mounted controls with fully qualified paths. It can change prices, widen error allowances or add shared limits. It cannot quietly discard a mounted ceiling, reduce an installed tolerance or replace a child's physical bounds. A pin holds a command fixed for one study. **Apply to draft** writes values at the enclosing occurrence, preserving the original definitions used elsewhere.

```json
{
  "controls": [
    {"path":"east.queue.local","lo":3,"hi":19,"cost":5,"tolerance":0.1},
    {"path":"west.queue.local","lo":3,"hi":19,"cost":4,"tolerance":0.1},
    {"path":"remote","lo":0,"hi":14,"cost":2,"tolerance":0.2},
    {"path":"mobile","lo":0,"hi":8,"cost":3,"tolerance":0.2}
  ],
  "limits": [
    {"name":"Shared reserve","factors":{"remote":1,"mobile":1},"max":18},
    {"name":"Total capacity","factors":{"east.queue.local":1,"west.queue.local":1,"remote":1,"mobile":1},"max":36}
  ],
  "euler":true
}
```

Continuous capacities need consistent units and a common objective unit. The equation checker cannot infer exchange rates for an economic objective. Convert costs and coefficients first. Use [system sizing](system-sizing.md) for discrete configuration choices and [joint design](joint-design.md) for combinations of architecture and numerical trials. Do not round a continuous capacity into head count and describe it as a checked schedule.

## Read and verify the proof

A multi-affine expression reaches its extremes on a box at corners. The compiler resolves mounted paths, specializes each stock at the boundary being checked and expands only the changing quantities present in that condition. It checks initial stocks, inward rates and bounded outputs separately. It rejects terms with products of two controls in a checked expression. State or uncertain input factors can multiply a control. Repeated terms involving one physical setting are combined before charging its error.

For an inequality `a · x ≤ b`, independent command errors of radius `eᵢ` consume `Σ |aᵢ| eᵢ` of its right side. The released matrix already includes that reserve. It retains the tightest parallel row on each checked face. Slack is the adjusted right side minus the weighted command. Negative slack signals a violation. A positive proof weight identifies one supporting row. Other rows may bind with zero weight.

- **Minimum.** The allocation satisfies every inequality. Nonnegative row weights cancel the objective coefficients and establish a lower bound equal to its cost. No other feasible setting has a lower modeled cost.
- **Conflict.** Nonnegative weights cancel every coefficient and leave a strictly negative right side. For a supporting row, dividing the contradiction gap by its weight gives a necessary minimum increase of that row's right side if all others remain fixed. Other constraints may also need attention. The proof need not name every conflict.
- **Projection.** A feasible full allocation supports each plotted vertex. A separate optimization proves a supporting line on every edge. Points and segments are valid outcomes. The plotted positions are approximate. The verified allocations and bounds retain exact fractions.

Use **Export replay** to keep the plan, pins and expected ID. Opening it recomputes the result against the same system version. Use **Proof → Export certificate** to inspect the published matrix outside the application. From a checkout run the following command on the downloaded file.

```sh
python3 scripts/verify-joint.py < certificate.json
```

The [Python checker](../../scripts/verify-joint.py) uses standard-library fractions. It verifies the included matrix. It cannot establish the source of a file, correctness of the physical assumptions or completeness of the compilation. The [Lean 4 kernel](../../kernels/joint/Bounds.lean) proves the linear bound and contradiction after clearing positive denominators. The [tests](../../tests/unit/joint-simplex.test.ts) independently enumerate low-dimensional intersections, check degenerate projections and exercise cycling and precision cases.

### Reproduce the example independently

Run `python3 scripts/verify-regional-service.py` for the [reference calculation](../../scripts/verify-regional-service.py). It evaluates adverse control errors, intersects active sets with exact fractions and solves the queue equation analytically. It finds 21 vertices in four dimensions and 10 projected corners. Reducing the two-reserve ceiling to 14 raises the minimum to 102.58. Reducing the total capacity to 30 leaves no solution. The [scale test](../../tests/unit/joint-reference.test.ts) combines 12 complete installations, 24 queues, 48 independently priced settings and 360 inequalities.

## Use the minimum agent context

Start with `systems:read` and only `simulate_assembly`. Send `{"source":"regional","joint":{}}`. Retain the returned source, expected ID, status, cost and first failed row. Use a saved version for a durable review. Repeat the source and exact design and pins on each request. Include expected inside joint for pagination and selected rows. A changed pin or design starts a new summary.

| Need | joint.show | Additional field |
| --- | --- | --- |
| Installed and proposed settings | controls | top-level offset and limit |
| Shared ceilings | limits | top-level offset and limit |
| Margins | conditions | top-level offset and limit |
| Limiting corner | condition | row |
| Supporting rows only | proof | top-level offset and limit |
| Feasible pairs | projection | axes array of two distinct paths |
| Numerical samples | trace | rate row |
| Checked decimal values | allocation | expected |
| Reusable design | file | expected |

For a reviewed save, use `systems:design` and `save_assembly` with the saved source and only `patch.joint`. Pass `expected`, the same optional `design` and `pins`, and `save` equal to `allocation` or `design`. Saving the design alone requires no pins. Re-read the returned source. Existing settings can still violate a newly saved design. Applying an allocation additionally checks the decimal commands after writing them to a fresh copy.

## Scope and limits

The continuous proof concerns the declared box and bounded inputs. Initial, boundary and output checks are distinct. Optional Euler containment checks the configured forward step with no overshoot across the opposite face. It gives no guarantee about arbitrary integration steps, external controllers or discrete events. Numerical replay uses independent RK4 runs at 96 and 192 steps, covers one corner, and reports their disagreement. Check unmodeled transients, delays, saturation and actuator dynamics separately.

A study supports 1–48 independent controls, up to 128 stocks and 4,096 compiled inequalities. Control products, ambiguous clamping, unsupported tables or hidden delays need reformulation. Work, expression, corner, fraction and projection limits stop expensive checks. Incomplete results do not certify infeasibility. A projection can stop while the minimum or conflict remains valid.

### Further reading

- [Bertsimas, Brown and Caramanis, Theory and Applications of Robust Optimization](https://arxiv.org/abs/1010.5445) describes robust counterparts and uncertainty sets.
- [Boyd and Vandenberghe, Convex Optimization](https://web.stanford.edu/~boyd/cvxbook/bv_cvxbook.pdf), sections 2.5 and 5.8, covers separating hyperplanes, dual bounds and alternatives.
- [Ben Sassi and Girard, Computation of Polytopic Invariants for Polynomial Dynamical Systems Using Linear Programming](https://arxiv.org/abs/1012.1256) discusses multi-affine functions on rectangles. Fabric1 uses direct corner evaluation on the supported multi-affine expressions.
