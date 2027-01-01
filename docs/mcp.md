# Connecting agents over MCP

## Fabric1 systems cloud

Use [joint design](product/joint-design.md) to evaluate replacements and numeric settings under one set of requirements. With `inspect_experiment`, request `plan` for the saved release and spec, then `effects` on the recorded study. Use `cases` with the returned index for one failure. The `crane` preset requires the unmodified example. The compare-joint-designs skill covers the full sequence.

Use `simulate_assembly` and `balance.origin` for [material origin bounds](product/material-origins.md). For discovery set the inner view to `inputs` or `outputs`. Select `from` and `to` groups, each with `keys` and optional `first` and `last` step indices. Keep the outer balance interval wide enough for both. Use the returned `fo_` ID in `balance.origin.expected` for history, distribution or either cut. The [bound-material-origin](../src/skills/bound-material-origin/SKILL.md) skill has a compact example.

For [shared inventories](product/shared-stocks.md), use `inspect_assembly` with `view` set to `sharing` and `simulate_assembly` with `sharing.stock` set to a physical owner. To save a trial, pin both models with `patch.separate`. Read access is sufficient until the save.

The [client kit](../integrations/fabric1/README.md) supports direct MCP and the Admetos gateway. Confirm the deployment advertises the tools you need. A client can request `?profile=guide`, `?profile=designer` or `?profile=worker` for smaller discovery. The profile filters the list. Identity, installation, capabilities and workspace membership govern every operation.

| Job | Tools to request |
| --- | --- |
| Discover | `get_product_map`, `get_skill`, `list_skills` |
| [Reconcile a nested model](product/material-balance.md) | `simulate_assembly` with `balance`. Add `inspect_assembly` for installed paths. Use `systems:read`. |
| Inspect and build | `list_systems`, `get_system`, `design_system`, `draft_system` |
| [Run a study batch](product/studies/batches.md) | Use `get_evaluation` with `stress.show=batch` to prepare read-only assignments from pinned reports. The kit checks up to 32 studies with fixed comparison counts and an operator-supplied budget. |
| [Run an agent study](product/studies/README.md) | Start with `design_system`, `draft_system` plus `evaluate_system`, a version or a saved report. Check with `get_evaluation`. An authorized retest adds `refine_system` and one new read. |
| [Stress test a schedule](product/operating-range.md) | `get_evaluation` with `stress` for a path, range or single failure. Send its proposal unchanged to `refine_system` only with permission to draft. |
| Compare policies | `evaluate_system`, `get_evaluation`, `refine_system` |
| Dispatch | `list_projects`, `launch_project`, `project_queue`, `get_project`, `work_project` |
| Test answers | `register_benchmark`, `launch_trials`, `get_benchmark` |
| Learn and inspect | `measure_system`, `get_work_graph`, `refine_system` |

For [schedule replay](product/schedule-replay.md), pass `version` and `replay: true` to `measure_system`. Use the returned `origin.snapshot` with `version` in `refine_system` for a fresh draft and simulation. For a policy comparison continue to send only the original `report`. Both procedures leave publication to a person.

For [route voting](product/voting.md), run a repeated route benchmark. Read `voting.origin` in `get_benchmark` and pass only `benchmark` to `refine_system` to create a draft and scheduling report. After a person authorizes tests or publishes it, compare that version with its published parent on fresh inputs. Use the same decision as both outputs and the route grader. Read `review.signal`, `review.extraCostMicros`, votes and splits alongside the paired evidence.

## Verify scheduling counts

Request `get_evaluation` with `stress.counts` set to true in a summary. Preserve the original `mix`, `shift` and `comparisons`. Counts are opt-in. Do not combine the flag with a batch assignment, named path or detailed incident. The [tracking skill](../src/skills/track-study-evidence/SKILL.md) uses a read-only report. The client checks support before any writing study, strips identifiers offline and never contacts MLflow. See [study evidence](product/studies/tracking.md).

## Workflow connection

Pipes runs a Model Context Protocol server at:

```
https://<your-pipes-host>/api/mcp
```

Transport: Streamable HTTP (JSON responses). Protocol versions `2025-06-18`,
`2025-03-26` and `2024-11-05`.

## Authentication

**OAuth (recommended).** Clients that support MCP authorization (Claude,
ChatGPT, Cursor and others) only need the URL. Pipes publishes
`/.well-known/oauth-protected-resource` and
`/.well-known/oauth-authorization-server`, supports dynamic client
registration and PKCE (S256), and shows a consent page in the workspace. The
access token it issues is a normal Pipes API token named after the client, so
it appears under **API tokens** and can be revoked there.

Claude Code:

```bash
claude mcp add --transport http pipes https://<your-pipes-host>/api/mcp
```

**API token.** Create a token under **API tokens** and send it as
`Authorization: Bearer <token>`. Capabilities decide which tools work:

| Capability | Tools |
| --- | --- |
| `systems:read` | `list_workflows`, `get_workflow`, `list_skills`, `get_skill`, `list_loops`, `get_loop`, `get_observed_map`, `get_replay`, the system model reads (below) (and MCP prompts) |
| `systems:design` with workspace `systems:read` | `draft_system`, `design_system`, `evaluate_system`, `refine_system`, `save_assembly`, `derive_assembly`, `run_experiment` |
| `systems:write` | `create_loop`, `propose_loop_version` (drafts only; a person activates a loop), `replay_workflow_version`, `create_model`, `update_model`, `delete_model` |
| `runs:read` | `get_current_step`, `get_run`, `list_runs` |
| `runs:write` | `start_run`, `complete_step`, `cancel_run`, `start_loop_run` |
| `connections:secrets` | step payloads include connection headers (never implied by `systems:write`) |
| `templates:read`, `templates:instantiate` | `list_templates`, `create_workflow_from_template` |
| `schema:read` | `export_workflow` |
| `import:write` | `import_workflow` |
| `versions:write` | `create_workflow_version` |
| `graph:write` | `edit_workflow_graph` (add, rename or delete a step or a connection) |
| `validation:read` | `validate_workflow` |
| `comments:write` | `add_comment` |
| `memory:read` | `search_memory` |
| `memory:write` | `remember`, `forget_memory`, and `remember` on `complete_step` |
| `memory:private` | the token's creator's own private memories, in every memory tool (never implied by another capability) |

A token scoped to one workflow only sees that workflow. [Named tool grants](product/agent-permissions.md) restrict the exact direct MCP methods allowed across profiles and disable REST. A profile alone affects discovery. A limited grant must include `list_skills` for prompt discovery and `get_skill` for prompt retrieval.

## The run loop

A run is an agent walking a workflow one step at a time. Pipes holds the
procedure and the state; the agent does the work.

1. `start_run { systemId, input? }` returns the first step.
2. Do the step. The payload includes `instructions`, `doneWhen`, `skills`,
   `connections`, earlier steps' outputs, and the `options` (routes) out of it.
3. `complete_step { runId, nodeId, outcome?, output?, notes?, next? }`.
   `outcome` is `success` (default), `failure`, `retry`, or a route label.
   When a step has several routes, pass the label as `outcome` or a pipe id as
   `next`. Loops stop at their iteration limit and take the exit route.
4. Repeat with the step it returns until `status` is `completed` or `failed`.

When the run reaches a human approval step its status is `waiting_approval`.
A person decides it in Pipes (Approvals); poll `get_current_step` meanwhile.

## Rails, retries and the journal

- Send `idempotencyKey` with `start_run` and `complete_step`. A retry with the
  same key returns the same run, or recognises the completion, instead of
  acting twice.
- `complete_step` takes `costMicros` (integer micro-dollars) for steps that
  spend money.
- `get_current_step` lists the limits that apply under `rails`: deadline, step
  timeout, allowed outcomes, output schema, steps and cost remaining. Pipes
  refuses a completion that breaks them, with the reason.
- `get_run_events { runId, afterSeq? }` returns the run's journal, for an agent
  resuming after a disconnect.
- Each token has per-minute call and write limits and an hourly start limit,
  set by the workspace (`RATE_LIMITED` when exceeded).

See [rails.md](rails.md) and [agent_contract.md](agent_contract.md).

## Memory

- `get_current_step` returns `memory`: up to five facts the workflow learned
  on earlier runs that match the step.
- `complete_step` takes `remember`, a list of facts for later runs (strings,
  or `{ text, key?, scope? }`). The result lists each one under `remembered`;
  a fact that is refused never undoes the completion.
- `search_memory`, `remember` and `forget_memory` work outside a step.

See [memory.md](memory.md).

## Loops

`create_loop` and `propose_loop_version` store a loop version as a draft;
`start_loop_run` runs an active loop's pinned workflow version. Nothing over
MCP activates a loop. See [loops.md](loops.md).

`get_observed_map` compares a workflow's design with what its runs did;
`replay_workflow_version` replays recorded runs through a loop version, a
workflow version or the design now and stores the comparison, which
`get_replay` reads. See [observed.md](observed.md).

## System models

Use [case families](product/review-agreement.md) to find regressions hidden by repeated inputs. Register two versions with agreement and a private family on every row. Use `get_benchmark` with benchmark for progress. On completion send only benchmark and `split: "summary"` for the holdout decision, or request all, development or holdout. Review evidence separately from deployment.

To [trace shared conditions](product/shared-conditions.md) across installed plans, use `inspect_assembly` with `view: "structure"` and `structure.scale.show: "installations"`. Supply `structure.scale.request.selectors` with exact definition IDs, counts, load labels and optional containing paths. Keep the summary’s `expected` for `show: "drivers"`, `"replay"` and `"proof"`. Only read access is required. Recheck all loads separately before a capacity edit.

For joint capacity, pass `show: "proof"` in `structure.scale` with the same study request and `expected` for a compact manifest. Pass `show: "ledger"` only when a machine needs all numeric evidence. The ledger includes no executable source. Save the structured response to a file, check both IDs and run `node scripts/check-joint.mjs response.json <source_sha256>` in a trusted checkout with Lean 4. The checker regenerates the program locally. A manifest alone establishes no verification result.

Use [joint capacity](product/joint-capacity.md) to count cases across independent copies and compare integer pool budgets. Use `view: "structure"` and `structure.scale` alone on `inspect_assembly`. Keep the new `expected` for each request. Replay an exact combination ID as a decimal string. Only an unfiltered report with proposed limit changes can produce a reviewed `patch.scale` in `save_assembly`.

Use [installed modes](product/installed-modes.md) to test every copy with the enclosing system. Pass `structure.modes` alone to `inspect_assembly` with `view: "structure"`. Get a quote, then a summary. Keep its `expected` value and request when asking for one combination or testing observations. Save only an explicitly reviewed declaration in `save_assembly` with `patch.modes` and the previewed `checked` revision. It has no runtime effects.

Use [startup plans](product/startup.md) for a conditional choice among tested layouts. In `inspect_assembly` keep the same source, `view: "structure"` and `structure.wiring.request`. Use `show: "fallback"` with `expected` and the available readings in `settings`. Then pass `show: "route"`, the same study and settings, the exact `policy` and `observed`. A match is read-only and applies to the declared cases. Stop on an unknown reading or load.

Use [wiring](product/wiring.md) to search connections among sibling systems. Call `inspect_assembly` with a source, `view: "structure"` and `structure: {"wiring":{}}`. Repeat the exact request with expected for evidence. Choose a passing rank for preview and bind checked, rank, request and expected in `save_assembly` under patch.wiring. The result is a draft.

Use [load histories](product/load-history.md) to compare changing and constant inputs. Start with `inspect_assembly` on the source, `view: "structure"` and `structure: {"histories":{}}`. For a result page, repeat the grid and optional search with expected and show. Preview the returned selection alone. A requested draft needs `save_assembly` with the original source and `patch.loadHistory` containing selection and checked from that preview.

Use [feedback propagation](product/propagation.md) for independent rate disturbances in a fixed affine system. With `inspect_assembly`, pass `view: "structure"` and `structure: {"propagation":{}}`. Fetch `show: "states"` with the summary’s `expected`. Set `choice` to its suggestion for a new preview. To create a draft use `save_assembly` with the same source and `patch.propagation` containing the original `base`, the same choice and `checked` from the preview’s `expected`. Include the same custom `plan` on every call when testing new rates. A limit concerns deviations from the matching nominal system.

Use [port contracts](product/port-contracts.md) to compare public bounds with local equations and the installed model. In `inspect_assembly`, pass `view: "structure"` and `structure: {"portContracts":{}}`. For automated refinement send `edit: {"expected":"<original result>","refine":8}` inside `portContracts`. Reuse that edit with the candidate stamp for detail pages. Only a designer can save a new draft. The `check-port-contracts` skill gives the complete sequence.

Use [compatible changes](product/alternatives.md) to compare withdrawal costs. In `structure.merge`, pin `expected` and ask for `show: "menu"`, then `show: "alternatives"`. Pass the returned `reference` and the same menu on detail pages. The `resolve-interactions` skill uses read access only.

For [version review](product/version-review.md), call `inspect_assembly` with a base as `source`, `view` set to `structure` and `structure.merge` containing `left` and `right`. Pass the returned `stamp` with field choices. Bind evidence pages to `expected`. Read-only access covers inspection. Authorized designers can use `save_assembly` with `patch.merge` to store a reviewed draft with the original parents. A sample cannot write to the workspace.

A system model is a stock and flow model with its feedback loops
([ADR 0004](adr/0004-system-dynamics-graphs.md), terms in
[systems_glossary.md](systems_glossary.md)). Reads: `get_glossary`,
`list_model_templates`, `list_models`, `get_model`, `check_model` (problems
and loops labelled R or B), `simulate_model` (series, behaviour modes and the
dominant loop over time), `explain_model` and `get_agent_observation` (what an
agent node sees). The analysis tools take a stored `modelId` or an inline
`graph`, and store nothing. Writes: `create_model` (from a template, a graph or
blank) and `update_model` (compare and set on `rev`); `delete_model` is
destructive. A token scoped to one workflow sees only the models that name it.

## Skills

`list_skills` and `get_skill` return procedures for agents working in Pipes,
also offered as MCP prompts. A step that names one returns it under `guides`.
See [skills.md](skills.md).

## Raw JSON-RPC

```bash
curl -s https://<host>/api/mcp \
  -H "Authorization: Bearer $PIPES_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_workflows","arguments":{}}}'
```

Every tool call is audited (`mcp.<tool>`) and metered as usage. Rate limit:
240 requests a minute per token. Over it, the answer is HTTP 429 with
`Retry-After` (seconds) and a JSON-RPC error, code `-32029`, whose `data` is
`{"error": "rate_limited", "retryAfter": <seconds>}` (Admetos ADR 0062). An
address that sends 60 failing tokens in a minute gets the same refusal in
place of a 401 for its next failing token; a valid token is always served.

## The retired design endpoint

`POST /api/protocol/mcp` (`{ "tool": "...", "input": {} }`) was removed. It was
not an MCP server, and nothing in Pipes called it. Its tools live here now:
`list_systems` is `list_workflows`, `get_system` is `get_workflow`,
`export_system_schema` is `export_workflow`, `instantiate_template` is
`create_workflow_from_template`, `create_system_from_schema` is
`import_workflow`, `create_version` is `create_workflow_version`,
`apply_graph_actions` is `edit_workflow_graph`, and `get_validation_report` is
`validate_workflow`. `/api/mcp` is the one MCP endpoint.
