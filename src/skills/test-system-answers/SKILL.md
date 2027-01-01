---
name: test-system-answers
version: 1.5.0
description: Run bounded answer tests on authorized systems, compare paired results and propose a revision without touching live outcome metrics.
triggers:
  - compare two system versions
  - test agent answers
  - measure repeated correctness
tools:
  - list_systems
  - get_system
  - register_benchmark
  - launch_trials
  - get_benchmark
  - measure_system
  - refine_system
  - project_queue
  - work_project
  - draft_system
  - evaluate_system
capabilities:
  - systems:read
  - systems:write
  - runs:read
  - runs:write
---

# Test system answers

## When to use

Compare an output against fixed reference answers. Use the evaluate-a-system skill first to check scheduling, then get human approval for a test-only candidate or use a published one. A baseline must be published. Only read-only agents, field rules and optional human approvals qualify. Do not use secrets or private customer data.

## Steps

1. Use `get_system` to identify the output task in each version. For testing state, check testing.expiresAt and testing.limit minus testing.started. A case costs one candidate project per repetition. Slots are shared. Pause on expiry or revocation. Only a human can authorize another window. Keep workers on the same model, instructions and price schedule for a fair comparison. Record those settings alongside the report.
2. With the designer profile, call `register_benchmark` once. Provide a retry key, name, version, output task ID, optional baseline and baselineOutput IDs, grader, repetitions and cases. Each case has a distinct input and an expected answer, both strings. Choose text for exact trimmed answers, label to ignore case, number with optional absolute tolerance, json to compare structured values, or route for a decision taken on every path. For route, use the exact declared label as the expected answer. Check precision by chosen route separately from execution failures. One to five repetitions, up to 64 inputs and 120 projects total. One repeat of one input on two versions costs two projects.
3. Check the returned maxCostMicros against your approved budget for the entire test. Stop if it exceeds the limit. Registration alone starts nothing. Reuse the returned id as benchmark. Call `launch_trials` with the approved maxCostMicros, start 0 and count up to 4. Retry a lost response with the same range. A slot has one project even across agents.
4. Run the work-a-project skill with ordinary read-only workers. Keep reference answers out of worker context. Leave approvals to a person. For the next slot, read `get_benchmark` and use next. Bound count by the remaining slots. A null next means all slots started. Wait for completion using the same ID. Avoid polling per task.
5. Compare the proportion of cases passing every repetition, execution failures, cost per correct answer and paired gains and losses. Request full only for case or project detail. Canceled and failed projects count as misses. The paired p-value assumes independent cases. Avoid tuning against the same test and reporting it as fresh evidence.
6. For voting on an entry route, use 12+ distinct cases and 3 or 5 repetitions. Odd cases select a voting rule. Even cases check it once. Compare added calls, tokens, splits and cost with gains. If voting.origin exists and you have explicit systems:read and runs:read, call `refine_system` with benchmark alone to draft and simulate it. Never tune again on those held-out cases.
7. To test a field rule instead, register one version with route grading and `"thresholds":{"field":"amount","op":"gte","values":[800,1000,1200]}`. Set 1 to 12 distinct integer thresholds before seeing results. Choose a two-route entry agent without votes or skills. Dependents must withhold its answer with waitOnly. Match selects the first route. Use at least 16 distinct integer inputs at that field. Sorted odd and even positions each need three cases per route. Odd positions select one perfect rule. Even positions check it once.
8. With threshold.origin, use `refine_system` with benchmark alone. Inspect `measure_system` with the new version and shadow true. It replays up to ten closed parent decisions without effects. Review changed and stopped cases, including accepted work. Agreement cannot establish accuracy. Confirm units, exceptions and missing fields with a person.
9. After test approval or publication, pair the candidate against its published parent. Set both outputs to origin.task and grader to route. Supply new independently labeled inputs. Inspect get_benchmark review.signal, extraCostMicros, votes and splits. Hold on overlap, losses, failed runs or inconclusive evidence. Report spend and P95 even when accuracy improves.
10. For numeric feedback gates follow the compare-review-cutoffs skill before registration. Grade the returned output and declare alternative cutoffs up front. Never fill unknown rounds with guesses.
11. For a manual change, draft a revision against the failing cases and simulate it. Ask a reviewer for fresh cases and test access before comparing it.

## Done when

The test is complete or you reported a concrete block. Return its ID, version IDs, repetitions, case count, evidence, spend, and the decision. State who supplied the labels. An agent-authored test is development evidence.
