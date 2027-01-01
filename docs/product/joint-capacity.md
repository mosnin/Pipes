# Joint capacity

A local controller can meet all its targets and still lose a shared resource to another system. To ask how many declared load combinations survive both checks, open [Regional power system](https://docs.admetos.si/pipes/lab#/studio?example=region&view=scale) or choose **Structure → Installed modes → Joint capacity**. The [installed plan](installed-modes.md) stays on the subsystem definition. Each installation receives its own readings and can choose a different stored layout.

To keep shifts, batch types or other labels consistent across copies, add [shared conditions](shared-conditions.md). These filter which starts can occur together before the shared resource check.

To find a uniform limit for one replacement or every copy of a definition, use [Replacement limits](replacement-limits.md).

## A decision at three levels

Consider a synthetic region with four power districts. Each district contains three sites. A site feeds two cooling yards from one 135 kW supply. Each yard can start in six different load cases. The regional grid serves all four districts at once. A mobile reserve can serve one whole district at a time. This last assumption needs independent justification for any actual installation.

1. Expand **Systems**. A site passes 30 of 36 load pairs. Its score includes the feeder and cooling checks. Select the site to see its own resource peaks. Child rows compare that branch alone with the full pool limits. Their shares overlap.
2. Inspect **Demand**. A dot stands for a pair of resource demands. The table shows its multiplicity. Compare 1,427 kW on the grid and 383 kW in reserve. The grid has room, yet the reserve falls short by 5 kW. Replay combination `1334` to check both integration steps on the intact model.
3. In **Limits**, compare an additional 5 kW in each pool separately. In **Budget**, set each price to 1 per additional kW and total spending to 20. These are illustrative whole accounting units. **Use** compares one option. **Review limits** shows a diff. Applying it changes the draft, and Undo restores the old limits.
4. In **Readings**, add `zone1.site1.alpha.east.load` with value 19 kW. The interval includes both endpoints. Four of the six loads remain possible, including three separate cases at 14. The other installations still vary. A reading of 100 has no match. Empty coverage gives an undefined percentage. Clear the readings before reviewing a change to the draft.

| Grid (kW) | Reserve (kW) | Cost | Combinations within both limits | Share of local passes |
|---:|---:|---:|---:|---:|
| 1,488 | 378 | 0 | 245,525,892,257,859,057 | 46.20% |
| 1,493 | 378 | 5 | 258,406,160,130,263,187 | 48.62% |
| 1,488 | 383 | 5 | 317,814,778,457,021,745 | 59.80% |
| 1,497 | 388 | 19 | 423,447,983,103,861,099 | 79.68% |

The denominator for the last column is 531,441,000,000,000,000. The entire region has 4,738,381,338,321,616,896 possible starts. Local misses remove 4,206,940,338,321,616,896 of them before shared capacity applies. These counts describe a finite catalogue. They convey neither probabilities nor expected availability. A larger reserve cannot repair a local feeder violation. An operation that must work for every listed start still needs a different design.

## What the count establishes

Start from the effective system revision, including per-instance settings. Fabric1 can separate a container with only independent children, no cross-boundary wiring, ports, measures, operating logic, plan, shared stocks, fault or contract obligations, and constant own reservations. Each child must contain an installation. Everything else stays together. A coupled block too large to check in full stops the study. Keep the coupling and page through [Installed modes](installed-modes.md) to investigate it.

Each distinct block is evaluated over all its cases at the declared time step and at half the step. For the region that means 36 local trials, reused at twelve sites. At each copy, retain the rows consistent with its readings. Record the original width, the number retained, the number unresolved, the number failing known local checks, and the multiplicity and first original ID at each usable demand vector. A missing simulation or missing checks across the study makes the relevant outcomes unresolved. A pair with an unresolved side counts once as unresolved. Among resolved pairs, any local miss counts once as a local miss. Capacity only classifies the remaining pairs.

Combine two independent tables by multiplying multiplicities. Concurrent children add demands. An exclusive group takes the largest child demand per pool. Add the parent’s own reservation once. When different pairs yield the same vector, add their multiplicities and keep the least original ID. Multiplying the left ID by the **unfiltered** right width and adding the right ID preserves the original combination numbering. The regional root holds 145 distinct vectors. Counting the entire table and replaying one original combination are separate checks.

The counts satisfy both identities.

- Selected = unresolved + local misses + eligible.
- Eligible = within all limits + over one or more limits.

A single combination can exceed several pools. Each pool reports all its excesses and the count it alone blocks. Summing pool excess counts can double count cases. The whole-system replay checks individual witnesses, including the original layouts and resource claims. A numerical comparison at two step sizes cannot certify continuous-time safety or physical feasibility.

## Why the budget search is finite

With positive, constant prices, take any feasible increase. Lower each revised limit to the largest demand it admits in that coordinate, stopping at the current limit. Every accepted combination still fits. Cost never rises. Therefore current limits and the distinct attained demands above them contain an optimum. The search visits affordable choices on those axes, keeps one maximum per cost, then reports only strict improvements as cost increases. Ties favor lower cost, then ascending limits in pool order. The example needs 14 candidate allocations. An independent scan of all 231 integer allocations at cost 0 through 20 reproduces all seven improvements. This argument assumes the chosen limits have no effect on local dynamics or demand. Model any such effect explicitly and rerun the local studies.

## Agents and replay

Use [compare-pool-limits](../../src/skills/compare-pool-limits/SKILL.md) with `inspect_assembly` and a pinned source. Select `view: "structure"`. For the example, pass `source: "region"`. The following objects are values of `structure` for separate calls.

```json
{"scale":{"show":"quote"}}
```

```json
{"scale":{"request":{"budget":20,"prices":{"grid":1,"reserve":1}}}}
```

Retain the returned `expected` and repeat the same request on each detail call. Use `pools`, `groups`, `signals`, `totals` or `frontier` for a page. Follow `next` using the outer offset. `replay` takes a decimal string ID. `preview` gives the proposed child identity `checked`. Sending the unfiltered `request`, `expected` and `checked` in `save_assembly.patch.scale` also requires normal design permission, a reviewed parent and the usual save controls. Read the resulting child back. No action here procures or dispatches resources.

**Export** stores the source and result as `fabric1.scale.v1`. **Open** recomputes the study, compares the result and opens an isolated preview. The reservation engine may differ between Pion WebAssembly and its TypeScript fallback. The demand, witness and count data must agree. Treat the digest as a replay identity, with no claim about authorship. Export only models you are allowed to share.

## Independent arithmetic verification

Open **Method → Lean proof** on a fresh result or on an imported preview. Run `lean -DwarningAsError=true JointCapacity.lean` with Lean 4.37.1 and the standard library. Look for zero errors. A successful download alone establishes no proof.

The program takes the ordered, locally passing demand table and group populations as inputs. It checks partition counts, total multiplicity, coverage under both limits and the number held under the proposal. Its general lemmas prove that combining local populations preserves the partition, that total multiplicity multiplies across independent blocks, and that coalescing equal demands preserves coverage at every limit. The program does not derive the simulation inputs from physical laws or certify that an external data set is complete.

When a budget was supplied, `optimal` ranges over **all** integer increases through the declared capacity ceiling at the stated prices. Each split in a finite tree covers both sides of a threshold. In a terminal box the cheapest corner already exceeds budget, the highest limits still admit fewer cases, or those limits can only tie at a cost no lower than the selected one. The proof checks both the proposed allocation and this covering argument. The 20-unit example checks 15 boxes including internal splits. A verified least-cost maximum can have several equally good allocations.

A proof covers up to 96 groups, 320 demand vectors and 1,200 coordinates. A price proof also limits the tree to 511 boxes, depth 64 and 18,000 box-coordinate comparisons. A larger study can still be inspected and replayed. When the proof exceeds a limit, use a smaller study with its own identity. Never present a narrower claim as a certificate for all the original combinations.

For a local replay of both the simulation and the proof, from a checkout with dependencies installed use the following command. Set `LEAN` to a specific executable if it is outside your PATH.

```sh
node scripts/check-joint.mjs study.json
```

An agent can use `show: "proof"` with the same request and `expected` to get the source digest. Use `show: "ledger"` only for an independent arithmetic check. Store the structured response directly and supply the digest from the pinned manifest separately.

```sh
node scripts/check-joint.mjs ledger.json "$SOURCE_SHA256"
```

Both paths regenerate the proof from validated inputs and run Lean locally. In ledger mode, confirm the `source`, `expected` and digest against the reviewed study. A ledger omits the original model and readings. Its result has `replayed_simulations: false`. Save the full study when another reviewer needs to challenge those inputs. Neither mode grants permission to change deployed infrastructure.

## Bounds and reproduction

- A study supports up to 32 installed plans, each with up to six cases. A distinct coupled model must fit one full page of at most 128 trials. Distinct models share a 6,000,000-unit simulation work limit.
- Tables stop at 8,192 distinct vectors each, 100,000 stored entries across the calculation and 1,500,000 attempted pairs. The budget search stops beyond 65,000 allocations or 8,000,000 work units. A limit error returns no partial optimum.
- Capacity ranges from 0 to 2,147,483,647 in whole declared units. Prices range from 1 to 1,000,000 and the budget from 0 to 1,000,000,000. Use consistent units across a pool. Reports have a 2 MiB limit, and the whole exported file has a 3 MiB limit.
- Run `python3 -B scripts/verify-region.py` from a checkout with dependencies installed. It checks all 1,296 starts of a smaller two-site model using the unsplit simulator. For twelve sites it reconstructs the demand distribution independently by taking differences of grid-demand polynomials at successive reserve thresholds. It checks selected readings and scans every affordable integer increase.
- Run `npx vitest run tests/unit/scale.test.ts` for composition, resource, selection, replay and price tests. The browser scenarios live in `tests/e2e/scale.spec.ts`.

## Design sources

The [Systems Pro composition example](https://github.com/mosnin/systems-pro/blob/2a43ecd143eb8410d6435496d3a6e59139937e8f/research/composition.md) explains why two independently affordable commitments can conflict. Distinct placements here draw independently even when they reference the same definition. Count one shared reservation at its common parent.

[Kschischang, Frey and Loeliger](https://doi.org/10.1109/18.910572) describe local computation on factor graphs. [Green, Karvounarakis and Tannen](https://doi.org/10.1145/1265530.1265535) give the natural-number multiplicity semantics behind addition for alternatives and multiplication for joins. Here the tree consists of proven containment boundaries, with cycles retained inside local simulations. There is no assumption that messages around an arbitrary feedback loop give an exact count.
