---
name: plan-repairs
version: 1.0.0
description: Compare repair priorities over time on a nested system. Share crews across failure causes and look up the next inspection decision.
triggers:
  - how many repair crews do we need
  - which fault should we fix first
  - probability of any outage during a shift
tools:
  - plan_repairs
capabilities:
  - systems:read
---

# Plan repairs

## When to use

Use plan_repairs if you have a failure tree and separate hourly failure and repair rates. Each working part fails independently. An assigned crew can repair one failed part. Both clocks are exponential. A higher priority repair can interrupt a lower priority one immediately and without cost. Shared causes fail and recover together. Use a different model for correlated arrivals, partial evidence, travel, service dependencies or noninterruptible repairs.

## Steps

1. Set source to the saved system version. Ask for query show causes at a path, default root. Keep each key once even if several subsystems depend on it. Page with offset and limit outside query. For a synthetic study try `{"source":"inference","query":{"preset":"inference","show":"quote"}}`.
2. For real inputs use spec with hours, reviews (equal periods, first inspection at zero), crews, optional limitMinutes, groups and policies. Each group has id, name, causes (keys), failPerHour, repairPerHour and failed (initial count). Use singletons unless the parts have identical rates and interchangeable roles. Each policy has id, name and priority listing all group IDs in descending priority. Use measured rates. A per-request probability is insufficient.
3. Use show quote with expected set to the source digest. Check work and states. Use summary with expected set to the returned ref. Copy the new digest into expected on later calls with the same source, path and spec. Compare afterInspection with bestFixed. Both use the same crews. The limit concerns expected downtime.
4. Read policies, groups and timeline as needed. Timeline defaults to responsive, or set rule to a policy ID. Distinguish currently down, first outage (first recovery if initially down) and time lost. Use states with a zero-based step to see likely conditions at inspection. Use rows only to export the whole policy.
5. At a review supply show choice, expected set to the policy digest, step and counts of failed parts in group order. Require a complete observation. Report choice, immediate crew allocation, alternatives and close ties. The ranking stays in force until the next review and crews follow it after every event. Check the result with the operator. This procedure cannot dispatch or approve repairs.

6. For repeated local lookups with the kit, load the exported policy with repairPolicy(file, trustedDigest) from repairs.mjs. Supply a separately verified digest. Use choice(step, counts) after checking the installed group order. This reads the table without network access. It cannot re-evaluate the model or establish the source of observations.

## Done when

Report source and digest, units, evidence for rates, review interval, staffing, remaining risk, expected minutes, queue and sensitivity to changes. Flag model mismatch, close comparisons and uncertain inputs.
