---
name: test-dispatch-windows
version: 1.0.0
description: Test a timed handoff with uncertain job durations. Find a dispatch rule that can use completed rounds without looking ahead.
triggers:
  - plan under uncertain durations
  - check a delayed handoff
  - test which schedule can adapt
tools:
  - check_transition
capabilities:
  - systems:read
---

# Test dispatch windows

## When to use

A change affects a physical or operating state that persists. Use check_transition with read access. This is a simulation. Never issue an action from a recommendation, a case number or a timing digest.

## Steps

1. Start with query show summary and preset transfer for the example or spec and rule from rehearse-a-transition. Keep the verified plan digest. Stop if no schedule passes. This study keeps that grouping and order fixed.
2. Set query show timed, expected to that plan digest and timing to an object with show quote and clock. The transfer preset supplies its own clock. Use absolute dispatch windows per round, duration ranges keyed by installed path, review ticks between rounds, a completion deadline and optional handoff with target and min or max at the end of simulation. A range is [first,last] inclusive in original clock ticks. Durations default to one tick. Every combination must fit the budget.
3. Request timing show summary with timing expected set to the timing request reference. Fixed chooses every start before seeing durations. Responsive can use only earlier completed rounds. Hindsight can see the future and cannot be deployed. A pass requires both step sizes. Treat open as unresolved. Preserve the result digest.
4. To inspect a policy choose timing show certificate and game responsive with timing expected set to the result digest. For each world, choose identifies the calendar. For each defeated plan, defeatedBy identifies a duration world. Request trace with plan and world to inspect one timeline. Page large tables using offset and limit.
5. For timing show follow send history with digest, policy fixed or responsive, current tick now and completed rounds in order. Each round needs issued, arrived by installed path, checked and receipts from the transition rehearsal. Include a separate review after completion and the required gap before the next team. Hold on a late dispatch, incompatible report, missing permission or uncertain measurement.

## Done when

Report the source, selected rounds and clock, worst finish, weakest measured result, unresolved cases and the first conflicting timeline. State which observations drive the next proposal. A sampled model cannot establish behavior between ticks or authenticate a reporter.
