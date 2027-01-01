---
name: collect-measurements
version: 1.0.1
description: Turn a measurement policy into a team project. Retrieve independent trial evidence, report once and return the reviewed finding.
triggers:
  - draft a measurement system
  - request trial evidence
  - claim an observation
tools:
  - save_assembly
  - plan_measurements
  - draft_system
  - evaluate_system
  - project_queue
  - work_project
  - get_project
capabilities:
  - systems:read
  - systems:design
  - runs:read
  - runs:write
---

# Collect measurements

## When to use

You have a system model with independent trials. Use only your role's section. Admetos clients discover via `admetos_search` and invoke `pipes_<tool>` through `admetos_call`. Keep project access and trial records in one authorized workspace.

## Designer

1. With systems access, save the exact assembly and call `plan_measurements` per plan-measurements. Keep the saved ID and the returned `plan` digest. Stop for unresolved, outside or unfunded cases.
2. Call `draft_system` with `measurements:{source,expected,spec}`. Use the saved ID for source and the digest for expected. For a replayed calibration include study and omit spec.worlds. For the unchanged built-in cooling example only, omit spec. This recomputes the entire plan. Session readings never transfer.
3. Check the credit ceiling and task cost estimates separately. Run `evaluate_system`. Request publication from an authorized person before starting a project. Simulation measures scheduling risk. Verify measurement quality separately.

## Observer

Use the worker profile with runs access. No systems write grant is needed.

1. For both `project_queue` and the `work_project` claim use `{"role":"Observer","measurement":true,"readOnly":true}`. Include the assigned project, op and unique key on each command. Retry identical requests with their original key. A replayed claim never authorizes another read.
2. Match one existing, independently reset trial to every condition in `work.measurement`. Check path, time, units, settings and tolerance. Never operate equipment, infer a reading or use a model to supply one.
3. Report the assigned taskId, attempt, actual costMicros, success and result before expiry. Omit route. Encode result as a JSON string containing exactly ticket, at, unit and timeUnit copied from the request, numeric value, trial and evidence. Use distinct opaque IDs of at most 96 characters. Start with a letter or digit. Only letters, digits, dots, dashes and underscores are allowed.
4. If the record is unavailable, report failure with a concise reason. An unexplained valid reading stops the project. Preserve it for investigation. Do not retry to obtain a preferred value.

## Done when

The receipt is confirmed once or the discrepancy is escalated. A person checks all original records and decides. In the multi-path system read `get_project` with taskId `finding` for their note and joinedFrom. A result link shares the note. A wait-only link shares no result. Neither authorizes actuation.
