---
name: observe-a-handoff
version: 1.0.0
description: Turn a verified schedule into a reusable team project. Collect independent job records and stop for a human review after each round.
triggers:
  - observe a changeover
  - run a handoff project
  - verify timed observations
tools:
  - save_assembly
  - check_transition
  - draft_system
  - evaluate_system
  - launch_project
  - project_queue
  - work_project
  - get_project
capabilities:
  - systems:read
  - systems:design
  - runs:read
  - runs:write
---

# Observe a handoff

## When to use

A timing study passed and a team has independent records. Keep design, launch, observation and review separate. Load only the operations for your assignment. There is no dispatch authority.

## Steps

1. Designer. Save the assembly. Use check_transition with the saved source and show timed. Keep the verified digest, clock, specification and rules. For the example use preset transfer. Call draft_system with timed containing source, expected (the timing digest), strategy responsive or fixed, and the original preset or spec, rule and clock. Evaluate the returned version with evaluate_system. Ask a person to review and publish it. Hindsight is never eligible.
2. Coordinator. Launch only the reviewed version with launch_project and a fresh key. Keep that key on retry. Assign an independent observer per seat. Identify the final review ID for this installed copy.
3. Observer. Use project_queue only if needed. Set timed and readOnly true and role Handoff observer for queue and work_project claim. Pin the project, taskId and timedGuard containing version, expected, review, attempt and cap in micros. Use a new key per command and reuse only for a retry. Act only on fresh work. Ignore private context outside work.timed.
4. Check the original job record independently. Report the actual launch and arrival ticks, value, exact unit and unique opaque evidence ID. Use work_project op report with taskId, attempt, success true, costMicros and result as a JSON string containing ticket, issued, arrived, value, unit and evidence. Never invent a reading or copy an expected value into a missing record. For unavailable evidence report failure. A valid out-of-range reading or disagreement stops work.
5. Wait for an independent person to check the original records and record the review tick, measurement and evidence. The final reviewer also checks any handoff target at the end of the model. An observer cannot review the same system. Never advance on silence, breach or rejection.
6. Reviewers with both read permissions can call get_project with project and timed set to one task ID. Follow next via offset. Keep references private. Replay an exported history using test-dispatch-windows against the pinned study only.

## Done when

Return the project, installed review ID, status and evidence reference for your assignment. A finding is not a command. Escalate missing, contradictory or unverified evidence to the responsible person.
