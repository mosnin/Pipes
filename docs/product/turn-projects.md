# Record one schedule as a team

[Two plants](https://docs.admetos.si/pipes/lab#/systems?network=plants) · [Press model](https://docs.admetos.si/pipes/lab#/studio?example=shifts&view=schedules) · [Agent procedure](../../src/skills/record-policy-turn/SKILL.md) · [Checks](review/turn-projects.json)

A dispatch policy states which responses remain viable after each outside request. A project records one order under those rules. A cell publishes its result to the parent system only after independent review.

## Follow a shift

1. Open **Two plants** and inspect Structure. North and South share one plant definition. Each plant mounts the same Press cell twice. The shift review is a separate system.
2. Start a project with empty input. Open **Turns** and select South plant / Press 2. Choose **Simulate this turn** to record its first request. Only that press shows B. Select North plant / Press 1 to see a different history.
3. Use **Simulate team**. All 16 turn jobs can finish without authority to release a record. The four cell reviews are still open. Select a press to inspect the evidence, enter a decision note and approve or reject.
4. Once all four approvals pass, the shift lead receives these four records. Expand the evidence references or return to a cell before deciding. The fifth review records the shift decision. A rejection stops the project. It cannot undo already completed actions.

| Plant | Press | Outside turns 1 and 4 | Recorded choices | Order index |
| --- | --- | --- | --- | --- |
| North | 1 | AA | ABBA | 6 |
| North | 2 | AB | ABBB | 14 |
| South | 1 | BA | BABA | 5 |
| South | 2 | BB | BABB | 13 |

The sample constructs and evaluates the releases in this tab. Simulated workers use fictional references. A guest who records a turn can explicitly role-play the sample reviewer. No sign-in, R2 records, equipment or model calls are involved. Reloading discards the sample.

## Create a reusable release

In the press model run 16 schedules and open **Dispatch policy**. Choose one design and confirm that its state checks, resolution and exposure support the intended use. In **Run with a team**, save the source, record the experiment and choose **Draft turn system**. Review estimated times, costs, worker grants and evidence requirements. Evaluate that exact draft. A person decides publication. Start one project or select **Use as component**.

The designer can first call `inspect_experiment` with a saved press study ID.

```json
{"view":"dispatch","study":"sx_00000000000000000000000000000000","candidate":1,"dispatch":{"show":"project","control":[2,3]}}
```

Pass the returned `project` object unchanged as the arguments to `draft_system`. Omit control on inspection to find a minimum assignment. Choose a single tested design. A draft pins the study, source, design, control set and a digest over the simulation clock, lanes, fixed choices and outcomes. The server reads the workspace record, checks the source ID, replays the experiment and derives the entire decision table itself. A caller cannot supply outcomes on this path. Changing the task procedure loses the experiment link. A manually authored or imported task table does not acquire verified origin by having the same task titles.

## Interpret an order

The cell uses one typed task per slot, one human decision and one automatic transcript. Only the first task holds the table. All later steps address the previous receipt by its local dependency. Mounting a copy rewrites the dependencies and duty group anchors. Each copy has independent workers, attempts, evidence and approvals.

- A fixed turn checks the named stream. An outside turn must support every possible request. A dispatcher may choose any permitted response using only the past prefix. The dispatcher packet omits project input and upstream results. A person with wider read access can still inspect the workspace. Keep future requests in a separate source.
- A cell value is the number of passing orders still available after that choice under the assignment. A cross means the choice would lose the guarantee. A dot means the preceding turns have not arrived. Unknown outcomes are never accepted.
- A turn starts at the model start plus its zero-based position times the cadence. A batch can have a lead time and multiple timed commands. This is a model slot. A lease and the project deadline use wall time.
- Turns and batches start at one. Stream lanes and order indices start at zero. Remove any fixed prefix and read the remaining lane numbers as digits, earliest choice least significant, in base equal to the number of lanes. For ABBB, 0 + 2 + 4 + 8 gives 14.

For a shared resource, [compare calendars](shared-pools.md) before publication. Start from a parent with all intended copies mounted. Each copy can have its own demand, start window and minimum flexibility. Workers receive only the choices for their current occurrence and prefix.

Use two to four streams, up to twelve slots and at most 64 suffix orders per cell. There are at most six free binary turns. The compiler stores a bounded table once without creating a DAG path per order. The existing limit of 128 tasks per system still applies. A dispatch table can pass even when the full system has an unrelated state failure. Check the [nested service review](turn-policies.md) and the original physical requirements separately.

## Collect evidence

Use separate grants for Intake and Dispatcher. Workers need runs read and write access. Set `turn:true` on both queue discovery and claim. Match the exact role and readOnly flag. A new receipt carries only the lease ticket, zero-based lane and a new evidence reference in its JSON result. Do not send a route. On failure provide a safe reason. Never repeat work on a replayed claim. The server checks the active lease, recomputes viable choices, requires one distinct reference per turn within this occurrence and charges an accepted result once. References identify evidence. They cannot establish its truth.

The [private Worker pair](../../workers/fleet/turns.md) can read one existing R2 request and make a deterministic decision with no model fallback. Missing evidence does not select a default. Intake and dispatch cannot share a principal within a transcript, even after a lost lease. An authenticated person who claimed any of those turns cannot review it.

For one record use `get_project` with `turns` set to a mounted task ID and follow next as offset. Ledger access needs systems and runs read. The panel and exported JSON reconstruct the available options at each turn. Exported references may be sensitive. Keep the file private. Use **Recheck decisions** on records with retain references. It repeats the worker calculation and checks the binding to the exact ticket. It does not authenticate an actor or inspect R2. Verify the original requests, identities and approval history separately.

The result of the approved transcript is the integration boundary. Read it by output task ID after release. Earlier turn evidence is available to authorized reviewers before release. Only the reviewed exit can feed another component. An order authorizes no physical action, write to another system or release of any other cell.

## Reproduce the checks

Run `node scripts/verify-turn-projects.mjs` and compare with [the stored JSON](review/turn-projects.json). A separate enumeration starts at the outcome rows. The runtime then exercises the actual leases, packets, reports, review and merge.

The test releases all 6 press orders and 64 service orders. It rejects 4 excluded choices on reachable prefixes. Four cells without the final shift gate exercise 1,296 accepted combinations, 256 demand patterns and 16 rejection cases. A larger group repeats 24 runs with 20 cells and 120 tasks. These results concern synthetic examples in memory. Performance and failure rates at a deployed site require measurement.
