# Agent permissions

[Try the planner](https://docs.admetos.si/pipes/lab#/settings?view=access) · [Set up the client](https://docs.admetos.si/pipes/agent-permissions) · [Evaluation skill](../../src/skills/evaluate-without-launch/SKILL.md)

For a named job, start with [Agent assignments](assignments.md). Compare the desired skill list with this grant before making changes.

## Choose what the agent may do

Give each client a separate identity. In the workspace, an Admin or Owner can use **Settings → API tokens**. Check the workspace first. Confirm the person creating the token can continue to act there. Choose a short expiration. A preview only produces a plan.

| Assignment | Start with | Keep |
| --- | --- | --- |
| Reconcile installed quantities | Limit the grant to systems:read | `simulate_assembly`. Add `inspect_assembly` for discovery |
| Assess a known version | System designer, then Evaluations only | `evaluate_system`, `get_evaluation` |
| Design from a brief and compare evidence | System designer, then Limit to listed tools | `design_system`, `evaluate_system`, `get_evaluation`, `refine_system`, `get_system` |
| Run a parameter study on a known assembly | System designer, then Limit to listed tools | `run_experiment`, `inspect_experiment` |
| Claim work on a known project | Project operator, then Limit to listed tools | `work_project`. Add `project_queue` if discovery is necessary |
| Start an approved version | Project operator, then Limit to listed tools | `launch_project` |

To select a few tools, use **Clear tools**, find each by name and check it. Inspect **Allowed** and **Changes**, including names a profile hides. **Remove restriction** restores capability-based access. Changing presets keeps only compatible selections. An empty restriction cannot be issued. A human must decide publication and approvals.

`systems:design` needs workspace `systems:read`. It allows immutable drafts, evaluations, derived assemblies and experiments. It does not include project operations, editing workflow graphs, registering private answers, editing older models or accessing private memory. `systems:write` remains a broad capability. It implies execution and every capability except `memory:private` and `connections:secrets`. Do not use it to grant design alone.

## What the plan means

The download has format `fabric1.access-plan.v1`. It contains no token, account or workspace ID. Compare `allowed` with `listed` and `changes`. Only `capabilities` and optional `mcpTools` describe the requested permissions. A profile limits discovery, so choosing Guide alone leaves allowed tools callable by name. For a named grant, the signed server checks membership, eligibility and exact bare tool names. Bare names are case sensitive. Every unselected name stays blocked, even if the tool is added later.

A named grant is for direct MCP only. REST requests with it fail with 403. Load the skill from the kit before connecting. To use the bridge, set `FABRIC_PROFILE=full` with the two-tool token on the direct endpoint. Its default Guide profile and the server both filter discovery. An evaluation-only grant has no skill lookup. Confirm the two names with unfiltered `tools/list`. A grant does not limit calls to a single system version, task or project. Either tool can act on eligible data in the same workspace. Tool arguments and side effects still matter. Use separate workspaces when a different data boundary is required.

This signed token request is for a person authorized to manage grants. Use `POST /api/settings/tokens` on the same origin with the active workspace and the existing session defenses. Keep the once-shown secret in the client's secret store. The sample and the access plan cannot issue it.

```json
{"name":"Simulation reviewer","capabilities":["systems:read","systems:design"],"expiresInDays":7,"mcpTools":["evaluate_system","get_evaluation"]}
```

Admetos Accounts and the organization gateway have their own issuer, membership and mandate policy. Direct Fabric1 grants do not alter them. Never send a Fabric1 token to another host. Confirm an organization's advertised tools before using `admetos_call`. A person with an editor role is still distinct from an agent issued by that person.

## Check before and during work

1. Give the agent an exact version and seed. Run a paired simulation. Send the reviewer the version, report ID, sample size, estimated cost per success, p95 latency, lower bound and regressions. Use the same inputs on retry. Load details by report ID. A simulation supplies no observed performance evidence.
2. Review the token. The latest 500 MCP and protocol audit entries in this workspace form the activity window. This is a recent count, not a lifetime total. An empty count is inconclusive. A review does not renew an expired token.
3. Pause or revoke a grant when the assignment ends. At a draft, assembly, experiment, evaluation, benchmark, project launch or project transition write, storage checks again that the issuer, membership, workspace, expiration, tool and capability permit the action. A paused worker cannot submit its result. Pausing does not undo earlier commits or recall data already returned. Expired leases may require a new attempt.

## Cost and evidence

Measured on the release branch from the UTF-8 JSON array returned by `tools/list`. Excludes messages, tool inputs, results and model use. A smaller discovery response saves context at discovery. Execution cost depends on the work.

| Grant and profile | Allowed | Listed | Bytes | o200k_base | cl100k_base |
| --- | ---: | ---: | ---: | ---: | ---: |
| System designer, all | 37 | 37 | 37,091 | 8,985 | 8,783 |
| System designer, Guide | 37 | 3 | 1,384 | 315 | 307 |
| System reader, plan_repairs | 1 | 1 | 771 | 189 | 182 |
| System reader, check_transition | 1 | 1 | 800 | 197 | 189 |
| System reader, explain_change | 1 | 1 | 784 | 189 | 181 |
| System reader, simulate_assembly | 1 | 1 | 3,353 | 809 | 782 |
| System reader, inspect_assembly and simulate_assembly | 2 | 2 | 4,742 | 1,138 | 1,101 |
| Stress test reader, all | 1 | 1 | 709 | 178 | 174 |
| Stress test designer, all | 3 | 3 | 2,099 | 523 | 513 |
| Evaluations only, all | 2 | 2 | 1,309 | 322 | 316 |

A [stress test](operating-range.md) reader uses only `get_evaluation` on an existing report. An evaluator adds `evaluate_system`. A designer may also use `refine_system` to submit a checked proposal. The two added methods require design access.

Product Pro's synthetic selection exercise separated eight decisions, each under nine conditions. We walked through the differences between hidden and denied, human and agent, REST and MCP, lease and active grant, explicit and implied rights, listed and allowed counts, empty and removed restrictions, and workflow and workspace scope. The independent checks are in `tests/unit/access-plan.test.ts`, `cloud-convex.test.ts`, `cloud-mcp.test.ts` and the two Playwright specifications `access-plan` and `limited-grant`. Only the disposable signed-in tests issue a token. They verify the exported byte count against the actual response, close the secret before capture, and revoke the token.
