# Test shared causes across nested systems

[Compare the twin drives](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&shape=coverage) · [Try one shared reading](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=structure&from=shaft&to=motor&cause=source) · [Agent procedure](../../src/skills/test-shared-causes/SKILL.md)

A primary winding and a standby winding can inherit the same design defect. A support queue and an escalation team can depend on one directory. Two reviewers can use one unreliable source. Start with the events that could affect several parts of a system at once.

## Compare the assumptions

1. In **System studio → Structure → Trace routes**, choose two disjoint installed parts. Open **Shared causes** and choose **Coverage**. Use **Influence** for the twin drives. It follows the effect of each connection on quantities. **Wiring** follows installed wire direction. Recheck the direction whenever you compare results.
2. Set **From** to Primary drive and **To** to Combined winding loss. The reference assembly has two paths that share no wire. In **Installed quantity**, each address has its own event. At least two such events are needed to disconnect these endpoints.
3. Choose **Shared definition**. The row `armature.loss` shows a hit on each path. Click the row, choose **Rings** and inspect its four outgoing wires. The same definition applies to both drives. Wires 171 and 172 fall on the displayed paths. Wires 90 and 155 disappear as well.
4. **Rehearse cut** removes the assigned wires in this study. Inspect the zero count, change the depth if needed, then use **Undo rehearsal**. **Exclude event** removes this cause from consideration. It leaves wires exposed to other listed events. The surviving direct path in this example uses wire 171.
5. In the drivetrain example, both paths leave the very same installed quantity, `shaft.omega`. The installed quantity model alone finds the shared dependence.

| Failure model | One event covers |
| --- | --- |
| Installed quantity | Outgoing wires of a single resolved address |
| Shared definition | Outgoing wires from all copies of one quantity in its defining system |
| Installed system | Outgoing wires from the quantities owned directly by one installed parent |
| Custom events | Each explicit set of wire ranks. Sets can overlap or cross installation boundaries |

Each row in Coverage shows how many active wires the event touches on each displayed path. **Cut** marks the selected events. This path set can miss alternatives. A candidate must disconnect **all** directed routes in the expanded graph. Select **All events** to inspect causes outside the displayed paths. The [route guide](separation.md) explains how folded diagrams can hide a gap or a detour.

## Build a common loss with two alternatives

On the twin drives, clear omissions, use Influence and choose **Custom events → Add event**. Select each wire using its rank and installed addresses. Apply each event separately. Keep every event eligible at first.

| Cause | Ranks on this revision | Cost |
| --- | --- | ---: |
| Cabinet | 171, 172 | 8 |
| Left | 171 | 5 |
| Right | 172 | 4 |

Cabinet costs 8 once. Losing the sides separately costs 9. The cheapest disconnection therefore costs 8. Exclude Cabinet and check the new minimum of 9. Removing Right as well leaves a surviving path. We have no evidence that this path survives events outside the list.

Restore all three events. Under **Evidence**, set the search limit to 2. The answer becomes **1–17**. The lower bound rules out a cheaper result than 1. The tested cut at 17 is feasible and includes redundant events. Increase the limit to finish. This example charges the direct path 5 and the other path 3. Cabinet touches both paths and receives a total load of 8. Left receives 5 and Right receives 3. Every load fits its price, proving that 8 is a lower bound. The 8-unit cut attains it.

Treat costs as positive integer weights in one comparable unit. Use domain evidence before assigning them. A loss price is different from a repair price, occurrence probability, downtime or financial exposure. Use [reliability](reliability.md) or [outage risk](outage-risk.md) for those questions when applicable.

## Ask an agent for a small, reproducible answer

Give the agent **systems:read** and the single tool `inspect_assembly`. Begin with the following arguments on an approved sample or use an authorized revision.

```json
{"source":"transfers","view":"structure","limit":4,"structure":{"focus":"primary","to":"loss","causes":{"mode":"definition"}}}
```

- Copy the returned source into `structure.expected`. Copy the study identifier into `structure.expectedStudy` before reading evidence. Keep endpoints, boundary, direction, omissions, costs and search limit unchanged across pages.
- Set `structure.section` to `selection`. For one selected ID request `membership` with `structure.event`. Use `impact` for the union of removed ranks and `uncovered` for active wires outside every eligible event. For the complete list, use `events`. Pass the returned next offset at the top level.
- For load evidence, request `loads`, then `trace` with `structure.charge` set to a returned ID. For a path that remains after all eligible events, use `survivor`.
- To try a different scenario, request a new summary. Retain the source pin and drop the study pin. List excluded IDs in `structure.causes.excluded`. For custom events, use `mode` equal to `custom` and `events` entries such as `{"name":"Cabinet","cost":8,"wires":[171,172]}`. Check ranks on the actual source first.
- An `optimal` result has a proved minimum. With `bounded`, give both endpoints and the tested cut. With `immune`, report the path that survives the listed events. With `already`, recheck prior omissions. Every result is advisory.

**Save study** exports the applied assumptions, source digest and evidence as `fabric1.causes.v1`. Unapplied edits stay out. Store the original system separately. **Load study** recomputes the record on the matching revision and boundary. A mismatch stops the import. The file can disclose names and system relationships. A matching calculation establishes consistency. Verify authorship separately.

## Method and limits

For each eligible event, assign a cost and the set of wires it removes. An omitted wire is already absent. A wire can belong to many events or none. Removing a set costs the sum of its distinct event prices. Any event that can destroy a path is charged once for that path. Every disconnecting set must touch each surviving route. Summing feasible path charges gives a lower bound even when paths or event sets overlap. The search branches on one event at a time and tracks outstanding lower bounds. Inspect the [implementation](../../src/domain/studio/separation/minimize.ts).

Up to 192 user events, 19,200 wire memberships, costs from 1 to 1,000,000 and 2–4,096 requested probes. The work allowance also limits probes to the floor of 6,000,000 divided by the combined counts of parts, active edges, event references and events. Selected wire IDs belong to one revision, direction and boundary. The search can stop with an interval. Structural connectivity alone says nothing about timing, capacity, stability, software execution or safety. No rehearsal changes the source or authorizes an external action.

## Verify the method

- Run `npx vitest run tests/unit/causes.test.ts` to compare small instances with exhaustive search, test early stops, check file integrity and validate source and study pins.
- Run `python3 scripts/verify-causes.py` with SciPy and the repository dependencies. The independent mixed-integer model assigns each vertex to a side and requires at least one selected event on every crossing wire. A crossing without an eligible event is forbidden.
- Run `lean -DwarningAsError=true kernels/structure/SharedCauses.lean` with Lean 4.37.1. The proofs cover the lower bound, optimality from matching witnesses, a surviving path, an extension bound and a branch split. The path predicate and witness assumptions are explicit. The TypeScript search, UI and imported data remain outside the formal proof.
- Run `tests/e2e/shared-causes.spec.ts` on the static lab. It exercises the four modes, exclusions, rehearsal and undo, loading a changed file, overlap pricing and a bounded result at desktop and phone widths.

The grouping idea follows [RFC 4202 §2.3](https://www.rfc-editor.org/rfc/rfc4202#section-2.3) on shared risk link groups. The [minimum label cut literature](https://arxiv.org/abs/1908.06541) and [weighted label cuts](https://arxiv.org/abs/2011.06204) explain why overlapping failures need their own analysis. The implementation reports the bounds it actually obtains on the submitted instance.
