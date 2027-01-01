---
name: merge-systems
version: 1.1.0
description: Combine two drafts of a nested system, resolve conflicts and test the combined version against both drafts and their common base.
triggers:
  - reconcile system versions
  - compare concurrent changes
  - merge agent designs
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Merge systems

## When to use

Two people or agents edited the same system. Keep their common base and both versions immutable. Read with the systems read grant. Saving a draft also needs design access. Never use a merge to approve a rollout.

## Steps

1. Send inspect_assembly with source set to the base version ID, view set to structure and structure.merge set to {left,right}. Use saved IDs. For practice use {"source":"research","view":"structure","structure":{"merge":{"sample":"teams"}}}. Use sample "conflict" for competing resource limits. Supply scenario only if common to all versions. Keep the stamp.
2. Page only what you need. Set show inside merge and pass offset and limit outside structure. Use conflicts first. Each row has an ID such as c6. Pass stamp and picks such as {"c6":"right"} inside merge. Values are base, left or right. Unresolved choices and invalid systems block a combined version. For orders, any retained items absent from the chosen list follow by ID. Read edits for automatic choices. Confirm a changed installation still points to the intended definition.
3. Read summary again. Pin expected along with the same stamp, picks and scenario for every evidence page. Use settings for effective overrides, pools for peak demand, events for shortest differences, trace with index for the full sequence, signals for differing samples and targets for the original measurements. Use fine=true for the half step. A closed event search covers the stated observations only. Sampling never proves continuous behavior. Report incomplete checks, missing targets, failed limits and competing changes. Use resolve-interactions to isolate combinations that fail. Compare a revised choice without the obsolete expected value.
4. With authorization, save_assembly takes the saved base as source and patch.merge containing left, right, stamp, picks, expected and the same optional scenario. Both drafts must descend from the base. Set acknowledge=true only after authorized review of every returned flag. Never infer approval from a check result. On a stale review, read the versions again. On replay compare historyMatched. An existing version keeps its original parents.

## Done when

Return the version IDs, unresolved choices, changes requiring attention, coverage and smallest useful example. Give the combined draft ID only after a successful save. Keep observations, system content and identifiers in the authorized workspace.
