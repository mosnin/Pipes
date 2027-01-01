---
name: analyze-reliability
version: 1.0.1
description: Model shared failure causes across nested systems, find minimal failure sets and compare mitigations under a budget.
triggers:
  - check reliability
  - model a common cause
  - find single points of failure
  - compare safeguards
tools:
  - inspect_assembly
  - save_assembly
  - simulate_assembly
capabilities:
  - systems:read
  - systems:design
---

# Analyze reliability

## When to use

Use for one defined demand or mission with defensible probabilities. Results describe the supplied fault model. For dynamics or sequence-dependent trips, use the simulate-events skill. Use a read token unless a new version is requested.

## Steps

1. Start with `inspect_assembly` on one source and path. Set `view` to `reliability`. Always use the same immutable source when paging. Prefer the summary, then request `risk.section` as `coverage`, `gates`, `causes`, `cuts`, `options` or `model`. Page with top-level `offset` and `limit`. Counts of sets are decimal strings. A blank model returns null in the model section.
2. To author, save leaves first using `save_assembly` with `patch.path` and `patch.faults`. Set `patch.local` true to change just one occurrence. Provide a common `basis`, a local `top` ID, optional probability `limit`, basic `events` and threshold `gates`. A gate takes local IDs and direct `child.failure` outputs. Threshold 1 means any input. Use the number of inputs for all. Equal `shared` IDs across the book denote the same event with identical probability and safeguard. Other basic causes are independent. A shared cause can cast several votes through downstream gates. Never multiply dependent outcomes.
3. Examine omissions, unused declarations, single points and smallest remaining sets. Sets overlap. Do not sum their probabilities. `risk.failed` and `risk.working` fix leaf keys. Use exact keys including the @ prefix. Check the reported risk change. Importance compares forced failure with prevention. Removable risk weights that difference by the current probability.
4. Use `risk.budget` for the maximum additional integer cost. Confirm `complete` before claiming an optimum. `risk.mitigated` previews a previously selected set of safeguards. Cost is charged once per key. Do not add marginal benefits. A zero-risk estimate does not prove safety.
5. To preserve a requested design, pass up to 32 unique selected keys to `save_assembly` in `patch.mitigate`. Shared changes affect all matching definitions in the book. Fixed observations are temporary. Review the new version without fixed observations, recheck its parent and repeat operational checks with `simulate_assembly`. Only the model changes. No safeguards are installed.

## Example

```json
{"source":"inference","view":"reliability","risk":{"budget":9}}
```

This sample uses synthetic assumptions. Inspect one page of residual sets with routing available.

```json
{"source":"inference","view":"reliability","risk":{"section":"cuts","working":["ingress"]},"limit":3}
```

## Done when

Report the source and boundary, mission, input provenance, independent and shared assumptions, coverage gaps, risk before and after, target, total cost and search completeness. State what remains unmeasured. Never infer observed uptime, repair dynamics or field safety from this calculation.
