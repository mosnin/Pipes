# Replacement limits

[Open the regional inference service](https://docs.admetos.si/pipes/lab#/studio?example=regions&view=capacity&panel=allowance) or go to **System studio → Checks → Capacity → Replacement limits**. Use this study before publishing a component that several installations share.

## Compare a single replacement with a shared upgrade

The example has a 50,000 W supply. Four serving regions each contain eight 1,000 W processors. All 32 processors can operate together. The regions and their parent explicitly reserve zero additional watts.

| Change | Fixed charge | Largest per copy | At the limit | At the next watt |
| --- | ---: | ---: | ---: | ---: |
| Replace one processor | 31,000 W | 19,000 W | 50,000 W | 50,001 W |
| Replace all 32 | 0 W | 1,562 W | 49,984 W | 50,016 W |
| Add to the current 32 | 32,000 W | 562 W | 49,984 W | 50,016 W |
| Replace four whole regions | 0 W | 12,500 W | 50,000 W | 50,004 W |

1. Choose **north.unit1**, **All copies** and **Replace whole subsystem**. Enter 1550. The proposed total is 49,600 W.
2. Open **First over**. The witness at 1,563 W contains all 32 processors. Follow each installation path. **Constraints** separates the charge that stays fixed from the number of copies that can overlap. **Installations** lists every target.
3. Choose **This installation**. The other 31 processors retain 31,000 W. A replacement valid in that one position can be much too large if reused.
4. Choose **All copies** and **Add to current demand**. Now the amount is extra. Asking for 1,550 W more per processor gives 81,600 W.
5. Change the parent rule to exclusive only if a real interlock prevents the regions from running together. In that alternative one complete region is active, so eight processors share the supply and the per-copy limit becomes 6,250 W. Recheck every affected pool, the port contracts and the operating conditions before adopting a design.

## What is being guaranteed

A replacement covers the entire selected subtree. An increase keeps every existing child and adds a charge to the parent at each selected location. Every copy may use any whole number from zero through its allowance. Copies can differ. A definition can occur in several disjoint branches. Fabric1 rejects recursive containment when opening a system.

A parent always keeps its own reservation. Concurrent children add, exclusive children take the maximum. The study assumes these choices reflect actual overlap. An undeclared reservation in the retained tree produces **Incomplete coverage**. Record zero explicitly when appropriate. A missing charge inside a fully replaced subtree is covered by the new contract. The replacement still needs independent evidence that it honors that contract.

A ceiling of zero admits zero. **Already over limit** means even a zero charge cannot help. A fixed sibling or another required component can cause this result. Nothing in this calculation grants execution rights or verifies units, thermal behavior, the ability to meet queue targets, or the feasibility of a new implementation.

## How it works

At each boundary, one possible simultaneous load is `fixed + copies × allowance`. Keep the largest fixed charge for each copy count. Merge exclusive children by taking their union. Concurrent children add the two counts and fixed charges for every pair of terms. This is the max-plus form of an upper envelope. A smaller count can still dominate at low load.

For each count greater than zero, divide the remaining budget by that count and round down. The smallest bound wins. If any fixed charge is already over budget, there is no feasible nonnegative allowance. Distinct counts are bounded by the number of targets plus one. No product of all scheduling choices is enumerated.

The checker traverses the tree again at the accepted boundary, the first rejected unit and the optional test amount. It compares ordinary integer arithmetic, the envelope and the [reservation kernel](../../kernels/resource/README.md). A maximum selects a single contributor in installation order, even on a tie. A disagreement stops the study. The plotted curve is for interpretation only.

## Delegate with a read grant

Use [check-allowances](../../src/skills/check-allowances/SKILL.md) and `systems:read`. Discover the tool name on the Admetos gateway. The native name is `inspect_assembly`.

```json
{"source":"regions","view":"structure","structure":{"allowance":{"request":{"pool":"power","path":"north.unit1","copies":"definition","change":"replace","ask":1550}}}}
```

If either identifier is unknown, use `{"show":"catalog"}` in the allowance field first. The summary includes a revision, `expected`, number of copies, coverage, maximum and the two boundary evaluations. Keep the entire request including the optional test amount. Add `expected` and a `show` value inside allowance for details.

| Value | Result |
| --- | --- |
| `copies` | Target paths |
| `lines` | One fixed charge and allowance constraint per count |
| `witness` | One combination that exceeds the limit |
| `missing` | Retained paths needing a declaration |
| `parts` | Projected rows in parent order |
| `proof` | Lean claim, source hash, size and installation count |
| `ledger` | The same metadata with numeric proof inputs up to 14,000 characters |

Read only the pages needed. Pass `next` as the outer `offset`. A different model, path, selection or test amount invalidates the comparison. Changing the grant can independently end access.

## Recheck evidence

**Export JSON** includes the resolved charges, parent indices, installation labels, conditions and witnesses for this resource. Review the file before sharing. **Check file** reconstructs the result from the open system and compares every field. It does not import, execute or trust the submitted tree. The content reference provides identity. It does not authenticate a sender.

**Export Lean** produces a self-contained file for a bounded or blocked result. You can also use the matching repository revision, Node 22 and Lean 4.37.1. Use a trusted checkout and regenerate proof source from numeric data before checking it.

```sh
node scripts/check-allowance.mjs --system system.json report.json > Allowance.lean
lean -DwarningAsError=true Allowance.lean
```

For a small agent study, save only the `ledger` field as `ledger.json`. Supply the separately recorded `source_sha256` from the proof response.

```sh
node scripts/check-allowance.mjs ledger.json "$source_sha256" > Allowance.lean
lean -DwarningAsError=true Allowance.lean
```

[The general proof](../../kernels/resource/proof/Allowance.lean) establishes monotonicity for each installation independently. The uniform assignment is permitted and dominates every smaller assignment. Two closed evaluations prove that the proposed limit is tight for all natural allowances. One failing evaluation at zero suffices to prove impossibility. The ledger contains numbers and a reference. The theorem assumes those projected amounts and overlap rules. Replay the original model separately to verify the projection.

For load populations use [Joint capacity](joint-capacity.md) and [Shared conditions](shared-conditions.md). To choose actual replacements across many positions, see [System sizing](system-sizing.md). Check [port contracts](port-contracts.md) and [operating limits](operating-limits.md) before a deployment.
