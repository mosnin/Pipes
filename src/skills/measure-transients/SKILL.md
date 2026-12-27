---
name: measure-transients
version: 1.0.0
description: Test how a shock grows or fades across a nested system. Compare signed replays, measured outputs and hidden source combinations.
triggers:
  - measure shock propagation
  - test transient amplification
  - find a hidden disturbance
  - compare recovery times
tools:
  - inspect_assembly
  - simulate_assembly
capabilities:
  - systems:read
---

# Measure transients

## When to use

A nested model must absorb a disturbance, or the observations may hide a problematic combination. Use the studio profile. This skill only simulates. Never change real equipment, stock or customer records.

1. Choose an authorized saved `fs_` source or try `supply`. Ask `simulate_assembly` for `{"source":"supply","response":{"view":"plan"}}`. Inspect the cost, units, time, stock paths and watched outputs. Use `inspect_assembly` with the parts or controls view if needed.
2. Use the default spec only if its scales make sense. Each input and output is `{path,unit,scale}`. A scale is a physical amount. Set `at` on the model clock, `timeUnit`, `dwell`, `band`, `limit`, `probe` and `tolerance`. Put constant overrides in `settings` and a controller scenario ID in `exercise`, both inside the spec. Limit the test to eight sources and sixteen outputs.
3. For the locally strongest response omit `mix`. With several sources, try `"least-visible"` or a signed weight per full input path in `mix`. The vector is normalized before applying each scale. A zero local map defaults to equal weights. Test other directions separately.
4. Replan after any change. On the same source and spec send `response.expected` equal to the returned `fr_` ID and omit `view` for the summary. Do not include an unchanged default spec. Read `review`, `advisory`, `missed`, `rank`, both replays and `matched` before interpreting `estimated`.
5. Request just the missing evidence. Use `sources`, `effects`, `trials` or `events` with top-level `offset` and `limit`. Use `trace` with an optional watched top-level `path` and `samples` from 2 to 256. For effects or trace, set `response.sign` to `plus` or `minus`. Request `matrix` with a zero-based fine sample `response.index` after the shock. Detailed views simulate again.
6. Request `replay` once to transfer the plan and result checksum. Keep the source ID, response ID, applied direction, clock, units and failed checks. A checksum detects disagreement and conveys no approval.

## Interpretation

- The local envelope may pick a different direction each tick. The two full replays use one fixed mix with opposite signs. A different mix may reveal an interaction.
- Report amplification only with matched source and output scales. Otherwise report scaled response. Distinguish model targets from the response limit.
- If a direction is hidden, try an independent signal. If the clock, probe, replay, event or resource checks disagree, describe the issue and hold the conclusion for review.
- A sampled recovery through the window cannot establish long-term stability. Never approve a deployment from this test.

## Done when

Return the tested source and setup, both signed peaks, recovery status, hidden directions, failed targets and warnings. State which independent measurement or alternate mix would most challenge the conclusion.
