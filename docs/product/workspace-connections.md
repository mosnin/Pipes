# Workspace connections

A toolkit requirement follows a task through assembly, versioning, import and dispatch. The product checks the workspace before handing work to an authorized performer. The performer still needs its own provider permission, a matching target and a safe execution policy. No provider credential belongs in a Fabric1 plan.

[Try Release desk](https://docs.admetos.si/pipes/lab#/systems?network=delivery&view=connections) · [Read the agent procedure](../../src/skills/check-workspace-connections/SKILL.md) · [Follow the dispatcher](../../src/skills/work-a-project/SKILL.md)

## Reproduce the service decision

The sample registers a root, a nested delivery system, three route choices, two uses of one receipt review and a parallel archive. It has 15 tasks. Each complete path activates nine. Selecting a route rules out the other choices. Shared failures remain shared at every nesting level.

| Route | Read through | Separate approval | Submit through |
| --- | --- | --- | --- |
| Direct | Google Drive | Direct delivery | Gmail |
| Support | Gmail | Support delivery | Slack |
| Internal | Google Drive | Internal delivery | Slack |

All routes need two out of three distinct connections. For exactly one lost connection, all three combinations leave one route. For exactly two, all three combinations leave none. The smallest set that blocks delivery contains two tools. None of this grants permission to change the requested destination.

1. Under Connections, open Outages. Select a loss size to see the distribution of surviving routes. Test the minimum outage. Test a repair of Gmail.
2. Inspect Direct. With only Drive missing, one task has a direct hold and six wait downstream. The original request and archive are independent of the hold. Expand Close the register to find a shortest dependency chain.
3. Reset, test a loss of Gmail and apply it to the sample. Start with input `direct`. Simulate the team and approve direct delivery. Reserve the send step. A denial leaves its attempt and charge unchanged.
4. Restore Gmail in the project and reserve again. Remove it before Check and begin. Verify that the action stays held. Restore it and begin before expiry, record a simulated receipt and simulate the remaining tasks. The sample sends nothing.
5. In a live installation, make changes in the authorized connection service. Check again in Fabric1. No live reconfiguration is available through the scenario controls.

## Separate an installation from a grant

In a fresh Release desk sample, remove Slack and apply the change. One of three paths stays open. Open Access. The installation and catalog pass while Slack needs attention. Pause installation. Zero of three paths now pass. The individual tool grants remain unchanged and unverified. Restore installation. Only the first path reopens. Start a project with input `direct`, simulate and approve, then reserve the Gmail step. Pause installation in the project's Connections tab. Check and begin must hold. Restore access and check again before the lease expires.

The drill changes the sample only. In a connected workspace Access reports the results of a server check. Export check saves a point-in-time report with the required slugs and version, plus the project and revision when applicable. Keep these internal. The report never authorizes provider actions.

| Result | Who can act | Resolution |
| --- | --- | --- |
| Workspace link or change | Workspace owner | Verify membership and organization, reopen the workspace and check again. |
| Installation access | Organization administrator and service owner | Check the product client, active installation and approved `connections:read` scope. Registering a new manifest leaves new scopes and tools pending for existing installations. |
| Accounts or catalog unavailable | Service operator | Verify the trusted origin, issuer, audience, schema or service status. Retry once healthy. Back off on service limits. |
| Catalog access | Service operator | Confirm the Connections audience and the organization's product access. |
| Required toolkit absent or instant | Designer | Verify the slug and deployed adapter. Choose a connected provider, then save and evaluate a new version. |
| Required toolkit unavailable | Authorized connection manager | Check the organization's connection and grant to Fabric1. Personal access does not carry over. |
| Expired, unknown or service limit | Caller | Recheck after the service recovers. Treat unverified tools as held. |

If no tool is required, Fabric1 skips the check. On a service failure, paths that require no tools can still be open. Fabric1 withholds suggested repairs for unverified grants. A simulated restoration cannot establish access.

## Make requirements explicit

Choose an agent task in Systems and set Workspace toolkit, or assign `"toolkit":"github"` in the system definition. Use a valid catalog slug of 1 to 64 characters starting with a lowercase ASCII letter and continuing with lowercase letters, digits, underscores or hyphens. One step uses at most one toolkit. Use multiple tasks for separate permissions. Keep an immediate human review on external actions. A read label needs enforcement by the performer.

The requirement is for an ordinary agent task. Approval, automatic rule, merge, child workflow, measurement, vote and scheduled turn tasks have their own contracts. Describing a grant in free text has no effect. A worker role is a routing hint. Check a saved version in Connections. Review changes to tool names where a nested component is replaced. Exporting the portable plan transfers the slug. Importing it never copies the source installation or its grants. A format without the check, such as an Operate checklist, cannot receive that plan.

## Interpret the study

The version view enumerates up to 32 reachable complete paths under the plan rules. The project view first removes incompatible paths and completed obligations. A direct hold means the required tool did not pass. A downstream hold follows an active dependency, including a wait-only edge. Skipped alternatives do not transmit a hold through a merge. A displayed chain explains one shortest route to a cause. Another unavailable tool might still block the same task.

Each row has a set of missing slugs. A repair is an inclusion-minimal set that reopens at least one closed path. Different repairs can reopen different paths. Check all required repairs when every path must be supported. An open path passes the connection test at that instant. Lease eligibility, outcomes, status, budgets, timing and approvals remain separate. A paused or terminal project cannot resume by changing a connection.

The outage table uses only tools on open paths. For each subset of those tools count the paths with no dependency in the subset. The generating polynomial has a term `x^k y^s` for every subset of size k with s survivors. Repeated uses of one slug share a variable. Distinct branches count separately even when they use identical tools. These are counts without probability weights. Model a provider incident, region failure or shared credential affecting several slugs as one explicit scenario. The table cannot infer correlations outside this declaration.

The implementation splits disconnected groups and multiplies their polynomials. Within one group, condition on a shared toolkit and reuse repeated subproblems. If losing it removes the final use of other variables, restore their multiplicity with the binomial coefficients of `(1+x)^n`. Counts and the domain travel as decimal strings. The minimum cut is one witness with a deterministic tie break. A route with no remaining tools survives every such outage. No initial open path gives blocked. Exceeding 8,192 states, 600,000 work units or 100,000 stored terms gives limited without a partial count or speculative minimum. Explicit scenarios still work. The underlying plan permits 128 tasks.

## Ask for a compact answer

Use the product tool names below. Through the Admetos gateway pass `pipes_` plus the name to `admetos_call`. Ask for only the required tools. Inspection requires an Editor and systems:read. A project also needs runs:read. The full workspace catalog is never a response field.

| Request | Use |
| --- | --- |
| `get_system` with version and `connections: {}` | Read the timestamp, coverage, first repair and cut |
| `get_project` with project and `connections: {}` | Restrict to compatible remaining work at a revision |
| `{"show":"access"}` | Return unused, checked, missing or unverified and the first recommended action. Omit scenarios and offset. |
| `{"show":"tools"}` | Inspect required slugs, their status and affected paths |
| `{"show":"routes"}` | Get path IDs, held counts, choices and missing tools |
| `{"show":"steps","path":1}` | Follow from to a direct cause using the returned path ID |
| `{"show":"repairs","lose":["gmail"]}` | Hypothesize a shared loss |
| `{"show":"losses","restore":["gmail"]}` | Price survival in number of lost tools after a proposed repair |
| `{"show":"counts","lost":1}` | Get the distribution for a computed loss size |
| `{"show":"pro","path":1}` | Export a synthetic Systems Pro case for one path with work remaining |

Use the objects in the last eight rows as the value of connections. Keep other inspection views separate. Use top-level offset and limit. Each request checks access again. Compare timestamps and ensure the version, project revision and observed states are consistent before combining pages. The inspection limit is 30 checks per caller and 180 per workspace per minute for systems needing tools. If the summary has a block, read unverified and check access before investigating tool repairs. Unknown and stale outcomes have no positive authority.

## Act on one task

List supported slugs in `toolkits` on both project_queue and work_project claim. Keep role, readOnly and other filters consistent on later pages. Omitting toolkits while polling excludes connected work. An explicit taskId can request the task directly. An explicit incompatible list still excludes it. A claim is authoritative. Queue information is a hint and can change.

| Response | Next action |
| --- | --- |
| No task, idle or busy | Back off. Handle a due sync before polling again. |
| connection_hold at claim | Fix access. Polling suppresses this task for 30 seconds. An explicit claim can recheck sooner. Other eligible work can proceed. |
| reservation | Persist project, taskId, attempt and expiry. Call work_project with op begin and a new key. |
| connection_hold at begin or renew | Stop. The lease retains its previous expiry. Obtain a new check before acting. |
| Fresh work | Check its allowed effect, provider authorization, accepted target, time, evidence and cost ceiling. Use provider-side idempotency. |
| Replay or lost acknowledgement | Inspect the original receipt and the receiving service. Never repeat an effect from a replay. |

A guarded external task yields its packet at most once per attempt. A connected read can receive its packet in a fresh claim. A reservation that never began cannot be billed, reported as successful or confirmed by an operator. Reconcile an expired, never-started reservation only as never performed. Work already underway can submit evidence after loss of access. A check cannot revoke an action already sent. An uncertain effect requires human reconciliation. Fabric1 does not guarantee exactly-once delivery at another service.

## Deployment and evidence

Register the product manifest with `connections:read`. Configure Accounts and the server-only HTTPS origin `ADMETOS_CONNECTIONS_URL`. The application derives the organization from the workspace. It requests client credentials for that organization and `urn:admetos:connections`. Every decision requests a fresh machine token and reads `GET /v1/toolkits` once for all required slugs. A catalog 401 permits one retry with a fresh token. Accounts rechecks installation at issuance. An uninstall blocks the next check even if a prior token has not expired. A change during a check can still race it. The actual performer must enforce authorization at use. Fabric1 accepts only a matching usable entry of kind connect. Instant services, personal credentials and provider execution are outside this check.

The server first asks the database whether a check is necessary. Network requests happen outside the transaction. The final mutation checks the current role, grant, workspace organization, stop controls, version and observation freshness again. A positive observation older than five seconds is invalid. A workspace connection status receipt stores stage, timestamp, toolkit and outcome. Provider response bodies and tokens stay out of the project. Normal project transitions still feed the existing event path. No organization-wide monitoring or access grant follows from the local settings check.

Run `npm run -s check:deployment -- --public --json` to compare public declarations. Inspect installation settings separately. On isolated workspaces verify login through Accounts, a denied read across tenants, connection removal after reservation, one accepted begin under concurrent requests, audit delivery, expiry and repair. Keep the bundled Cloudflare worker restricted to unconnected read work. A real performer needs independent authorization. Do not migrate live traffic until the Admetos installation, monitoring and revocation tests pass.

Run the independent checks from the Pipes checkout with a trusted Systems Pro directory.

```sh
SYSTEMS_PRO=/path/to/systems-pro npx vitest run tests/unit/cloud-impact.test.ts tests/unit/cloud-loss.test.ts tests/unit/cloud-providers.test.ts
python3 -B scripts/verify-connections.py --systems-pro /path/to/systems-pro --summary case.json
```

## Rehearse an upgrade

Admetos keeps the tool declarations and machine scopes approved by each organization. Updating a product registration does not expand an existing installation.

1. **Operator registration.** Review the manifest, client identity, redirect and logout addresses, machine and agent scopes, events and object types. Preserve the existing client unless a separate rotation is planned. Confirm that the running service exposes the reviewed release.
2. **Tool review.** In Accounts, open the organization and inspect the exact pending names and effects. An owner or administrator can approve the displayed tool declarations. An ordinary member cannot. If the digest is stale, reload the review. This approval leaves machine scopes unchanged.
3. **Scope change.** When a new machine scope is needed, review the complete installation again. Installing again updates the installation in place, including the current tool declarations and subscription filters. Review them all before accepting. An installation with `connections:read` can check the workspace catalog. That scope does not grant `connections:use`.
4. **Product grants.** Ask the connection manager to grant the required organization connection to `app:pipes`. A personal grant is insufficient. Check each organization independently. Repeat the catalog check after withdrawal and confirm the task stops at the missing grant.
5. **Agent call.** Verify the scoped gateway listing and use a read assignment for the target workspace. Recheck the actor, product entitlement, tool descriptor, version and result. Stop if the observed contract or scope differs.

The [connected rehearsal](../../tests/unit/connected-providers.test.ts) uses the 41-tool [reference registration](../../src/domain/product/contracts/pipes-2026-12-22.json) and this release. It sends the update through the local operator review, checks the exact pending set, refuses stale and member approvals, checks the audit event and verifies that accepting tools alone cannot obtain a Connections token. A second organization, a personal grant, withdrawal, removal and reinstallation exercise the remaining boundaries. The test uses disposable stores and provider fixtures.

Use a trusted Admetos checkout with the Accounts and Connections test dependencies installed and their workspace packages built.

```sh
ADMETOS_ACCOUNTS_DIR=/path/to/Admetos/platform/apps/accounts npx vitest run --testTimeout=90000 tests/unit/connected-providers.test.ts tests/unit/connection-access.test.ts
```

Use Export for Systems Pro under Impact to get the case. It replaces toolkit and task identifiers, preserves the remaining dependency relation and counts each task once. It contains no instructions, work inputs or live credentials. The graph shape can still be sensitive. Export study includes internal identifiers. Keep it in the workspace. The local checker verifies dependency holds and task counts. It cannot certify runtime access. The tests compare all eight availability sets for each of three routes, challenge 2,048 deterministic families against exhaustive counts and check refusal on a changed expected result. The optional local Convex test uses a loopback connection service and two isolated organizations.

Implementation references include [Systems Pro composition](https://github.com/mosnin/systems-pro), [Admetos Connections](https://github.com/mosnin/Admetos) and [the outage counter](../../src/domain/cloud/providers/loss.ts). The public preview is an isolated synthetic exercise.
