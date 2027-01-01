---
name: rehearse-a-transition
version: 1.0.0
description: Schedule parallel changes under a measured limit. Test partial completion, compare rounds and check a reported handoff before moving on.
triggers:
  - plan a system changeover
  - which changes can finish in any order
  - check an intermediate configuration
tools:
  - check_transition
capabilities:
  - systems:read
---

# Rehearse a transition

## When to use

Use check_transition with read access to ask which settings can move together. Every case starts at the model's initial conditions. Review physical transients and actual authority separately. Stop if the model cannot represent an intermediate configuration.

## Steps

1. Use a saved source ID. Ask for query show settings or targets. For an example use `{"source":"changeover","query":{"preset":"changeover"}}`. Page by top-level offset and limit. Use next from the response.
2. For your system send query spec with target, reading, hierarchy, changes, optional exercise and tolerance. Add rule with bound, direction minimum or maximum, goal fastest or reserve, agents, optional rounds, workers by path, before pairs and apart pairs. Before means the first job must be reviewed in a previous round. For the example, rule can replace the preset rules.
3. Ask for show quote with expected set to the source reference. Check cases, work and budget. Then use summary with expected set to the request. Keep the identical input on each call. Set expected to the returned digest for plan pages.
4. Use options for the counts by round. Optimal is relative to the model, rules and checked states. Feasible has unresolved alternatives. If unknown or blocked, do not recommend a rollout. Use hazard for a group whose endpoints pass while a partial completion fails. Use case with at set to the witness number.
5. Ask for round with its one-based number. Test a different wave with show test, at set to a reachable case and paths listing the changed settings in that wave. Check witness and worst before proceeding.
6. For follow supply journal with plan set to the digest and entries in receipt order. Use setting entries with round, receipt, zero-based job, crew, outcome and confirmed value. A separate review entry has round, receipt, reviewer, reading and accepted. Require independent evidence. Replaying identical entries is safe. Stop at the first hold. An uncertain result requires reconciliation with the original operator.

## Done when

Report the chosen sequence, measured bound and units, weakest case, alternatives, unresolved evidence and latest independently checked round. The receipt check cannot authenticate an actor or release a job.
