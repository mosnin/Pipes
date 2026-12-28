---
name: challenge-designs
version: 1.0.1
description: Find a disturbance that breaks a leading nested design, compare alternatives and retain evidence for human review.
triggers:
  - challenge a candidate design
  - minimize a regression test
  - compare recovery from shocks
  - verify a resilience search
tools:
  - inspect_assembly
  - save_assembly
  - inspect_experiment
  - run_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:design
---

# Challenge designs

## When to use

Use with the studio MCP profile for deterministic systems with stocks. Work read-only until authorized to record. For a single shock use measure-transients. For replacement assemblies use search-architectures.

## Steps

1. Reuse the saved `release` or save a reviewed assembly once. The built-in example uses `save_assembly` with `{"source":"supply"}`, then `spec:{"preset":"supply"}` on its exact release.
2. For a custom search, start from a reviewed experiment request. Use `inspect_experiment` with `study, view:"spec"` for the original input. Vary only declared `axes`. Each design and validation setting has one physical vector in `resilience` in source order. Use fixed targets and units. Reserve different directions or settings before the search. Sign and scale changes repeat a direction. The challenge probes each single source.
3. Call `inspect_experiment` with `release,spec,view:"plan"`. Check the simulation and sample bounds. If authorized call `run_experiment` with `release,spec,expected` from that plan. Retain the returned study ID. Avoid retrying a failed plan without addressing the stated reason.
4. Read `inspect_experiment` with `study,view:"challenges",limit:2`. Inspect one zero-based round with `index` for the displacement, both signs, step disagreement and warnings. Use `view:"cases"` with the failing candidate and phase. Use `view:"resolution"` with its returned case index for a third clock. The validation phase tests only the frozen choice and baseline.
5. For a cheap regression check use `view:"screen"`. The returned spec, when present, can be planned and run against the same release. It preserves the recorded set of rejected designs and cannot confirm a change. Request `view:"proof"` only for an audit. The Lean source proves minimum case count for the supplied failure masks.
6. For a change require the full study, confirmation, fresh validation and a matched `view:"replay"`. With write authorization, `derive_assembly` with `study` saves a child. Keep promotion and deployment under separate approval.

## Done when

Report version, study, simulations, selected design, strongest counterexample and reserved outcome. A repeated, exhausted, infeasible or uncertain result stays on hold. A finite search cannot guarantee behavior outside the tested cases. Never tune on validation results.
