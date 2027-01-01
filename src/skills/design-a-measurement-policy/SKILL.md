---
name: design-a-measurement-policy
version: 1.0.0
description: Find a low-cost decision tree when a single setting cannot cover the declared operating range. Bound measurement error and refresh time.
triggers:
  - decide which sensor to read next
  - check a measurement policy
  - find a defensible refresh interval
  - test a policy against uncertain measurements
tools:
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Design a measurement policy

## When to use

Use on a continuous system with declared operating limits and one shared setting. Start with systems:read and simulate_assembly only. An analysis never controls equipment or grants authority to act.

## Steps

1. Start with `{"source":"adaptive","adaptive":{}}` or a pinned assembly. Keep source, expected, status, cost and horizon. For a new design supply adaptive.design with sensors (path, increasing cuts, absolute error, drift per time unit, integer cost), depth, horizon and absolute setting tolerance. Use up to eight independent inputs, ten thresholds and depth six. Use show file to fetch a design only when editing it.
2. Repeat source and design, if supplied. For detail send expected and show inside adaptive. Use tree or sensors with top-level limit and offset. At node r take child 0 for a reading at or below the cut and 1 otherwise. If unresolved, inspect node with id r. Report the conflict within this search space. Never loosen a requirement silently.
3. For one decision use `{"show":"read","expected":"<id>","hold":0.1}` inside adaptive. When status is read, add only the requested reading to samples as `{"path":"<input>","value":0.9,"age":0}`. Send all observations used for this decision, updating ages. Reuse a single reading per sensor. On hold, stop. A modeled command is an analytical result. Preserve the reported fraction. Verify drift, delays, rounding and actuator dynamics separately.
4. With show duration pass grid `{"tick":0.01,"count":400}`. Last and first bound the transition on this grid only. Use show trace for finite RK4 comparisons or phases for the actual switches. Check first deviations and step disagreement. Treat simulation as a separate challenge.
5. For a reviewed design, request systems:design and save_assembly too. Use the original saved source and only `patch.adaptive={design,expected}`. Recheck the returned version. Saving keeps the sensor design without applying a command. On a stale ID, read the new source and restart.

For stationary conditions with exact readings and additive delays, use `choose-an-operating-policy` to compare the regret of buying observations with acting immediately. Validate those assumptions before switching models.

## Done when

Report version, expected ID, depth, worst acquisition cost, shared setting, measurement assumptions, units and remaining risks. Separate a fixed solution, an adaptive solution, an unresolved family and an incomplete search.
