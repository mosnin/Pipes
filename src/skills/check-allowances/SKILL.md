---
name: check-allowances
version: 1.1.0
description: Find the largest whole-unit reservation a shared resource can support across one or every copy of a subsystem.
triggers:
  - replace every copy of a component under a shared budget
  - measure headroom across installed systems
  - explain the first rejected unit
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Check allowances

## When to use

A proposed replacement or extra reservation must fit one pool. The children of each installation either overlap or take turns. The parent always holds its own amount. This study covers a fixed design revision. Use verify-reservations to quantify missing local charges before pricing replacements. Use compare-pool-limits for a population of operating conditions.

## Steps

1. Call `inspect_assembly` with `source`, `view:"structure"` and `structure.allowance`. Use `{"show":"catalog"}` there only if you need the pool IDs or example installation paths. The empty path denotes the root.
2. When the path is known, go straight to `{"request":{"pool":"power","path":"north.unit1","copies":"definition","change":"replace","ask":1550}}` in that field. Use source `regions` for this example. Choose `one` for a single location. A replacement must include all descendants. Choose `increase` to add to current demand. Omit `ask` for the bound alone.
3. Keep the source revision, request and `expected`. A bounded result identifies the inclusive maximum and first rejection. A zero maximum admits zero. Blocked means even zero fails. Incomplete means a retained installation lacks an explicit charge.
4. For evidence, repeat exactly that request with `expected` and one `show` value. Use `witness` for one failing combination, `lines` for the fixed charge at each simultaneous copy count, `copies` for target paths, `missing` for gaps or `parts` for parent indices. Pass `next` as outer `offset` only if another page is needed.
5. Request `proof` for a Lean claim and source hash. Request `ledger` only if you need the numeric input. Use the matching Fabric1 checkout and `node scripts/check-allowance.mjs ledger.json "$source_sha256" > Allowance.lean`, then `lean -DwarningAsError=true Allowance.lean`. Check file in the studio compares a saved report with the current design. The theorem assumes the projected charges and overlap rules.

## Done when

Report the unit, limit, selected copies, change, maximum, predicted peak and first rejection or missing declaration. Confirm that each replacement covers its full subtree within the bound. Check all other pools and an assembled candidate before adoption.

## Stop conditions

Stop on an unknown revision, incomplete coverage, missing grant or an unsupported assumption about overlap. A budget bound cannot certify compatibility, issue a grant or authorize deployment.
