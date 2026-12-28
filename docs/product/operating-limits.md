# Operating limits

[Open the shared cooling loop](https://docs.admetos.si/pipes/lab#/studio?example=thermal&view=invariance) · [Read the agent procedure](../../src/skills/check-operating-limits/SKILL.md) · [Check the energy balance](material-balance.md)

Three nominal temperatures meet their targets. At the declared upper limits, the return loop can still absorb heat faster than it can reject it. The operating check finds the exact set of fixed pump settings that satisfy both racks and the shared return for every permitted combination of stored heat and changing inputs.

## Reproduce the result

1. Open **Checks**, then **Invariance**. Use **All evaluation tools** if the tab is outside the visible strip. The default multiplier is 1.5. Of 18 checks, 17 pass. The three nominal readings come from a separate four-hour run.
2. Choose **Fractions**. Read the intersection on the first line. The east rack needs at least 9/8, the west rack needs at least 11/10 and the return accepts at most 4/3. A faster pump can move the problem to the return.
3. Select **Coolant heat**, upper rate. At 48 kWh the inward margin is −9 kW. Open **Replay case**. Starting at this limit, the coolant reaches about 48.369 kWh within the next 0.1 hour. Drag the time control to compare the same state at 1.2.
4. Choose **Test 1.2**. All 18 checks pass and the same corner has an inward margin of 7.2 kW. **Apply to draft** rechecks the selected value. Use **Undo** to return to the original. Saving a version is a separate step.
5. Choose **Edit limits** on the root. Set the upper ambient rise to 5.25 K. Only 9/8 remains. Increase it to 5.5 K and the required minimum 9/8 exceeds the new maximum 13/12. Review the load, cooling capacity or architecture. A different fixed multiplier cannot satisfy those requirements.
6. Undo the ambient changes. In **Edit limits**, choose **East rack**. Lower its minimum transfer efficiency from 0.8 to 0.6. **Here** creates an independent definition. **All copies** changes every installation of the selected definition. Use **Sources** to confirm that a local change left the west minimum at 0.8.

The lab uses synthetic data in the current tab. **Export check** stores a small JSON file with a system ID, checked ranges, setting and expected result ID. Keep the source separately. **Open check** reconstructs the result on that source and refuses a different model, changed setting or mismatched digest. The file can contain internal names and limits. Share it only with authorized reviewers. It never authorizes an external action.

## Put assumptions where they belong

Each reusable definition can own an `operating` section. In **Source**, the rack contains the following local ranges.

```text
{
  "operating": {
    "inputs": [{"path":"efficiency","lo":0.8,"hi":1}],
    "outputs": [{"path":"rise","lo":0,"hi":30}]
  }
}
```

The hall declares each installed rack’s storage capacity and load. The root declares the return stock, coolant temperature, ambient range and a single `tune` interval for `pump`. Addresses within each section start at that definition. They resolve after mounting the definition and connecting shared storage.

| Quantity | What to declare | What the check means |
| --- | --- | --- |
| Stock | A lower and upper limit for every physical stock | Check both initial values and rates at both ends. Bounds on aliases of one physical stock are intersected. |
| Input | An independent constant that can vary in a range | Test all values. If a parent supplies a signal to that port, verify the signal against the child's assumption. |
| Output | An equation whose value is required to stay in range | Test both bounds everywhere in the declared region. |
| Setting | One independent constant with a permitted interval | Choose one fixed value for the whole assembly. Other constants keep their installed values. |

Ranges are closed. Each declared interval needs positive width and must use the model's units. Independent inputs and the selected setting must include their installed values. Use one source for each varying input. Declare a common setting at the shared source. A copied child may keep its own bounds. A repeated child must not introduce multiple independent settings to tune.

## How to read a boundary

Write a stock's rate as incoming flows minus outgoing flows. On a lower face this must be nonnegative. On an upper face it must be nonpositive. The display uses the inward sign in both cases. For initial and output values the margin is distance from the bound in that same direction. Zero is allowed. A negative margin identifies a permitted combination that fails. The combination need not occur on the nominal path.

For the example, each rack transfers heat at the product of the pump multiplier, clean conductance, efficiency and the temperature difference from the return. Temperature rise is stored heat divided by thermal mass. The common cooler rejects 9 kW per kelvin above ambient. With multiplier `q` and maximum ambient rise `a`, the tight upper margins in kW are

| Boundary | Minimum inward margin | Requirement at 4 K |
| --- | --- | --- |
| East at 60 kWh | 28.8 q − 32.4 | q ≥ 9/8 |
| West at 30 kWh | 14.4 q − 15.84 | q ≥ 11/10 |
| Return at 48 kWh | 9 (12 − a) − 54 q | q ≤ 4/3 |

The box of admissible states is a deliberate modeling choice. If inputs cannot vary independently or only part of this box is reachable, a violation can be conservative for the intended use. Verify those restrictions explicitly before narrowing the declared range.

## Why corner checks work

A multi-affine expression is affine in any one changing quantity when all others are held fixed. Its value on an interval is a weighted average of its endpoint values. Apply this one coordinate at a time. Extremes over a rectangular region occur at corners. Fix the stock at the face under review, collect repeated terms by physical address and vary only the remaining coordinates in that expression. This avoids a full Cartesian product across unrelated components.

Each local corner gives a linear inequality in the shared setting. Intersect the resulting half intervals and the declared setting range. A failure independent of the setting can also make the intersection empty. The range is exact for the supported continuous equations under the declared independent input assumptions. For a locally Lipschitz continuous state model with admissible time-varying inputs, the inward conditions on every active face preserve the closed box. Initial and output requirements are additional checks.

This calculation treats each parsed number as its shortest round-tripping decimal and uses rational arithmetic. Decimal chart coordinates are for display. The checker may find an exact singleton with no accepted decimal suggestion. Always recheck the actual decimal to install.

A separate forward Euler check divides each stock width by its fastest inward rate on the corresponding face. The minimum is the largest uniform step preserving this box in exact arithmetic. A negative margin forces zero. A zero rate alone supplies no upper bound. At 1.2, the ceiling is 20/63 hour. It supplies no RK4 guarantee. **Replay** integrates 32 and 64 RK4 steps, holding inputs fixed, and reports their largest discrepancy at common sample times. An observed excursion is a numerical finding. A trace without an excursion cannot establish invariance.

## Limits of the method

Use explicit storage, sums, differences, products of distinct varying quantities and division by a fixed nonzero value. A one-way flow must stay on one branch of its clamp over the entire tested region. The checker refuses unsupported operations, hidden delays, tables, black boxes, a changing divisor or repeated factors of the same varying quantity. Discrete events, model error, floating-point runtime behavior and physical safety require separate verification.

A check accepts at most 128 stocks, 128 input ranges, 128 output ranges, 1,024 mounted declarations and one tunable quantity. Expansion limits include 512 terms, degree 24, 131,072 local corners, 1.6 million work units and rational parts smaller than 896 bits in magnitude. Existing model limits still apply. Exceeding a budget stops the check. Keep a coupled boundary intact when dividing a model.

## Use an agent

The public lab makes no authenticated calls. On the organization build, use a workspace-scoped token and `systems:read` with only `simulate_assembly`. Through the Admetos gateway call the published `pipes_simulate_assembly` alias through `admetos_call`. If the catalog is older than this release, check the server version first.

Start with the installed result.

```json
{"source":"thermal","operating":{}}
```

Reuse the same source and the returned `expected` in follow-ups to prevent mixed revisions. Use `first` as the row when a check fails. The following example inspects the common return.

```json
{"source":"thermal","operating":{"show":"witness","row":"rate/coolant/upper"}}
```

For a second numerical trace at the same corner, set `show` to `replay` and `compare` to 1.2. To check the new value against all limits, request a fresh summary.

```json
{"source":"thermal","operating":{"value":1.2}}
```

| Value of `show` | Read first |
| --- | --- |
| `summary` | Result ID, source, failing count, interval, proposal and Euler ceiling |
| `window` | Which boundary sets the minimum or maximum, or blocks every value |
| `failures`, `rows` | Row IDs, units, extreme margins and local corner counts |
| `axes`, `declarations` | Physical quantities, local ownership and connected input obligations |
| `witness`, `conditions` | One selected row’s constraint and a full set of starting quantities |
| `replay` | Numerical samples, first observed violation and agreement with the selected margin |

Use top-level `offset` and `limit` on lists. Follow `next` until null. An assembly without mounted requirements accepts a temporary `operating.spec` with `stocks`, optional `inputs`, `outputs`, `settings` and `tune`. Temporary ranges cannot override mounted requirements or authorize a verified revision.

For a revision, first use a stored source. The designer needs `systems:design` and `save_assembly`. Read the passing summary on the exact source and decimal value, review the result, then replace the placeholders in this separate save request.

```json
{"source":"<stored source ID>","patch":{"operating":{"value":1.2,"expected":"<passing result ID>"}}}
```

The server recalculates both the proposed and installed results. A stale ID, failed requirement or extra change stops this operation. Check the new source separately. This guard applies to the verified setting operation. General design edits can still create an infeasible draft.

## Independent checks and references

The [reference calculation](../../scripts/verify-operating-limits.py) enumerates all 256 input and stock corners in the cooling example. Ten cases compare 360 minima and maxima as well as the full intervals and step ceilings. The production checker needs 118 local corner evaluations per case, including checks for one-way flows. A separate [96-team test](../../tests/unit/operating-reference.test.ts) uses 576 local evaluations for a space with 2¹⁹² combinations.

[Lean 4](../../kernels/invariance/Operating.lean) checks the sign of nonnegative combinations, the affine inequality split, the Euler face inequality and the example's integer constraints after clearing denominators. These are arithmetic results. They do not certify the TypeScript implementation, an ODE solver or the plant.

```sh
python3 -B scripts/verify-operating-limits.py
npx vitest run tests/unit/operating-limits.test.ts tests/unit/operating-reference.test.ts
lean -DwarningAsError=true kernels/invariance/Operating.lean
```

- [Nagumo's boundary criterion](https://arxiv.org/abs/2406.18614) and [Ames et al., Control Barrier Functions](https://arxiv.org/abs/1903.11199) explain invariance and inward boundary conditions.
- [Ben Sassi and Girard, Lemma 2.2](https://arxiv.org/abs/1012.1256) gives the multi-affine vertex property. This checker uses the rectangular case. It does not solve general polynomial verification.
