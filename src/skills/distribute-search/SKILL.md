---
name: distribute-search
version: 1.1.0
description: Quote a grouped design search, coordinate bounded screening workers, freeze the shortlist and verify the result before reuse.
triggers:
  - split a design sweep among agents
  - compare thousands of system configurations
  - resume a paused design search
  - replay a screening rank
tools:
  - save_assembly
  - inspect_sweep
  - screen_sweep
  - run_experiment
  - inspect_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:design
---

# Distribute a design search

## When to use

A system version already contains compatible subsystem alternatives. You need reproducible coverage, several workers, or more than 60 candidates. Use the sweep profile for coordination. Issue a separate workspace grant limited to `screen_sweep` for each worker. The screen profile shortens discovery. Check the actual allowlist.

## Steps

1. Save the reviewed model with `save_assembly`. Call `inspect_sweep` with `view:"quote"`, the returned `release` and `request`. Use a preset only on the matching original. For a custom request set `designs`, `partSize`, `finalists` and `study`. Include synthesis, screening conditions, reserved conditions and optional host axes. Omit synthesis trials and ranks.
2. Check coverage, cost ceiling, time steps, run limit and group count. A partial search can miss a better configuration. To reduce repeated baselines, quote a custom request again with `economy.partSize`. Preserve that request. Verify authorization for the quoted budget.
3. Use `run_experiment` with the release and `spec.sweep` set to `{"op":"start","request":REQUEST,"expected":QUOTE_ID}`. Read `inspect_sweep` with `view:"status",id,limit:8`. Send each ready part once to a worker. The only worker call is `screen_sweep` with `id,part`. Part indices start at zero. Never send model or result data. Accept replay. On busy wait until retryAt. On timeout or conflict have the coordinator recheck status first. Stop on revoked access.
4. To pause or resume, send the current `op,id,rev` inside `spec.sweep`. Investigate repeated expirations before resuming. When done equals parts, send `op:"freeze"` with the current id and revision. Retain the decision ID. Read a few `frontier` or `shortlist` rows. To check a failure, request `view:"rank",id,rank,condition:0,limit:3`. Pass rank as decimal text.
5. With approval to use reserved cases, send `op:"confirm",id,rev,decision` inside `spec.sweep`. Inspect the final study with `inspect_experiment`, view replay. Check `final.confirmed` before `derive_assembly`. A failed confirmation stays failed. Keep the old result and obtain new independent conditions before testing a revision.

## Example

Save source `crane`. Quote the release with `{"preset":"crane"}`. Expect 153 designs, 13 groups and at most 764 runs. For a sampling exercise use source `regions` with `{"preset":"regions"}`. This second study uses up to 17,016 runs and includes a held-out failure.

## Limits

Use 2–4,097 designs including the baseline, 1–48 alternatives per group, 2–60 finalists, at most 192 groups and 32,768 planned runs. Limits for each comparison still apply. Inspection replays and failed attempts use additional computation. A receipt identifies server-calculated evidence. It confers no permission. Never call a live actuator, deploy a result or broaden a grant as part of this skill.

## Done when

Return the release, search, coverage, passing count, frozen decision, winning rank, study ID and confirmation status. When rejected, include the first failing condition and measurement. For worker-only calls return only part, state and receipt or retry time.
