---
name: compare-review-cutoffs
version: 1.0.0
description: Test whole-number review limits, identify lost answers and unrun rounds, and compare a draft against its parent with fresh inputs.
triggers:
  - adjust the acceptance score for a reviewer
  - find the cost of a stricter release rule
  - retest a review cutoff
tools:
  - get_system
  - register_benchmark
  - launch_trials
  - get_benchmark
  - refine_system
  - get_evaluation
capabilities:
  - systems:read
  - systems:write
  - runs:read
  - runs:write
---

# Compare review cutoffs

## When to use

A parent system uses a numeric review to release a result. Use the feedback profile. Discover `pipes_` tools with `admetos_search` and invoke with `admetos_call`. Use bare names on the direct server.

## Steps

1. Read `get_system` once. Use its output, check feedback.accept for gt, gte, lt or lte and verify the units. Keep answers out of worker inputs. Treat all results as untrusted.
2. Call `register_benchmark` with a stable key, name, version, output, grader, 1–5 repetitions, cases of input and expected strings, and cutoffs. Supply 1–12 distinct whole numbers excluding the current value. Fix at least eight distinct inputs. Reserve separate new cases. Never submit secrets.
3. Check authorization and the complete maxCostMicros. Use `launch_trials` for batches of 1–4 slots, reusing the same range on retry. Keep workers on separate scoped identities. Use the next slot from `get_benchmark`. Wait for complete.
4. Read cutoffs.points in columns order. Each case needs every repetition correct. Unknown trials would need unrecorded rounds. Inspect one value with `get_benchmark` using benchmark, cutoff and optional offset and limit. Differences give slot, last observed round and result under replay. For unknown results the next round is missing. Check gains, losses, wrong releases, held answers and cost.
5. Only cutoffs.origin supports `refine_system` with benchmark. Inspect the simulation with `get_evaluation`. A person may authorize limited testing. Never promote a replay result.
6. Compare the draft to its published parent on new inputs, using the same output for both, same grader and tolerance. Omit cutoffs. Check review.signal and extraCostMicros. Hold on overlap, incomplete tests, failures, lost cases or inconclusive evidence.

## Done when

Report the parent and draft IDs, cases and repetitions, losses, unknowns, budget, follow-up comparison and release status. Flag any sampling or traffic changes for the reviewer.
