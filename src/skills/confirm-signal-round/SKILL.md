---
name: confirm-signal-round
version: 1.0.0
description: Collect a shared observation once, confirm a local model decision and check the independent review before the readings expire.
triggers:
  - run a priced signal policy
  - collect a shared reading
  - confirm a local command
  - inspect a signal round
tools:
  - simulate_assembly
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

# Confirm a signal round

## When to use

A saved assembly has an inspected signal policy. This skill records evidence for a single modeled decision. Never control an actuator. Select tools by role. Use admetos_search to discover the available pipes_ names and admetos_call to invoke them when using the gateway.

## Steps

1. Designer only. With systems:read call `simulate_assembly` on the saved source with `recourse:{}`. Choose a feasible nonempty set. With systems:design send `draft_system` only `signals:{source,expected,inspect,hold}` and optional policy. Use the source clock for hold. Run `evaluate_system` on the returned version and request human review. Simulated success measures task assumptions, not the quality of any reading.
2. Coordinator only. Launch a published version with `launch_project`, a unique key and no private readings. Each instance has its own review. Project input is not an observation channel.
3. Workers need runs:read and runs:write. Use separate identities for Collector and Controller. Send `{"readOnly":true,"signal":true,"role":"Collector"}` or the Controller role to `project_queue`. Use the same filters with `work_project`, op claim, project and a new key. Add `signalGuard:{expected,cap}` for a policy pin and per-task ceiling in microdollars. For explicit task IDs use the agent kit’s signalJobs function to manage bounded parallel work without a model. Act only on a current work object. Reuse a key only to retry an identical call.
4. Read only work.signal. Collector returns `{ticket,evidence,unit,value,atMs}` using the assigned unit, an authorized observation taken after issue and Unix milliseconds. Do not reuse or backdate evidence. Controller checks the assigned posts and returns `{ticket,evidence,key,exact}` verbatim except for its own evidence ID. A star means a fixed command. Never infer another sensor. Each evidence ID must be unique, opaque, at most 96 characters, start alphanumeric and use only letters, digits, dot, underscore or hyphen.
5. Send the receipt as a JSON string in result on work_project op report with project, taskId, attempt, success, costMicros and a new outer key. No route. If evidence is unavailable, report success false with a short generic reason. A lease renewal cannot extend the observation lifetime.
6. Auditor only. With runs:read and systems:read call `get_project` with project and signals equal to one task or review ID. Page only if needed with offset=next. Check that reference stays unchanged and records is consistent. A complete round still needs an independent human decision. If stale, start a fresh project after resolving the cause.

## Done when

Return only project, review ID, status and receipt reference for your role. Only a reviewer should inspect the full decision and cost. Approval releases a model summary and never authorizes an external action.
