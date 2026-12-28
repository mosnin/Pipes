---
name: record-policy-turn
version: 1.0.1
description: Run one tested schedule as a team. Claim an intake or dispatcher turn, return one evidence reference and check the reviewed order.
triggers:
  - run a dispatch policy
  - record a policy turn
  - check dispatch decisions
tools:
  - inspect_experiment
  - draft_system
  - evaluate_system
  - launch_project
  - project_queue
  - work_project
  - get_project
capabilities:
  - systems:read
  - systems:design
  - runs:read
  - runs:write
---

# Record a policy turn

## When to use

Use for one schedule family in a workspace. Follow only your role. In Admetos, discover tools with `admetos_search` and invoke the advertised `pipes_` names through `admetos_call`. Never put credentials in task data.

## Steps

### Designer

1. In the studio profile, inspect a recorded schedule study with `inspect_experiment`. Use `view:"dispatch"`, a numeric candidate and `dispatch:{show:"project",control:[2,3]}`. Replace the control set with the one you reviewed. Check state coverage, overlap, resolution and retained orders first. Stop on an unexpected result.
2. In the designer profile pass the returned `project` object unchanged as the arguments to `draft_system`. The server replays the study. Evaluate the returned version with `evaluate_system`. This measures completion risk under the task estimates. A person decides publication. Launch the published version with `launch_project` in the full profile only when authorized.
3. Assign separate identities for intake and dispatch. A human reviewer must be independent of all turn claimants, including expired attempts. The project records evidence only.

### Worker

Use the worker profile and runs access. No systems grant is required for a claim.

1. For both `project_queue` and the `work_project` claim set `turn:true,readOnly:true,role:"Intake"` or use role `"Dispatcher"`. Supply the project ID and a fresh key per command. Reuse keys only for identical retries. Never repeat an observation on a replayed claim.
2. Read `work.turn`. Turn numbers and stream batches start at one. Lanes start at zero. Times refer to the model. Renew the lease before expiry. For fixed or outside turns verify one current request independently. Match its source to a permitted lane. Never substitute another stream. A dispatcher uses only the observed prefix and available choices. To maximize flexibility select the greatest kept count and break ties by lower lane.
3. Send `op:"report"` with project, taskId, attempt, success, actual costMicros, key and result. For success encode only ticket, numeric lane and a distinct evidence ID in the result string. No route or predicted next action. On missing evidence report failure with a safe reason. Use one ID per turn, at most 96 letters, digits, dots, dashes or underscores, beginning with a letter or digit.

## Example

For a fresh second turn choosing B, set `result` to the JSON encoding of `{"ticket":"<work.turn.ticket>","lane":1,"evidence":"decision_2"}` using the exact ticket. Keep original evidence within its authorized store.

## Done when

Check the receipt for this task and attempt. Stop at review. With systems and runs read access, `get_project` with `turns:"turn_1"` returns a page of the sequence. Use the mounted ID for a nested instance. Follow next as offset. Only use the output task result when released is true. A matching decision reference verifies the choice calculation. Check the original requests and actor identities separately. No order authorizes equipment or other external action.
