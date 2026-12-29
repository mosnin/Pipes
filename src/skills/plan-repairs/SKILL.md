---
name: plan-repairs
version: 1.3.0
description: Compare repair priorities over time on a nested system. Share crews across failure causes and look up the next inspection decision.
triggers:
  - how many repair crews do we need
  - which fault should we fix first
  - probability of any outage during a shift
  - probability of exceeding an outage budget
  - calibrate hourly rates from operating and active repair time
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

7. To check severe outages, keep the policy digest in expected. Set show to exposure-cost and include risk with budget (total minutes down), allowed (maximum breach probability, 0 to 1), level (quantile as a fraction) and optional degree (6, 8, 10 or 12). An optional rule selects a fixed priority instead of responsive. On the sample use `"risk":{"budget":35,"allowed":0.2,"level":0.95}`. Check within, bytes and work before proceeding. Vary only risk thresholds offline after computing one curve.
8. Select show exposure for a compact decision. The chance is for strictly more than budget. Check low, high, status, mean, above (expected minutes beyond the threshold), conditional (mean down time given a breach), minutes (quantile) and worst (mean in the upper tail). Keep unresolved results visible. Responsive minimizes expected time among supplied rules. It may lose on tail risk. Requote after changing crews or review cadence.
9. For a portable final curve use show exposure-file once. Pass the reviewed record and a separately trusted foc_ reference to await outageReport(record, reference) from outages.mjs in the matching agent kit. Invoke risk(minutes, allowed) or tail(level) locally. Keep grants and model approval separate. Use show exposure-history only for the per-review series.

10. For measured rates keep the quote ref in expected. Use rate-layout to check group order, sizes and cause indexes. Match the installation and a preselected time split. Reduce the private fabric1.clock-log.v1 locally with tallyClocks from clocks.mjs. Keep request, fit and test together. Use ? for gaps. Queue time is excluded from active work. Never substitute error spans, status probes or agent holds for component transitions.
11. Pass only the reviewed totals as clocks to rate-review. Choose coverage 0.9, 0.95 (default) or 0.99 before inspecting results. Review flagged rates, gaps, retained assumptions and validation on the later window. Read rate-estimates by page and rate-draft for replacements by group. Copy the listed rates into the original groups and re-quote using the candidate ref. A baseline win, missing exposure, ties or contradictory observations need review. Never promote a draft automatically.

12. For MLflow comparisons, first check the requested destination and data handling. From repair-metrics.mjs call outageMetrics(curves, trustedCurveReferences, {budget, allowed, level}) with the reference case first. Only compare the same installation, rates, faults and inspection schedule. To compare a fit use rateMetrics(totals, trustedRequest, originalGroups, coverage). Neither function contacts the tracker.
13. Verify the numeric file locally with python import_repairs.py FILE --check. Read the compact report. Only with authorization, log to an approved tracker. Use --audit to recheck a finished tree. Protect the numeric file and mapping separately. A tracker record does not authorize action.

## Done when

Report source and digest, units, evidence for rates, review interval, staffing, remaining risk, expected minutes, queue and sensitivity to changes. Flag model mismatch, close comparisons and uncertain inputs.
