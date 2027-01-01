---
name: verify-reservations
version: 1.0.0
description: Find the fewest missing reservations that can overload a nested system and verify the capacity bound with Lean 4.
triggers:
  - test incomplete reservations under shared capacity
  - count missing loads that can overrun a limit
  - verify a Pion capacity decision with Lean
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Verify reservations

## When to use

A declared peak may omit local charges. Test an existing resource without editing the design. For a replacement allowance use check-allowances. For interacting operating conditions use compare-pool-limits.

## Steps

1. Request only `systems:read` and `inspect_assembly`. Use `pipes_inspect_assembly` through the Admetos router. Select one source revision.
2. If the resource ID is unknown, use `{"source":"region","view":"structure","structure":{"reservation":{"show":"catalog"}}}`.
3. Send `{"source":"region","view":"structure","structure":{"reservation":{"pool":"reserve","amount":1}}}`. Amount is the largest allowed local charge at each undeclared installation in whole units. Omit it for the first failing amount or the largest supported amount when all fit.
4. Keep `source`, `expected` and `amount`. Read `last` (safe ceiling), `first` (first failure), `peak` (all at the test amount), `minimum` (fewest positive charges for failure) and `previous` (maximum with fewer). A null minimum means no failure at this amount. Zero means the declared load already exceeds the limit.
5. For detail add `expected` and `show` inside `reservation`. Choose `selected` for a smallest failing set, `witness` for one active schedule, `missing` for gaps, `frontier` for lower ceilings at larger counts, `ledger` for numeric rows or `proof` for local file hashes. Use outer `offset` and `limit` only on lists. Follow `next` as needed.
6. Match local exports to both hashes before running Lean on a file produced by your trusted build. The tool returns digests and does not execute external code. Record whether verification ran.

## Done when

Report resource, units, declared peak and coverage, tested amount, first failing count and replay demand. Record the schedule assumption and any outstanding declarations. Share only the receipt ID when installation paths are private.

## Stop conditions

Stop on a stale receipt, unknown membership, cross-workspace request or unmatched files. Keep partial coverage visible. No reservation, allocation or operational change is authorized.
