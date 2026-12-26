---
name: evaluate-a-system
version: 1.3.0
description: Compare scheduling policies on paired simulated cases, inspect regressions and verify a candidate with fresh samples.
triggers:
  - evaluate reliability
  - reduce cost per success
tools:
  - get_system
  - evaluate_system
  - get_evaluation
  - measure_system
  - refine_system
  - draft_system
  - get_observed_map
  - replay_workflow_version
capabilities:
  - systems:read
  - systems:write
  - runs:read
---

# Evaluate a system

## When to use

You have a version and a measurable decision. Record the target, spend and deadline first. Simulation measures scheduling under assumptions. It cannot establish the quality of model outputs.

## Steps

1. Read `get_system`. Before running a simulation use the check-project-limits skill for static costs and review limits. Check failure and timing assumptions with full only if needed.
2. Call `evaluate_system` with version, a fixed seed, trials (24 to 512), rounds (1 to 16) and objective (balanced, latency, cost or reliability). Set an overall trial and revision budget.
3. Compare control and candidate on paired held-out cases. Check lower95 against the target, pass3, regressions, cost per success and P95. Inspect examples first. Request full on `get_evaluation` for search history.
For routed plans check `held` and `candidateHeld` for paths below target or candidate regressions. Inspect byPath in the full report. Check actual decision accuracy separately using the route grader. Compare observed path volume, unsafe reviews and cost in `measure_system` with the equal-weight forecast.

4. If verdict is review and settings improved, use `refine_system` once. It drafts the policy and checks a fresh seed. Inspect the new control. Stop if it fails. Never repeat until a lucky seed passes.
5. For structural changes use `draft_system` with parent. Fix the smallest cause and compare within budget. Use `get_observed_map` and `replay_workflow_version` for observed workflows and check actual outcomes separately.

6. For a published version call `measure_system` once. Compare completion, percentiles and costs against that release’s forecast. The sample is at most 150 recently updated closed projects. Exclude cancellations, disclose unresolved reservations and check grade coverage. Flag unsafe outcomes immediately. Separate independent grades from team grades. Never infer acceptance from completion or from an ungraded project.
7. Use the busiest failure and retry points to request small, targeted changes. Re-run held-out simulations, get human approval, then compare the new version on matched workloads. Avoid causal claims from unpaired production samples.

## Size a fleet

Before dispatch use `measure_system` with `version` and `capacity: {projects:24,intervalMs:10000,maxSlots:32,targetMs:180000}`. Use the actual arrival interval, deadline and allowed staffing. Set optional `pools` per role and kind with min, max and priceMicros per slot. Check the reservation separately from task costs. Report how many allocations and paths were tested. If state is unmet, the closest allocation still fails. If sensitive, disclose the burst and stress misses. Verify service times with receipts before rollout. Never reserve workers from a forecast alone.

## Done when

Report version and evidence IDs, sample size, units, regressions and uncertainty. Leave the exact version for a person to review. Never lower a target to force a release.
