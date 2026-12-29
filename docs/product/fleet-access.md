# Fleet access planning

[Try the eight jobs](https://docs.admetos.si/pipes/lab#/settings?view=fleet) · [Example request](fleet-plan.json) · [Skill](../../src/skills/plan-fleet-access/SKILL.md) · [Review a single assignment](assignments.md)

A system can reference the same component many times. That does not mean every agent working on it should receive the same tools. Start with the actual jobs, each job's data boundary and the approved procedures. Separate operators who control different systems or must check each other. Inspect the cost of sharing a role before provisioning any of them.

## Work through the plant

Open **Settings → Fleet roles** in the sample workspace. In a connected workspace use **Settings → API tokens → Fleet roles**. The sample and the kit solve the request on your device. The workspace form can copy the selected capability set and exact tool list into a draft. The owner still reviews expiry and submits the grant separately. Use Admetos Govern to manage organization principals and approvals.

The plant has eight jobs. Two are authorized to request a saved design. Keep plant design and handoff review apart even though the procedures use identical tools. The other six jobs examine timing, sensors, safety, dispatch, calibration and capacity. Each may receive at most one extra read tool. No role may serve more than three jobs or require more than 12,000 bytes of definitions.

| Role count | Additional job and tool pairs | Definition bytes | Largest role in bytes |
| ---: | ---: | ---: | ---: |
| 5 | 4 | 27,444 | 9,189 |
| 6 | 2 | 27,445 | 9,189 |
| 7 | 1 | 33,215 | 9,189 |
| 8 | 0 | 40,070 | 9,189 |

At a cap of six roles, minimizing additional access saves two exposures for one byte. Select **Role 3** to inspect them. Dispatch gains `simulate_assembly` and timing gains `check_states`. The proposed role has no tool for saving a change. Switching the priority to **Total bytes** selects five roles. If a read exposes private work or cannot be justified, set the additional read limit to zero.

1. Open **Compare** for all feasible counts, including options above the current cap. Each row minimizes the active priorities at that exact count. **Set cap** changes the maximum. The selected plan may still use fewer roles.
2. Return to **Roles**. Filter for **Extra reads** or **Changes** and inspect one job. The complete assignment on the right, or below the grid on a phone, includes even the tools hidden by a filter.
3. Set **Extra reads per job** to zero. The planner now needs eight roles. With the cap at six, seven jobs already conflict. The reported set has the smallest possible size among violating sets. It need not be unique. Review the constraints before increasing the cap.
4. In **Separation** choose two jobs to inspect whether they could share a role. Use **Keep apart** for independent responsibilities. Editing a job ID also changes the rules that reference it. Removing a job removes those rules.
5. Export the request and the ready plan. In **Source**, a different operator may load their own approved copy of the request. **Check saved plan** compares the entire plan with the result derived locally. This includes hidden grants, procedure digests, role members, all rows and costs. The check establishes consistency with this kit. Obtain independent approval and check live authority before acting.

In **Jobs**, select **Load 96-job example** to replace the open request with a service team. Switch to **Compare**. All 96 desks use the same procedure. The first two must be separate. The search checks 379 nonempty combinations and returns twelve roles without additional read access. Export the plan to verify its membership.

## Plan without a model call

Use Node 22 or later inside an unpacked [agent kit](https://docs.admetos.si/pipes/agent-kit). All three fleet commands run without network access or credentials. Save the example as `request.json`. A request may contain up to 96 jobs. Each job has a distinct lowercase ID and an explicit `read` or `task` mode. The optional zone defaults to `default`. IDs and zones begin with a letter and accept lowercase ASCII letters, digits, underscores and hyphens up to 48 characters. Keep people, secrets and real work content out of requests.

```sh
umask 077
node client.mjs fleet-plan --brief < request.json
node client.mjs fleet-plan < request.json > plan.json
```

Inspect the proposed changes. Retain the full plan locally. Give an independent reviewer a trusted copy of the original request. Recompute before extracting the assignment. Run the following in a shell with `jq`.

```sh
set -eu
jq -n --slurpfile q request.json --slurpfile p plan.json '{request:$q[0],plan:$p[0]}' | node client.mjs fleet-check
node client.mjs fleet-role dispatch < plan.json > dispatch.json
```

The brief has no contracts or procedure contents and cannot be used to issue a role. `fleet-role` rechecks the full plan against its embedded source and the installed catalog. Only `fleet-check` compares against an independently supplied request. A mismatch exits 2. Errors that prevent extraction exit 1. Check return codes before sending anything onward.

Provision an exact, time-limited MCP grant for a distinct principal per role. Use `node client.mjs check < dispatch.json` with the intended endpoint and grant. For the bridge, unset `FABRIC_PROFILE` and supply an absolute path to the assignment through `FABRIC_ASSIGNMENT`. See [the connection guide](../../integrations/fabric1/README.md). A filtered catalog alone does not enforce tool restrictions. Ensure REST and other paths cannot bypass separation. A zone describes a planned boundary. Live identities, membership, independent approvals and revocation come from the authorized services.

## How the grouping works

- A job has one to eight different installed skills. The deterministic assignment compiler takes their union. Read mode omits all effects other than reads and rejects a procedure with no read step. The role can include up to eight distinct skills and 24 tools.
- Two jobs may share only with the same trust zone, mode, effective required capabilities and exact set of tools with side effects. Explicitly separated jobs cannot share. Check all members together even when every pair fits. Three distinct one-tool jobs can pass all pair checks with an allowance of one extra read and fail as a group.
- Inputs default to one role per job as the maximum, four jobs per role, zero extra reads and 500,000 bytes per role. The bounds are 1–96 roles, 1–8 jobs per role, 0–24 additional reads per job and 1–500,000 bytes per role. The byte figure counts the serialized UTF-8 array of MCP tool definitions once per role. Actual requests, calls per session, tokens, provider fees and execution costs are separate measurements.
- First minimize total additional reads, then total bytes, then peak bytes, then role count. Selecting `bytes` exchanges the first two criteria. Ties are deterministic under reordered jobs and separation rules. An additional read is counted once for each job gaining the tool.
- If a singleton exceeds its limit, the result identifies it and the required bytes. Otherwise split the graph of compatible pairs into independent components. Each feasible role belongs to one component. Group only jobs with identical procedures, mode, zone and forbidden neighbors. A set of 96 interchangeable jobs has 97 count combinations including the empty selection. Adding one separation pair gives two distinct jobs and 94 interchangeable ones, for 2 × 2 × 95 = 380 combinations. A connected component that needs more than 4,096 combinations returns `bounded`. There is no optimality or infeasibility claim in that case.
- Encode each vector of remaining counts using a radix of one plus the size of each class. For each vector and exact number of roles, try every eligible group containing a member of the first remaining class. Subtract only when every digit fits. Restore each distinct job ID exactly once before producing the role assignments. This avoids counting permutations of the same partition. Keep the best additive costs and the smallest maximum. Combine independent components by total role count.
- Record the fewest jobs that force each minimum role count. Once every singleton fits, adding one job raises the minimum by at most one. A smallest subset that exceeds the cap therefore requires exactly one more role than the cap. Emit that witness when no count fits.

## Reproduce the checks

From the repository root, run `node scripts/sample-fleet.mjs | python3 -B scripts/challenge-fleet.py`. A separate enumerator checks 2,914 requests against 1,617,362 partitions, including 1,280 role-cap obstructions. The independent enumeration covers small cases. Unit tests separately exercise 96 jobs, malformed data, tampering, catalog changes and isolated kit execution.

Run `lean -DwarningAsError=true kernels/fleet/Partition.lean` with Lean 4.37.1 to check component separation, preservation of non-read authority, restriction of extra reads, the one-role bound and dominance under combination. These are mathematical properties under stated hypotheses. The TypeScript implementation, the signed-in workspace and actual identity enforcement require their own tests.
