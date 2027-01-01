---
name: check-review-agreement
version: 1.0.0
description: Compare two versions against private reference answers, group related cases and detect regressions hidden by repeated examples.
triggers:
  - assess accuracy by incident family
  - compare a reviewer with reference labels
  - check whether repeated cases conceal a regression
tools:
  - get_system
  - register_benchmark
  - launch_trials
  - get_benchmark
capabilities:
  - systems:read
  - systems:write
  - runs:read
  - runs:write
---

# Check review agreement

## When to use

Compare an authorized read-only candidate and a published baseline with fixed reference answers. For an existing test start at step 4. Use independent, approved cases. No secrets. Keep the private register out of worker instructions, logs and subsequent prompts.

## Steps

1. Resolve version and output IDs with get_system if needed. Predeclare a stable private family key for each case. Use the same key for variants of the same incident. Preserve the original split across repeats. Keep development separate from holdout. Do not try new keys to improve a result.
2. Register once with register_benchmark and a stable key, name, version, output, baseline, baselineOutput, grader, repetitions, agreement and cases. Example agreement is {"reference":"registered","minimum":80}. Use reviewed only for independently reviewed answers. The integer minimum is a percentage of fully reliable families. Each row needs input, expected and family strings. Use label for case-insensitive labels, route for exact decisions. Use no cutoffs or thresholds. At most 64 cases and 120 total projects across versions and repeats.
3. Confirm the entire maxCostMicros ceiling and dispatch authority. Call launch_trials with benchmark, start (zero based), count (1–4) and that ceiling. Reuse identical ranges on retry. Use separate worker sessions with only the access they need.
4. Call get_benchmark with benchmark for progress and next slot. Once complete request {"benchmark":"…","split":"summary"} for the compact decision. Use split holdout, development or all only when required. No pagination or full flag with split. An empty split returns a null report. Use full only for an authorized trial investigation.
5. Explain family gains, losses, the lower holdout bound and the two-sided paired p-value. Every repetition of every case must pass. Failed projects count as misses. An apparent improvement by case can conceal lost families. Check balanced accuracy and Cohen's kappa only for categories. Never infer reference labels from small cells.
6. Treat ready as a request for human review. Stop on a missing split, overlap, failures, regressions, insufficient sample, a missed floor or weak evidence. Request fresh independent cases after tuning. Never deploy from a score.

## Done when

Return the test ID, decision and reason, holdout coverage and uncertainty, unresolved limitations and the next authorized action. Omit raw cases and keys.
