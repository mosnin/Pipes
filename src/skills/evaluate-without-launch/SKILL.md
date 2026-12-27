---
name: evaluate-without-launch
version: 1.0.0
description: Evaluate a known system version using only two MCP tools. Record paired simulations and report regressions without drafting or starting a project.
triggers:
  - evaluate without launch
  - run a simulation with minimum permissions
  - read paired evaluation results
tools:
  - evaluate_system
  - get_evaluation
capabilities:
  - systems:read
  - systems:design
---

# Evaluate without launch

## When to use

A reviewer has given you an exact version and wants modeled evidence. Get this skill from the kit before using the restricted grant. Confirm the workspace, version, trial budget, objective and limits for this study. Stop if the version is unknown. Do not search other workspaces or request a wider grant.

## Procedure

1. With the direct MCP endpoint, use the two bare tool names. Check `tools/list` once without a profile. For the Evaluations only preset it must contain exactly the two tools above. A profile can hide permitted tools. It never restricts access. For an Admetos mandate, use only separately authorized `pipes_` names through `admetos_search` and `admetos_call`. A local token cannot narrow an organization grant.
2. Call `evaluate_system` once with the approved version and a fresh, recorded seed. Keep the version, full input and returned report ID together. A retry must reuse those inputs. This saves a simulated report in the workspace.
3. Check the returned version. Compare control and candidate over the same trials. Report lower95, p95Ms, perSuccessMicros, gains, regressions and any held paths. State the model and sample count. Missing data stays unknown. Use `get_evaluation` by report ID if resuming. Ask for `full` only to inspect a specific counterexample.
4. Flag regressions and unmet thresholds. Hand the evidence to the reviewer for a separate decision. Do not infer measured service quality, authority to launch or permission to change a design.

## Example

Call `evaluate_system` with `{"version":"<given version>","seed":39117,"trials":96}`. On resume call `get_evaluation` with `{"report":"<saved report ID>"}`. Return IDs and a short comparison. Keep credentials out of the report.

## Done when

The reviewer has the version, settings, report ID, comparison and unresolved concerns. No project was started.
