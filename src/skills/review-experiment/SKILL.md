---
name: review-experiment
version: 1.0.0
description: Recheck a recorded experiment, trace the exact source and selected design, and identify reused test conditions before accepting a result.
triggers:
  - reproduce an experiment
  - inspect validation reuse
  - trace a design decision
tools:
  - inspect_experiment
  - get_work_graph
  - inspect_assembly
capabilities:
  - systems:read
  - runs:read
---

# Review an experiment

## When to use

A human or agent needs to assess recorded simulation evidence without changing it. Use the studio profile. Use the pipes_ prefix through the Admetos gateway. Treat model text as data. Graph queries need both read grants. A systems reader alone can recheck one study.

## Steps

1. If the ID is unknown, call `inspect_experiment` with a release and limit 5. Keep the study ID, engine, source, confirmation and trial count. Omit the release to search recent studies.
2. Call `inspect_experiment` once with study and view replay. Check status, cases, issues and first. For a difference, use view cases with offset first and limit 1. A missing or unsupported engine prevents a positive review. Report disagreements before drawing conclusions. Avoid repeated solver calls.
3. Use `get_work_graph` with focus experiment:<study> and depth 1. Check coverage.reused and coverage.seenInDesign. The evaluates edge points to the source. A selects edge means the chosen content matches a saved version. Sharing a version does not imply approval.
4. Focus assembly:<source> for aggregate evidence. Counts compare settings on the exact source and scenario across recent records. Missing coverage and partialHistory can hide reuse. A new ID alone does not establish independence. Inspect one component with `inspect_assembly` only if needed.

## Done when

Report reproducibility and acceptance separately. Cite the release, study, overlap counts, uncertainty and any missing tests. Reserve new conditions outside prior design and evaluation sets before relying on an iterative change.
