---
name: size-a-system
version: 1.0.0
description: Count exact nested resource allocations, price reserve capacity and compare a selected rank against the installed system.
triggers:
  - size a system under shared constraints
  - check how many allocations can meet regional targets
  - price spare capacity across nested systems
  - test a sizing limit
tools:
  - save_assembly
  - inspect_experiment
  - run_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:design
---

# Size a system

## When to use

A saved release has interchangeable positions and whole-number requirements. Use the studio profile. For existing evidence use only inspect_experiment with systems:read. Add design access and restrict the actual grant to the required tools for writes. Do not send model data to an external solver.

## Steps

1. Start with inspect_experiment, view sizing. For an existing sizing study pass study. Otherwise pass release and spec with policy, or preset regions on the unchanged regional example. Read feasible, optimal, best, positions and blocking. Keep counts and ranks as decimal text.
2. For diagnosis set spec.show to boundaries or limits with path and field. An empty path means the root. Use small pages. Limits apply locally after child rules. A partial threshold table omits levels. Do not interpolate. Adjust a declared bound and compute again if needed.
3. For one assignment set spec.show to assignment with rank and optional path. Prefer frontier for the cost trade-offs. An assignment can fail inside a child even when the total fits. Do not infer behavior from this static count.
4. Agree on independent loads first. Price the exact comparison with view plan, release and spec. For the example use preset regions and the chosen rank. For a custom policy include sizing with policy and rank, synthesis with trials 2 and ranks containing that rank, paired and finer true, design and validation. Use a nonzero frontier rank.
5. With authorization give run_experiment the same release and spec with expected from the plan. Fetch view replay on the returned study. For view sizing check selected equals requested and confirmed is true. If either fails, inspect the cases. Use derive_assembly for an authorized draft only after review.

## Example

Save source regions. Inspect sizing with spec `{"preset":"regions"}`. Check rank `6149196531285513642` using `{"preset":"regions","show":"assignment","path":"east","rank":"6149196531285513642"}`. Use just preset and rank to plan the comparison. It requires 24 simulations. To investigate a failure from the older sampled search, inspect assignment rank `14129926622496892199`.

## Limits

Count up to 32 replacement positions with integer fields and a tree of declared rules. Shared effects must appear in those rules. Unknown interactions, timing, queues and physical safety require independent verification. On state or work limits return the error and suggest coarser units or a new study. A sampled sweep cannot certify an exact count.

## Done when

Return the release, declared limits, total and feasible counts, minimum cost and multiplicity, selected rank, observed resource use, study, confirmed status and first unresolved bound. Record changes to assumptions. Never authorize release or deployment from this calculation.
