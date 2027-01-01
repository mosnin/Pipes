---
name: compare-pool-limits
version: 1.1.0
description: Count independent installations under shared resource limits, compare upgrades at integer prices and replay a whole-system witness.
triggers:
  - count eligible combinations across many copies
  - choose between increasing a grid and a reserve
  - price a change to shared capacity
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Compare pool limits

## When to use

A system carries installed startup plans. Repeated components can be independent below a parent with concurrent or exclusive reservations. Shared signals and measurements keep their participants in one local model. Read and compare with systems:read and inspect_assembly only.

## Steps

1. Pin a source revision. To learn use source "region". Set view "structure" with structure {"scale":{"show":"quote"}}. Read total as a decimal string. Confirm distinct models, local replays, work and pool count. If a coupled block is too large, keep the checks and use test-installed-modes to examine a page instead.
2. Omit show to count the current region. Keep expected and repeat the request unchanged on every detail call. Read fit, local, held and unknown as disjoint counts. Eligible means passed local checks. Held means eligible and over at least one shared limit. Never infer probabilities. For witnesses pass show "replay" and the exact string id from held.first or local.first. Review the full run. Stop on any disagreement.
3. Request show "pools" for id, unit, existing limit, proposed limit, peak among local passes, count above and count above this pool alone. Show "groups" separates occurrences and models. Show "totals" lists joint demands, counts and a representative id. Use outer offset only when needed. Repeated usage of a pool can overlap. Do not sum per-pool misses.
4. Compare a new summary with scale.request {"budget":20,"prices":{"grid":1,"reserve":1}} or {"limits":{"grid":1493}}. Budget permits increases from the current design. Prices default to one. Show "frontier" returns the first spend for each strict gain. Use the new expected. A larger budget may not improve coverage. Use show "signals" and optional request.observed for a conditional count. Omitted readings remain unknown. Never use a conditional result to claim all loads fit.
5. For an independent arithmetic check use show "proof" with the same expected and request. Keep source_sha256. This describes a checkable file, not a verifier result. To run it, retrieve show "ledger" once. Save the structured response as JSON without copying the full table into the conversation. From a trusted Pipes checkout run node scripts/check-joint.mjs study.json <source_sha256> with Lean 4. Compare the returned study and source IDs. Always distinguish the proof of an arithmetic optimum from the accuracy of the simulation inputs.
6. Optional draft with explicit design intent. Remove all reading filters. Confirm prices, proposed changes and remaining misses. Preview with show "preview" plus request and expected. Obtain checked. Only with systems:design call save_assembly using the same source and patch {"scale":{"request":<same>,"expected":<summary>,"checked":<reviewed>}}. Confirm the child id, rerun a fresh summary on the child and compare baseline against the reviewed fit count.

## Done when

Return source, expected, selected count, remaining misses by cause, impact on eligible cases, spending and a witness. Stop if a required limit, unit, price or exclusivity premise is uncertain. A stored proposal changes a model. Never purchase, dispatch, activate or promise a real resource.
