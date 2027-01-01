# Project limits for every route

[Open the example](https://docs.admetos.si/pipes/lab#/systems?network=research&view=limits). In the research council, enter `0.193` in **Budget (USD)**. Every required attempt can run once at its declared ceiling for $0.1135. The full reserve at two read attempts comes to $0.227, a $0.034 shortfall. Setting the review limit to zero exposes the final human approval. Choose a contributing task to inspect it. Reset removes the temporary assumptions.

This check neither reserves money nor changes the active policy. A shortfall means some combination of charges at the specified ceilings would exceed a limit. Workers can report lower actual charges. A positive margin cannot guarantee timing, staffing, route quality or billing outside the project.

## Read the calculation

Every reachable path gets two calculations. A decision chooses a route, unused branches are skipped and each active task is counted once. A diamond shares its common predecessor. Duplicate instances have separate tasks. Every disconnected branch counts toward the same commitment.

| Resource | First pass | Full reserve |
| --- | --- | --- |
| Budget | Charge limit times the minimum attempts needed for success | Charge limit times all permitted attempts |
| Leases | One per agent or workflow plus the required majority for votes | All votes plus the retry allowance for failed reads |
| Reviews | Active human approval tasks | Same |
| External | Active tasks marked as external actions | Same |

A field rule runs locally and uses no lease. A human decision consumes a review without a project charge. A five-vote decision with two permitted attempts per read needs three aligned votes for the earliest success and allows up to six calls in the reserve. These figures describe the ordinary claim and receipt path. They exclude manual reconciliation, renewals, underlying provider work inside a workflow and extra charges outside Fabric1. A route can fail before spending the full reserve.

For every overrun the check sorts active tasks by their contribution. It stops at the first prefix that exceeds the limit. A smaller subset could not reach that threshold because the highest contributions maximize the sum for their count. Ties can produce other witnesses. The displayed deficit uses the **whole route**. When every exit and its prerequisites fit alone, a flag identifies the joint shortfall.

## Ask an agent

Use the [skill](../../src/skills/check-project-limits/SKILL.md) or call `get_system` with a workspace version and `envelope: {}`. Only the systems read grant is needed. In Admetos use the installed `pipes_get_system` tool through `admetos_call`. To test tighter limits use the following arguments with an actual version ID.

```json
{
  "version": "bp_0123456789abcdef0123456789abcdef",
  "envelope": { "budgetMicros": 193000, "reviews": 1, "leases": 54, "actions": 0, "path": 1 }
}
```

Budget uses integer millionths of USD, bounded by the project ceiling. The other optional limits are integer counts, with up to 1,024 leases, 128 reviews or 128 actions. Zero tests whether a resource can be absent. A blank count leaves that resource unconstrained.

The response gives the number of paths, first-pass coverage, full coverage and the maximum of each resource. Peaks for different resources can come from different paths. It includes one path in detail. Omit path to see the first initial shortfall, then a reserve shortfall, then the first route. Use one-based path numbers for further reads. Compact evidence returns up to four contributing tasks per constraint and five failing exits.

## Independent check

Select a saved version and choose **Export for Systems Pro**. Through MCP include path and set pro to `initial` or `reserve` inside envelope. The export contains a single Systems Pro case. Keep it private. It exposes topology, version, chosen path and numeric limits. It has no names, task text or results. A node such as `t5_a2` represents the second attempt at the fifth compiled task. It requires the first attempt. A shared task keeps its node ID across all dependents.

Run the [Systems Pro verifier](https://github.com/mosnin/systems-pro/tree/2a43ecd143eb8410d6435496d3a6e59139937e8f) on the file with `python3 scripts/compose.py case.json` from that checkout. A review status means the declared commitments fit. A hold requires investigation. Neither outcome authorizes an external action.

The [recorded comparison](review/obligations.json) covers 512 inputs. Two network layouts use a shared source and five voting decisions. For each layout there are 32 paths, four sets of limits and two cost assumptions. Fabric1 and Systems Pro agreed on totals, status and joint conflicts for every input. To reproduce from Fabric1, set `SYSTEMS_PRO` to the pinned checkout and run `node scripts/verify-obligations.mjs`.

The [Pion and Lean check](../../kernels/resource/README.md) also compares integer sums against the kernel where supported. A positive common scale can reduce large exact values. Only the ceiling is rounded down. The theorem assumes the scaled demand and original total correspond exactly. A TypeScript integer calculation remains available for unrepresentable or unsupported cases. This proves a bounded arithmetic property. Route enumeration, modeling assumptions, staffing and the underlying business process require separate checks.
