---
name: plan-startup
version: 1.0.0
description: Choose a bounded set of startup layouts for changing loads, price noisy readings and check one observation against a replayed plan.
triggers:
  - no fixed layout passes all the load cases
  - choose a layout using uncertain measurements
  - find a minimum cost startup policy
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Plan a startup decision

## When to use

Loads can be observed before a simulated run. One layout per case is allowed. Use a single plan for one immutable system. For within-run switching, use the switching model instead.

## Steps

1. Use only inspect_assembly with source, view "structure" and structure {"wiring":{}}. For the rotating cooling example set source "yard" and wiring {"example":"rotation"}. Otherwise give wiring.request from synthesize-wiring including the ports, rules, loads and optional objective. Keep its exact fields. Nominal is case zero.
2. Repeat with show "fallback" and expected from the summary. First confirm what can be observed before startup. Give settings {"layouts":4,"budget":2,"priority":"fewest","signals":[{"path":"east.load","cost":1,"tolerance":5},{"path":"west.load","cost":1,"tolerance":5}]}. Use only declared load paths. Costs are integer units. Tolerance is an absolute reading error. "performance" prioritizes the worst objective. Defaults assume exact readings at unit cost for the first twelve paths sorted by path. Use explicit settings in real studies.
3. On partial coverage, restrict claims to this page. For "uncovered" inspect witness and counts. For "ambiguous" trace confusable pairs and ask for genuinely independent or more precise observations. For "layouts" or "budget" report least, withinBudget and costs. Seek approval before changing real limits. Never infer a safe fallback from least alone.
4. For "ready", repeat with show "route", policy and observed, for example {"east.load":19,"west.load":9}. Send exactly required readings. Stop on outside, changed evidence, unknown loads or missing readings. Multiple matching cases must have one rank. Request show "links" or "tests" with rank, original request and expected only if necessary. Omit settings, observed and policy on those reads.

## Done when

Return source, expected, policy, coverage, rank and cases or the blocking evidence. Report the worst tested result and assumptions. Never activate, save or switch a layout based on this conditional plan. The policy is a simulation aid. It does not authorize external action.
