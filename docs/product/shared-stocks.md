# Shared stocks in nested systems

[Try the island microgrid](https://docs.admetos.si/pipes/lab#/studio?example=grid&view=sharing) · [User guide](https://docs.admetos.si/pipes/shared-stocks) · [Agent procedure](../../src/skills/compose-shared-storage/SKILL.md)

## Decide what is physically shared

A library definition can appear at many addresses. Reusing the definition gives every instance its own state. Joining stocks identifies one physical quantity across those addresses. A parent can be a member of a larger store. A child can expose a deeper store through a chain of public ports.

Use a stock for an inventory that accumulates deposits and withdrawals. Use a [resource pool](https://docs.admetos.si/pipes/shared-pools) for an upper bound on simultaneous reservations. A shared sensor or information link does not transfer material.

Add a two-way material interface to a stock before reusing it. Both public ports must resolve to the same stock. Select the first declared inlet as its handle. Each member has a single parent. Compatible declared units and the strongest nonnegative constraint are required. The owner's opening is authoritative, including for a second stock whose initial expression reads a member. Opening values may be expressions. Extracting a child restores its standalone rules.

```json
{
  "sharedStocks": [
    {"stock":"energy","members":["north.charge","south.charge"]}
  ]
}
```

Each district can carry its own declaration joining clinic and workshop. In the installed microgrid, six local levels read through to one physical inventory. Only that store appears in the inventory ledger. The diagram, coupling matrix, Mermaid, local editor and material balance use the same installed addresses. The local views retain the declared port paths. In a balance over just one child the physical parent stock is outside the boundary.

## Compare designs without changing the original

In Balance choose Shared stocks. Select an installation and inspect the physical owner, connected child ports and fallback quantities. Select a measurement, run Compare arrangements and choose a row. Individual plots show the minimum and maximum for each active stock. The preview panel lists missed targets. Compare again at Half step. Use this design installs a local draft. Undo restores the previous structure. Saved versions retain their original definition graphs.

For each shared store there are two structural options. Keep that owner for its whole subtree, or park the owner at zero and let every child choose independently. A leaf has one choice. A junction has one plus the product of the child counts. The first child in sorted path order changes fastest. Index zero retains the current owner. Counts and indices are decimal strings. The implementation selects a page by repeated division and remainder, with no enumeration of earlier ranks.

| Index | Ownership | Shortfall in kWh | Half step in kWh | Requirements passed |
| --- | --- | ---: | ---: | ---: |
| 0 | Whole grid | 0.00 | 0.00 | 8 of 8 |
| 1 | Two districts | 58.99 | 58.99 | 4 of 8 |
| 2 | North separate, South shared | 116.82 | 116.84 | 1 of 8 |
| 3 | North shared, South separate | 60.55 | 60.56 | 4 of 8 |
| 4 | Four sites | 118.39 | 118.40 | 1 of 8 |

These are simulated results over 48 hours using RK4 at 0.05 and 0.025 hours. All five start with 160 kWh. Storage has no upper bound in this example. Local demand controllers regulate delivery, solar conversion takes time and sharing is ideal within a bank. Model actual line limits, charge and discharge limits, losses and interlocks before using the results to inform a design. Identical storage counts alone do not imply identical service.

The comparison checks opening inventory twice, for the active group and for the entire quantity including transit. A different opening, negative constrained stock or discrepancy suppresses a delta. Simulation failure or an active direct connection on an idle owner can reject a row. A sensor or external measurement of a parked owner must be interpreted as a zero level. A requirement can still fail even if the balance closes. Numeric criteria are checked on the solver grid.

## Bound an agent request

Use the studio MCP profile and read access. In the Admetos gateway discover the matching tools using `admetos_search` before using `admetos_call` with the `pipes_` prefix. Test the actual deployment's discovery result. A local preview grants no workspace access.

1. `inspect_assembly` accepts `view:"sharing"`. Use `path` for a local contract, or `target` for the tree of an installed member. Use `view:"checks"` for reading indices.
2. `simulate_assembly` takes the following request. Omit locations to keep a compact result. The default page requests eight entries and a page accepts at most 16. The simulation work ceiling may shorten a page. When present, send `next` as `sharing.from` and the same comparison ID as `sharing.expected`. Keep exercise and source fixed. Repeat without expected when changing the resolution or target.
3. To try a manual connection use only `patch.sharing`. Set `path`, `stock` and the complete new list of `members`. An empty list restores standalone children. To add a parent, include a display name in `create` and a finite numeric `opening`. A member opening is only a default. Changing it requires `fallback:true`. A single edit copies the path through replicated definitions.
4. To reproduce a measured design send only `patch.separate` with `stock`, `index`, `source` from the comparison and `expected` from the row ID. Both model hashes are checked. A comparison of a patched source refers to that intermediate model. Persist the intermediate version first if needed. Save with `save_assembly` only with write authority. The operation makes no workflow calls.

```json
{"source":"grid","sharing":{"stock":"energy","locations":true}}
```

The default measurement is the first root measurement, otherwise the first available. If there are no measures the report contains inventories only. The UI retains extrema in time order while reducing each history to at most 162 plot samples. It displays up to 32 locations and 24 missed checks. Exported JSON includes the exact source and candidate IDs. Plot data is omitted. Page further before claiming full coverage.

## Evidence and scope

```sh
node scripts/verify-storage.mjs
lean -DwarningAsError=true kernels/storage/Storage.lean
npx vitest run tests/unit/studio-sharing.test.ts
```

- [Independent calculation](../../scripts/verify-storage.mjs) enumerates explicit partitions for nine tree shapes, checks the initial inventory, integrates an independent integer controller and compares the installed Euler system at every step. The [record](review/storage.json) covers 906 configurations, 448,495 installed level readings and 235,530 controller decisions. A separate 64-branch tree tests six ranks of a space of 18,446,744,073,709,551,617, including adjacent values beyond safe JavaScript integers.
- [Lean 4](../../kernels/storage/Storage.lean) proves the index range and both round trips for arbitrarily nested products of choices. Preservation of the selected opening requires each junction's opening to equal its children's combined opening. These proofs do not verify the TypeScript implementation, solver, other dependent stocks, or physical equipment.
- [Boundary checks](material-balance.md) test balances, transport and signed movement. The [browser test](../../tests/e2e/sharing.spec.ts) checks selection, two resolutions, draft adoption, undo and local isolation. The [MCP test](../../tests/unit/cloud-mcp.test.ts) exercises signed gateway traffic, a read-only token and stale candidate refusal.

## Design references

[Compositional Modeling with Stock and Flow Diagrams](https://arxiv.org/abs/2205.08373) motivates identifying stocks through explicit open interfaces. Fabric1 restricts this to a tree of installed owners with one authoritative opening. It does not implement arbitrary categorical colimits. The [FMI standard](https://fmi-standard.org/docs/3.0.2/) offers related vocabulary for declared model interfaces and initialization. This editor does not import FMUs.
