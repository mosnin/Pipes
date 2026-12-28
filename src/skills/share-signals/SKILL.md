---
name: share-signals
version: 1.0.0
description: Compare signal costs and choose safe commands for nested controls when each can see only part of the available information.
triggers:
  - decide whether a measurement is worth its fee
  - restrict which signals a controller can see
  - price the loss of a sensor
  - test a policy under measurement age and drift
tools:
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Share signals

## When to use

Use this for a continuous assembly with joint controls, declared uncertainty bounds and independent noisy input reports. All subscribers to one signal must receive the same category in each allocation. Control subscriptions describe a model. They do not enforce access to a workspace. No actuation.

## Steps

1. Request only systems:read and simulate_assembly. Start with `{"source":"shifting","recourse":{}}` or a saved source. Retain source, inspect, expected, horizon, winner and selected. Keep costs as fractions. A conflict is different from an over-budget set or an incomplete check.
2. Use show sets, signals or value inside recourse. Page with top-level offset and limit. Repeat any plan and inspect arguments. Pass expected on follow-ups. To change the inspected set, run a new summary with inspect set to its key and without the old expected. The lowest total includes worst command cost plus one fee per purchased signal. Independent replacement losses do not add.
3. Fetch only the local table with show rules and control. A star means fixed. Each digit is a zero-based category in observes order. At a cut use the lower interval. To test one local command use `{"show":"decide","expected":"<id>","packet":{"control":"east.queue.local","readings":{"shift":{"value":1,"age":0},"priority":{"value":0,"age":0}},"hold":0.25}}`. Omit hidden readings. Refresh if age plus hold exceeds the horizon. Never mix reports from different allocation rounds. Keep exact when decimal is absent.
4. Use show reports for joint values, proof for the optimum or contradiction, tie for the secondary mean. Read show file once to edit plan.signals, horizon, budget or spans. Recheck via a new recourse summary. Each signal needs a path, ordered cuts and seenBy controls. Error, drift and fee are nonnegative.
5. Only if authorized to retain a reviewed plan, use systems:design and save_assembly with a saved source and `patch.recourse={plan,inspect,expected}`. No readings, live permissions or commands are installed. Verify the new source.

## Done when

Report the source, choice, assumptions, checked cost, signal access, freshness, conflicting rows or unresolved limits, and any saved version. Distinguish modeled values from observed results.
