---
name: check-port-contracts
version: 1.0.0
description: Prove port limits across nested systems, locate missing relationships and test stronger rules on every copy.
triggers:
  - verify a subsystem contract
  - explain a composition gap
  - refine guarantees across installed copies
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Check port contracts

## When to use

Use for static affine information signals. Read with systems:read. Changes are local proposals until the workspace authorizes design access. Dynamic behavior needs a separate check.

## Steps

1. Call inspect_assembly with {"source":"conservation","view":"structure","structure":{"portContracts":{}}}. Substitute a saved assembly ID for real work. For missing declarations, ask for show "ports" and "clauses" first, optionally with definition. Keep the source. Use offset and limit outside structure.
2. Inspect status and first. Margins are limit minus maximum for boundary, local and installed in that order. Null means a prerequisite failed. An installed violation requires model investigation. A local failure means the copy can fail on its declared range. A gap means the equations pass and the public rules are too weak.
3. Keep expected inside portContracts. Ask for show "checks", "nodes" or "proposals" as needed. For one check pass check and show "difference", or show "limit", "support" or "point" plus side. Compare exact fractions. A supporting plane proves an upper bound and the point attains it.
4. To try one rule, pass the summary's edit. To follow gaps use edit = {"expected":"<original pc_…>","refine":8} with 1 to 16 steps. Omit the outer expected on a new edit. For a manual replacement pass edit = {"source":"<fs_…>","definitions":{"part":{"ranges":{"x":[0,1],"y":[0,1]},"provides":[{"name":"Cap","terms":{"y":1,"x":-1},"max":0}]}}}. Each replacement covers all copies. Keep the candidate expected and reuse the same edit on detail pages. Ask for show "refinements" to trace a chain.
5. Only verified establishes every declared check. A step or work limit leaves gaps open. With explicit design authority, call save_assembly using the original source and patch = {"portContract":{"edit":<same edit>,"checked":"<candidate pc_…>"}}. The service recomputes before saving. Read the new version to confirm. No rollout follows.

## Done when

Return the source, status, limiting check, margins, remaining gaps, stop reason and checked version. State the input assumptions. Never infer physical safety, temporal behavior or deployment authority from these proofs.
