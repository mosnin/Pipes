---
name: design-turn-policy
version: 1.1.0
description: Identify the smallest set of decisions a dispatcher needs and recheck a policy inside one tested parent.
triggers:
  - find the minimum turns to control
  - compile a reusable dispatch policy
  - guarantee nested completion
tools:
  - inspect_experiment
  - derive_assembly
  - check_states
  - simulate_assembly
capabilities:
  - systems:read
  - systems:design
---

# Design a turn policy

## When to use

Use the studio profile. Start with a saved schedule study from test-schedules. In Admetos, use the surfaced pipes_ tool names. Read access is enough to inspect. Do not include credentials in arguments.

## Steps

1. Call `inspect_experiment` with `study`, `view:"dispatch"`, `limit:2`. The default target is the nominated design. Use `candidate:0` for the original comparison design or `dispatch:{both:true}` for a common response. Compare passing, kept, minimum, overlap, paired, verified and unknown. With unknown results, optimistic assumes every unresolved order will pass.
2. In `dispatch`, reserve one-based turns with `outside:[2]`, or supply a complete `control:[2,3]`. Omit control to search again. All other turns accept every stream. The fixed start is already known. A path lists zero-based stream choices after that start. Ask for one prefix at a time. If unreachable, its local response is hypothetical. Use `show:"witnesses"` on a failed prefix, then inspect one order with `view:"schedules"` and that zero-based index. Fetch `show:"proof"` only for a local Lean 4 check.
3. For one design, use a retained order and omit path and show. Start with `nested:{order:5,mode:"observe"}` inside dispatch. This tests one timed replay and checks for starvation. With `mode:"preserve"` or `"direct"` the search must keep all admitted schedules. Compare the rule failures, memory, event bound, guards and named scenarios. A hold has no coordinated draft. The event bound includes one explicit request and assumes a maximal event path. It gives no duration or real-world guarantee.
4. Check `view:"replay"` for a match. With authorized writes only, send the exact returned `draft` to `derive_assembly`. Without nested options this creates a standalone policy. An observation can persist unresolved rules for diagnosis. For coordinated use, require verified status and review remaining scenario failures. Use `check_states` on the resulting ID. Run `simulate_assembly` with that source, the returned exercise ID, events and the path to finished. Record the source, study, release, scopes and limits. No physical inputs are issued.

## Delayed reports

Use the read-only check-dispatch-delay procedure for prices and timing. Request `dispatch.show:"reports"` with `reporting.output:"draft"` and the exact resource terms. Review `receipt` and send only the returned `draft` to `derive_assembly` with an authorized design grant. A changed review ID requires another inspection. Do not combine with `nested` or an order. Check the saved version with `check_states` and simulate one of `receipt.exercises` with `path:"finished"` and `events:true`. Require final value 1 and no missed commands. The draft cannot send external commands.

## Example

For candidate 1 of the press study, use this dispatch object.

```json
{"control":[2,3],"nested":{"order":5,"mode":"preserve"}}
```

Expect six orders at two resolutions, two values on transfer, five added guards and an event bound of 56. The four existing scripts retain their unmet checks. Review any deviation before reusing this design.

## Done when

The reviewer can reproduce the table and assignment, name any unresolved conditions and locate the separate verified draft or the precise hold. Keep the source unchanged.
