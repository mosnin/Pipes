---
name: plan-protection
version: 1.0.0
description: Find the cheapest set of changes that keeps several routes connected under overlapping losses, with auditable bounds.
triggers:
  - compare resilience designs for a nested system
  - minimize the cost of preventing shared failures
  - allocate protections across several service requirements
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Plan protection

## When to use

Use an approved revision and explicit costs. This tests directed connectivity after losses. Run test-shared-causes first if the event assumptions are uncertain. Do not change the installation.

## Steps

1. Start with a summary of one route. This example assigns one unit to prevent each active event. Tolerance is the largest loss cost the route must survive, inclusive.

```json
{"source":"transfers","view":"structure","limit":4,"structure":{"focus":"primary","to":"loss","causes":{"mode":"definition"},"protection":{"tolerance":1}}}
```

2. Pin the returned source in structure.expected. Set protection.also to an array of other {focus,to,tolerance} entries in the same boundary, up to 12 routes total. For real prices supply protection.controls. A change such as {"name":"Isolation","cost":3,"events":[65],"wires":[]} prevents event 65 everywhere. A wires list protects those ranks from all listed causes. Pick IDs from a pinned cause study. Set state to required or excluded for fixed decisions. Existing omissions stay absent.
3. For new settings, drop expectedStudy and recheck the summary. Set structure.expectedStudy to the returned study for evidence. Retain assumptions and pins for every page. Start with section selection, then duties. Ask only for needed pages using top-level offset from next.
4. Choose one obstacle ID from obstacles. Inspect its events, crossing and options with structure.obstacle. Every qualifying plan must hit an option for that loss. A hit alone can leave another route exposed. Use section survivor with duty for a path surviving every listed loss under the plan, or coverage with control for one change.
5. For bounded, report both limits and the tested incumbent. Increase protection.probes up to 8192 or protection.branches up to 4096 for another search. For unknown, no plan is confirmed. For impossible, inspect the loss with no available option and reconsider the allowed changes.

## Done when

Return revision, tolerances, status, assumptions, price bounds, selected changes and route results. Only optimal proves least spend. Treat a shared fix as one cost across all routes. Never infer failure probability, capacity, real-world safety or permission to deploy.
