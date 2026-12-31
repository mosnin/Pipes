# Installation coverage

[Open the comparison](https://docs.admetos.si/pipes/lab#/map?view=product&panel=installation) · [Product map](https://docs.admetos.si/pipes/product-map) · [Grant checks](assignments.md) · [Fleet roles](fleet-access.md)

Use this before planning an upgrade, assigning a fleet or explaining why an agent cannot finish a job. There are three separate questions.

| Question | Evidence | What remains unknown |
|---|---|---|
| Does the installation declare the dependencies? | A public registration compared with the build manifest | The grant, descriptor signatures, working storage and runtime |
| Can a given principal discover the same tools? | A separate catalog check from the matching agent kit | Authorization for a particular call and the quality of the result |
| Does the job actually work? | An approved, scoped call in the correct workspace with audit evidence | Behavior on other workloads and under other identities |

The page runs in the current tab. A file is limited to 256 KiB. No credential belongs in this view. Start with the saved reference at `e194e7b4c697a6b0e830a4d9a3a296fdbbfd19b5` from the Pipes repository on 22 December 2026. **Compare this build** is a self-check. The two views are examples. Use a fresh report to evaluate a real deployment.

## Collect separate observations

Run this in a trusted checkout of the intended release.

```sh
umask 077
npm run -s check:deployment -- --public --json > public-check.json
```

A difference or unavailable endpoint gives a nonzero status. Preserve it as a failed gate. If a registration was readable, the JSON can still include a comparison useful for investigation. The public probe sends no credentials. Check issuer discovery and the Fabric1 health declaration independently from the registration. A matched endpoint declaration alone says nothing about whether sign-in actually works.

1. Choose **Import manifest**. Supply the public check, a previously exported comparison for the same candidate or a raw Fabric1 registration with identity, auth, events, objects and MCP records. The compact `client.mjs manifest` output is a separate tool-only report and cannot stand in for this input.
2. In a trusted process using the matching agent kit, connect the intended account and organization through Admetos. Keep authorization and the selected mandate narrow. With `FABRIC_ASSIGNMENT` unset, run `FABRIC_PROFILE=full node client.mjs coverage > coverage.json`. The profile selects a comparison target. It does not expand a grant. Protect the file like a private access review.
3. Choose **Add agent listing**. A tool counts only if both its declaration and its observed descriptor match. Unknown tool names in the source are never included in the exported comparison. Selecting a new declaration clears the previous listing. This page exports only the declaration comparison.
4. Review **Contracts** and each affected area. Check the product, endpoints, scopes, event direction, object types, duplicate records and MCP effects. An endpoint or product mismatch stops the planner. A changed event contract or sign-in mismatch must be resolved separately, even if all tool sets are complete.
5. Before enabling an agent, [check the exact assignment](assignments.md), sign in, make a read with the restricted identity, verify the workspace in the audit trail, then test the relevant operation and event delivery in a safe environment. A limited listing may be deliberate. Never expand authority just to increase a count.

A comparison reference (`fci_`) identifies a canonical report and includes its time. Its `fcd_` field binds the candidate declaration. These references detect accidental changes. They do not authenticate an exporter. Verify the source, time, principal, endpoint and workspace independently. Local files may be old. The importer rejects a report dated more than 60 seconds in the future.

## Update an installed organization

[Rehearse the change](workspace-connections.md#rehearse-an-upgrade) before treating a registration as an installation. The operator can update the client while existing grants remain unchanged. An organization owner or administrator can accept a reviewed set of pending tools. A new machine scope requires a review of the complete installation. Installing again also accepts its current tools. Keep the gateway listing, the workspace connection grants and the result of a scoped call as separate checks.

## Decide which definitions to review

**Skills** lists dependencies for each procedure. A full skill needs its complete tool set. **Reading only** omits writes, destructive actions and external operations. Three procedures in the reference study have no read tools and remain unverified. **Areas** uses the product map's direct tool list. An area with no direct tools is unverified, even when its screen works locally.

In **Review plan**, select a budget of zero to twelve missing or changed definitions. Require up to eight specific skills. A pinned skill with no eligible tools, a union that exceeds the limit or an excluded side effect gives an explicit conflict. The default excludes new definitions with side effects. Existing granted tools can still have side effects in full-skill mode.

For the reference study with 73 candidate tools and 106 skills, 41 tools match. The baseline covers 15 full skills. Four extra read definitions could complete 24 more, including [checking ports](port-context.md) and [planning protection](protection.md). The selected set includes `measure_loop`, `check_transition`, `inspect_assembly` and `simulate_assembly`. Requiring `plan-repairs` exchanges `check_transition` for `plan_repairs`. The resulting gain is 23 skills. Including side effects can cover more procedures and requires separate review. The numbers describe tool availability only. Four definitions need not have equal engineering cost.

The search maximizes additional complete sets after covering every pin. It then minimizes operations with side effects, number of definitions, descriptor bytes and finally the sorted tool names. Descriptor size is the sum for each entry with list punctuation. Each skill earns credit once even when tools overlap. Each column is optimized independently, so a larger budget can replace part of the previous set.

For a fixed tool order, the search state is the next tool and the set of unfinished skills still possible. Skipping a tool rules out its dependants. Taking it completes the viable skills for which this is the last gap. A table at each state retains the best result at each exact budget. Identical states share the same result. After 18,000 distinct states, the search returns a feasible set with a conservative upper bound. Each remaining skill gives each of its gaps an equal fraction of one unit of credit, rounded up to a millionth. The largest available credits bound the number of additional complete skills. A partial result leaves optimality open.

## Run the planner offline

Run `node scripts/plan-installation.mjs` from the repository with dependencies installed. The process reads one JSON object from standard input, limited to 512 KiB. It needs no credentials and performs no network operation.

```sh
node -e '
const read = name => JSON.parse(require("node:fs").readFileSync(name))
console.log(JSON.stringify({
  declaration: read("public-check.json"),
  discovery: read("coverage.json"),
  plan: {required:["plan-repairs"], mode:"task", limit:4, includeChanges:false},
  detail: true
}))' | node scripts/plan-installation.mjs
```

Omit `discovery` for declarations alone. Leave out `detail` to minimize agent context. The output identifies the comparison, evidence type and time, manifest agreement, current coverage, required definitions, proposed set, incremental gain, exactness and upper bound. Detail adds per-tool evidence, the newly covered skill IDs, contract gaps and each budget result. The command exits 0 for a feasible plan, 1 for a conflict and 2 for invalid input. An exit of 0 can include deployment drift or a bounded partial search. The result never grants permission to act.

For an independent check, run `python3 scripts/verify-installation.py` with NumPy, SciPy and Node available. It models skill credit and tool selection as mixed-integer constraints. It verifies the attainable coverage, effect count, definition count and byte objective independently of the application's search.
