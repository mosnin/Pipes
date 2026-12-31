# Agent assignments

[Try the planner](https://docs.admetos.si/pipes/lab#/settings?view=assignment) · [Operator guide](https://docs.admetos.si/pipes/assignments) · [Skill](../../src/skills/check-an-assignment/SKILL.md) · [Client](../../integrations/fabric1/README.md)

A model reviewer needs to check stability during a shift and across handoffs. The procedures share a read step. Compiling the two procedures together yields a one-tool assignment for inspection. Retaining a revised model adds one tool. Adding responsibility for running a signal round would bring in six more tools, including project launch. Give that role to a different identity if the reviewer must remain independent.

## Compare three kinds of evidence

| Observation | What it establishes | What remains open |
| --- | --- | --- |
| Public manifest | Published tool names and declared effects match the kit | Arguments, installed grant, organization, membership and business behavior |
| Full authenticated discovery | Which definitions the account sees with a matching input schema and annotations | Dispatch authorization, resource and time limits, unlisted actions |
| Assignment check | Every requested definition matches. Direct discovery lists no extra tools. | Whether the token is MCP-only, underlying Admetos authority, policy decisions and successful work |

An assignment describes a **list of tools**. A person separately approves the actor, workspace, duration, exact versions, budgets, inputs and expected effects. Some capabilities are conditioned on a role or input. The plan cannot express per-record boundaries or allow one operation of a multi-operation tool. For example, `work_project` can act on a lease as well as claim it. Use a separately scoped service and mandate when the work needs a narrower boundary. Keep reviewer and performer grants separate.

## Work from a reviewed file

1. Open **Settings → Agent access → Build from skills** in the lab. A signed-in administrator can use **API tokens → New token** and compare an existing grant in **Review token**. Choose up to eight procedures, with up to 24 distinct tools. Use **Read only** for inspection or **All steps** for every declared tool, including optional writes. A skill without any read tool blocks read mode.
2. Inspect the individual effects, required capabilities and differences. **Use exact tools** replaces the current form selection. It does not issue a credential. The broader `systems:write` grant is included only when a requested operation already requires it. An MCP-only restriction is especially important there. No sample workspace can issue a token.
3. **Export assignment** freezes the procedure fingerprints, ordered tool list, required capabilities, change count, exclusions and input contracts. **Export access plan** captures the form instead. Review the files together. A profile filters discovery. A direct tool restriction is enforced separately on the server.
4. Use the reviewed assignment file and a matching local kit. Keep the token, organization address, runner configuration and approved file outside task input. For a local direct grant, issue only the reviewed capabilities and tools. Configure gateway membership, installed scopes, role and mandate in Admetos separately.
5. Run the check. Stop on a nonzero exit. A positive result means the visible definitions matched at the time of the check. A negative result can reflect a missing service, a filtered tool, an updated contract or extra authority. Recheck the right organization and installation before asking for access. Never widen the grant as an automatic retry.
6. Use the stdio client or kit CLI with the trusted assignment. A fresh process checks before listing or calling. A programmatic `verify()` always requests a fresh comparison. Reads can share that successful check for up to a minute in one client. A returned report is a copy. Each tool call checks the actor’s current server access. Each change checks again. On direct Fabric1 the check reads unfiltered discovery and refuses extra tools. On Admetos it asks for only the requested names using `admetos_describe` with up to three requests in flight. Actual operations use `admetos_call`. Gateway discovery has its own cache and does not reserve an operation.
7. Keep the reviewed file, report, kit revision and decision in an access-controlled change record. Revoke the credential at the end. Never put credentials, task inputs or account secrets in an assignment or report.

### Inspect the same case from the terminal

In a trusted copy of the downloaded kit, with Node 22 or later, run the following. Use the approved secret store for the environment. Only `check`, `list` and `call` below need the endpoint and credential.

```sh
umask 077
unset FABRIC_PROFILE FABRIC_ASSIGNMENT
printf '%s\n' '{"mode":"read","skills":["verify-handoffs","check-stability"]}' | node client.mjs assign > assignment.json
node client.mjs check < assignment.json > check.json
```

After reviewing the file and confirming a match, keep the assignment under operator control.

```sh
export FABRIC_ASSIGNMENT="$PWD/assignment.json"
node client.mjs list
printf '%s\n' '{"source":"handoff","switching":{}}' | node client.mjs call simulate_assembly
```

For an embedded Node runner, pass the operator-owned plan as the fourth argument to `client(catalog, env, fetch, plan)`. The CLI can load the file from `FABRIC_ASSIGNMENT`. The module requires the parsed plan explicitly. Do not set a discovery profile at the same time. The default remote plugin connection bypasses local assignment filtering. Protect the underlying grant regardless of local policy.

### Check the whole installation

Use a separate environment with `FABRIC_ASSIGNMENT` unset. The first command reads the official manifest saved from `https://fabric1.si/.well-known/admetos-app.json`. The second uses authenticated discovery, including the gateway catalog for a managed organization. Both produce reports when differences exist. They never return foreign tool names or descriptions. Never overwrite the bundled `catalog.json`.

```sh
node client.mjs manifest < admetos-app.json > installation.json
FABRIC_PROFILE=full node client.mjs coverage > coverage.json
```

In **Compare an installation**, load one report at a time. Check the report date. **Only matching skills** filters suggestions without discarding your selection. The summary names required tools missing or changed in that report. A direct grant and the public deployment can differ. **Check a connection** accepts only the individual `check.json` for the selected plan. Imports are local, unsigned and informational. Counts are recomputed, foreign names are refused, and the plan or kit must match. A user who controls the file can fabricate a consistent observation. Recheck with the actual identity before any action.

## Low-context discovery

If the identity can call `list_skills`, try `{"query":"handoff","mode":"read","limit":3}`. The result contains procedures whose read tools are visible and counts of omitted tools. Mode `task` requires every declared tool. Continue using `next` as `offset`. Pass a tool name with or without the gateway prefix to filter by tool. Keep the original no-argument request for clients that need every trigger. For a restricted grant load the procedure locally.

| Selection | Listed | Can change data | UTF-8 bytes |
| --- | ---: | ---: | ---: |
| Check stability and verify handoffs, read | 1 | 0 | 3,411 |
| Both procedures, all steps | 2 | 1 | 4,282 |
| Both plus confirm signal round, all steps | 8 | 5 | 11,558 |
| Dispatch a signal pass, all steps | 1 | 1 | 2,497 |
| Full discovery with every permission | 73 | See manifest | 66,905 |

The first listing is 825 o200k_base tokens. Full discovery is 16,042. These are serialized descriptor arrays from this release, excluding headers, protocol envelopes, instructions, results and model calls. A grant can reduce context while adding network checks. Use the whole-catalog report for occasional operator review, and the assignment check for a narrow job.

### From a local plan to a gateway call

The repository includes [the public catalog](../../integrations/fabric1/catalog.json) so a checked-out agent can run `node client.mjs assign` from the kit directory offline. The file contains descriptions, fingerprints of the procedure contents, schema references and the family of each handler. It carries no credential or workspace state.

For a managed profile the bridge sends a [single-product discovery request](https://github.com/mosnin/Admetos/blob/f4561ba8f2bbb82994aca630989cfe66118e8899/platform/docs/specs/mcp-gateway.md#request-one-products-definitions) on the gateway's expanded address. Keep a local allowlist even if the gateway acknowledges the selection. A gateway that ignores the hint may transfer definitions from other products. The bridge still filters them. For a deployment that requires one-product transfer, confirm support before rollout. Use full discovery or individual assignment checks for evidence of coverage.

An isolated exchange with Accounts, the Admetos gateway and this server returned 69,681 bytes for the unfiltered gateway result and 1,464 for the guide. The three selected definitions matched. Those sizes include the JSON result and exclude HTTP and JSON-RPC envelopes. They are distinct from the descriptor totals above. A gateway can still load the selected product's complete list internally.

### Verify a server change

The MCP endpoint filters public descriptors against a fresh caller on every listing. It loads a handler family only for a known tool inside the exact grant, then rechecks the handler's capabilities, quota and policy. The workflow, model, cloud and studio families resolve by name. A missing or moved entry cannot dispatch by array position.

1. After an intentional schema, access rule, profile or skill change, regenerate the catalog with `FABRIC_CATALOG_UPDATE=1 npx vitest run tests/unit/agent-catalog.test.ts`. Review the diff and rerun without the flag. Check the independently reviewed MCP surface with `npm run mcp:check`. To accept a reviewed change use `MCP_CHECK_UPDATE=1 npm run mcp:check` in a fresh process after the catalog has finished, then check both files again without update flags. Discovery reads its catalog at module load. The update stops before writing if discovery and the generated kit disagree.
2. Run `npx vitest run tests/unit/mcp-discovery.test.ts tests/unit/mcp-startup.test.ts tests/unit/mcp-bearer-only.test.ts tests/unit/agent-kit.test.ts`. The discovery check compares response bytes with the complete registry. The startup check makes every handler import an error.
3. With a matching Admetos source checkout and its dependencies installed, set `ADMETOS_PLATFORM_DIR` to its `platform` folder. Run `FABRIC_FILTER_CHECK=1 npx vitest run tests/unit/cloud-mcp.test.ts -t 'routes a signed Accounts exchange'`. The test uses an isolated issuer and verifies the acknowledgment. Omit the flag to check compatibility with a gateway that predates this feature.
4. In an isolated build, run `node scripts/benchmark-mcp.mjs 11`. It starts a fresh Node process for each sample, loads the compiled route, and checks the unauthenticated refusal. The byte count covers loaded Next server JavaScript, excluding external packages. Time excludes process launch and network travel. Use the disposable signed browser suite separately to exercise all four families, the denial of an ungranted write, and revocation.

## Assurance

The client independently rebuilds the assignment from the kit. It binds the parsed procedure and the tool's full input schema and annotations. Input object keys and order-independent lists of required names and string choices are normalized. Other array order is preserved. Nested descriptions are retained for open-record inputs. Top-level remote prose is ignored by pinned clients. The service still validates concrete values. A change behind an unchanged open-record schema requires an integration test.

The test protocol follows the [Pro observation challenges](https://github.com/mosnin/pro/tree/main/authority). Separate declarations, visible definitions, issuer decisions and actual calls. Preserve the expected outcome under reordered choices. Reverse it when a required field or definition disappears. Recheck at the owner before acting.

- [Assignment tests](../../tests/unit/assignments.test.ts) compare every single procedure and pair in both modes against actual discovery. Removing any necessary capability shortens the applicable list. Each of the 73 tools is independently removed and altered. A hidden tool, duplicate page, changed input, unrelated identity, extra direct tool or foreign report cannot pass the intended check.
- [Signed exchange](../../tests/unit/cloud-mcp.test.ts) uses a test issuer, a signed audience-bound exchange, Admetos gateway routing, policy and the Fabric1 handler. Only a deliberate tool call runs the handoff model. The scoped client refuses saving.
- [Planner tests](../../tests/e2e/assignments.spec.ts) compare four viewport widths, dark and light palettes, read and change permissions, signed-out behavior, machine exports and mismatched reports. [Grant tests](../../tests/e2e/limited-grant.spec.ts) run at 390 and 1,440 pixels in a disposable, signed Admetos session with local Convex. They issue exactly two evaluation tools, verify the installed kit bytes and live listing, exercise a denied write and REST call, import the report and verify revocation. [Review tests](../../tests/e2e/agent-grants.spec.ts) cover pause, resume, expiry selection, immediate reopen and a competing administrator decision. No capability test certifies a production rollout.

[Return to the platform map](README.md)
