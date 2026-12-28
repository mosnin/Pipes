---
name: explain-system-changes
version: 1.0.0
description: Explain a change across installed systems. Trace interactions, inspect extreme cases and check the effect of the integration step.
triggers:
  - trace a change to its components
  - explain a shared bottleneck
  - compare nested contributions
tools:
  - explain_change
capabilities:
  - systems:read
---

# Explain system changes

## When to use

Compare a proposal with an existing system under the same seed, inputs and clock. Use a read grant restricted to explain_change. Keep source on a saved assembly ID. Use the same request for every page. This procedure cannot change the operating system or authorize a release.

## Steps

1. For an example send `{"source":"packing","query":{"preset":"packing"}}`. For your own system use query show settings or targets. Keep the source reference. Page with top-level limit and offset using next.
2. Choose a target path, its reading (end, minimum, maximum, change, mean or integral) and a map of changed setting paths to new numbers. Send query show quote, expected set to the source reference and spec containing target, reading, changes, hierarchy (nested by default) and optional exercise. Review calls, work and runnable before simulation.
3. Use show summary and expected set to the request reference. Keep the same spec. For held, report the failing combination or bound without allocating a partial result. A complete comparison may contain cases that miss requirements. Inspect missed before using it.
4. Request show parts at the root, then pass one returned path to inspect its children. Contributions already include interactions. Add siblings once. For a different account use show pairs and the sum of each sibling's alone result. Never add interaction values to contributions.
5. For one changed path use show context or trace. Context gives the weight and two case numbers. Pair witnesses give four. Send show case with at set to a case number for its active settings and both clock readings. A trace reports the instantaneous quantity, even for an integral target. Page only what you need.

## Done when

Report target, statistic, units, hierarchy, baseline, proposed value, change, range across orders, misses and precision. Inspect flat order separately if the grouping is in dispute. This is an allocation under chosen interventions inside one model. Claims about causes in the real system require independent evidence.
