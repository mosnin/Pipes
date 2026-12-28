# Schedule replay

## Decision

A fixed worker pool can spend its first slots on tasks with short downstream paths. Fabric1 uses finished projects to test whether a different queue order could help. The only change it proposes is `priorityMs`, a weight for the longest remaining path. It preserves the planned duration, task descriptions, dependencies, wait-only edges, role, policy, budget, retry limits, outputs and release target. The scheduler and simulator use the same priority rule.

The [interactive example](https://docs.admetos.si/pipes/lab#/evaluations?view=schedule) runs 24 synthetic projects with two workers on the same lease and receipt engine used for interactive projects. An earlier incident-history task frees up the downstream analysis sooner. Sixteen cases fit the rule and eight later cases test it. The newer group takes 13.9% less time on average in replay. This is a teaching case. It establishes no production performance or quality claim.

## Eligibility and limits

1. Use one published version and at most the latest 150 closed project projections by update time. Benchmark trials have their own records. The API labels truncated history.
2. Require read-only agent tasks. Exclude approval, child workflow and external action systems. The budget must cover one reservation for every task and the graph needs enough tasks for contention.
3. Hold any version with an unsafe assessment or outstanding reservation in the window. Keep only completed first-attempt projects with positive integer timings up to one day for every task, within their caps. A review requesting changes excludes that project. Ungraded results inform scheduling only. Review coverage and independent acceptance remain separate.
4. Require at least 18 usable projects and 80% coverage. Sort by actual finish time. Use roughly the first two thirds to fit, keeping ties together and requiring at least 12 earlier projects and six later ones.
5. Compare median and 90th percentile task weights using earlier projects. Prefer fewer slowdowns, then greater mean savings. Commit to one rule before testing the later group. Replay each full duration vector under both queues, including correlated slowdowns. Use the same capacity, dependency barriers and equal-rank tie order as unrestricted claims.
6. Both groups must show at least 5% mean reduction, a positive lower endpoint for the 95% paired percentile bootstrap of mean milliseconds saved, no project slower and no P95 increase. Bootstrap resampling uses whole pairs, 2,000 resamples and a fixed seed. The 5% and coverage cutoffs are conservative product defaults.
7. A qualifying snapshot hashes the method, version, revision, truncation flag and complete window. The draft action recomputes them, rejects stale evidence and binds the new version to source and snapshot. Retries return the same stored version and report. The server runs a separate 256-case scheduler evaluation with a seed derived from the snapshot. A person must publish the exact passing control. Release rechecks the current source and recommendation.

Use separate answer tests, quality reviews and a fresh matched trial before expanding to new workers. Queue replay assumes dispatch as soon as capacity is free and interchangeable workers. It cannot recover waiting time, role contention, network delays, hidden retries, changes in input mix or dependence between repeated projects. Selection on clean completions can bias results. Repeated looks can overstate evidence. Use a fresh comparison when making a release decision.

## APIs and data boundaries

- In **Evaluations → Schedule replay** select a published version. Compare earlier and held-back cases, review the task weights, and choose **Draft and evaluate**. The diagram shows fitted task durations applied to both orders. It contains no individual project trace.
- Signed clients read `GET /api/cloud?learning=<version>`. To apply the returned candidate use `POST /api/cloud` with action `reprioritize`, the source `version` and its `snapshot`.
- Agents call `measure_system` with `version`, `replay: true` and a small `limit`. Only a candidate includes `origin.snapshot`. Send the version and that snapshot to `refine_system`. The existing policy path takes one report ID instead. See the [agent procedure](../../src/skills/replay-a-schedule/SKILL.md).
- Agents need explicit `systems:read` and `runs:read` capabilities for replay. Draft creation adds `systems:design`. A workspace grant is required. Neither responses nor diagrams contain inputs, results, notes or worker identities.
- The outcomes panel separately reports the absolute gap between the released control forecast and observed completion, with Brier score on completed and failed projects. All projects share one fixed forecast, so one calibration bin avoids dividing tied forecasts by their actual outcome. Cancellations are excluded.

## Reproduce

Run `npx vitest run tests/unit/schedule-replay.test.ts tests/unit/cloud-mcp.test.ts`. The parity test drives unrestricted claims, including simultaneous completions and barrier edges, over 320 deterministic DAGs. Tests cover withheld drift, data bounds, cross-workspace checks, stale feedback, late unsafe reviews and resubmission. Browser coverage lives in `tests/e2e/schedule-replay.spec.ts`.
