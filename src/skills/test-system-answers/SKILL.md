---
name: test-system-answers
version: 1.1.0
description: Run bounded answer tests on published systems, compare paired results and propose a revision without touching live outcome metrics.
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

Compare an output against fixed reference answers. Use the evaluate-a-system skill first to check scheduling, then obtain human publication of each version. Only read-only agent tasks and optional human approvals qualify. Do not use secrets or private customer data.

## Steps

1. Use `get_system` to identify the output task in each published version. Keep workers on the same model, instructions and price schedule for a fair comparison. Record those settings alongside the report.
2. With the designer profile, call `register_benchmark` once. Provide a retry key, name, version, output task ID, optional baseline and baselineOutput IDs, grader, repetitions and cases. Each case has a distinct input and an expected answer, both strings. Choose text for exact trimmed answers, label to ignore case, number with optional absolute tolerance, json to compare structured values, or route for a decision taken on every path. For route, use the exact declared label as the expected answer. Check precision by chosen route separately from execution failures. One to five repetitions, up to 64 inputs and 120 projects total. One repeat of one input on two versions costs two projects.
3. Check the returned maxCostMicros against your approved budget for the entire test. Stop if it exceeds the limit. Registration alone starts nothing. Reuse the returned id as benchmark. Call `launch_trials` with the approved maxCostMicros, start 0 and count up to 4. Retry a lost response with the same range. A slot has one project even across agents.
4. Run the work-a-project skill with ordinary read-only workers. Keep reference answers out of worker context. Leave approvals to a person. For the next slot, read `get_benchmark` and use next. Bound count by the remaining slots. A null next means all slots started. Wait for completion using the same ID. Avoid polling per task.
5. Compare the proportion of cases passing every repetition, execution failures, cost per correct answer and paired gains and losses. Request full only for case or project detail. Canceled and failed projects count as misses. The paired p-value assumes independent cases. Avoid tuning against the same test and reporting it as fresh evidence.
6. Draft a revision against the failing cases and simulate it. Ask a reviewer to supply fresh inputs and publish the candidate before repeating the comparison.

## Done when

The test is complete or you reported a concrete block. Return its ID, version IDs, repetitions, case count, evidence, spend, and the decision. State who supplied the labels. An agent-authored test is development evidence.
