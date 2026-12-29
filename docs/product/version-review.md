# Review two system changes

[Compare two research teams](https://docs.admetos.si/pipes/lab#/studio?example=research&view=review&case=teams) · [Resolve competing edits](https://docs.admetos.si/pipes/lab#/studio?example=research&view=review&case=conflict) · [Agent skill](../../src/skills/merge-systems/SKILL.md) · [Trace dependencies](work-trace.md)

A research program uses the same review subsystem twice. The methods team raises its shared capacity from seven to eight. The data team already has a local setting of eight. It raises that setting to nine. Each team also budgets 16 claims per week. Their edits apply to different fields. Together they need 17.

## Compare four versions

Open **System studio**, select **Review**, then **Choose versions**. Use the original system as the base and select two drafts from the library, current editor or system JSON files. Use **Compare teams** to work through the example. Base, Left, Right and Combined refer to the same four columns throughout the review.

| Quantity | Base | Left | Right | Combined |
| --- | ---: | ---: | ---: | ---: |
| Data review, installed capacity | 8 | 8 | 9 | 9 |
| Methods review, installed capacity | 7 | 8 | 7 | 8 |
| Peak demand | 15 | 16 | 16 | 17 |
| Shared limit | 14 | 16 | 16 | 16 |
| Available after peak | −1 | 0 | 0 | −1 |

1. **Changes** lists the six edits. Filter by a definition, instance, field or change ID. Select a row to see the values at its full path. An absent item is different from a zero or an empty list.
2. **Resources** shows the setting in force on each copy. The data copy overrides the shared default. A higher default reaches the methods copy but does not increase the data copy. Check the units before interpreting joint demand.
3. **Events** finds the sequence `assign`, `data.accept`, `data.reopen`. Only the combined version permits all three steps. The drafts can also remove behavior. Compare what can run, what can finish and which final events are external.
4. **Signals** shows the first value outside the requested changes. At week 1.3 the base and left `data.speed` both read 8. The right reads 9. The combination gives about 8.9473. Inspect **Exact sample values** before interpreting rounded numbers. The example shows 26 differences across 22,403 comparisons at the model step and 52 across 44,763 at half that step.
5. **Targets** keeps the original variable, reading, time window and limits fixed. A changed definition is reported even when its replacement passes. Missing readings remain unavailable. Choose a common scenario to repeat the numerical comparison.

## Resolve and save

Open **Resolve a conflict**. Both drafts now edit the shared limit differently. Choose **Keep right** on the limit to try 17. This resolves the capacity conflict. The different event behavior and signals still need review. **Reset** removes a manual choice.

Keyed lists are compared by local IDs or stable addresses. Independent fields can combine. An incompatible addition, delete versus edit, changed reference, changed type or unkeyed list requires a whole-value decision if the two drafts disagree. A relation reversed by a draft takes precedence over the base order. Inconsistent precedence or an ambiguous large reorder requires a choice. For a chosen order, other retained entries follow by ID. Lists without stable unique keys stay intact. Each candidate must also pass normal system assembly, including references, units and algebraic loops.

**Save draft** opens a decision. Review every flag. The sample keeps its versions only in this tab. In a connected workspace, select three saved versions whose common base is known. Both sides must be the base or descend from it through saved parents or earlier merges. The server checks up to 64 records per side, recomputes the result and verifies access at commit. A matching version with earlier history keeps its original parents. Open **Review merge** in the library to reproduce an existing decision.

**Export review** includes all three systems, choices, optional scenario and an evidence reference. Keep the contents private. **Open review** checks the file and recalculates the result. Files are limited to 768 KiB. This detects inconsistent content and does not authenticate authorship. Use **Download system** on a reviewed draft for the combined model alone.

## Work with an agent

Start with the smallest read. Pass the following arguments to `inspect_assembly`.

```json
{"source":"research","view":"structure","structure":{"merge":{"sample":"teams"}}}
```

Try `"conflict"` instead of `"teams"`. For saved versions, use `source` for the common base ID and replace `sample` with `left` and `right`. Use `systems:read` for inspection. Fields in the table go inside `structure.merge`. Place `offset` and `limit` at the top level. The response returns up to 16 items. Follow `next` only if needed.

| Request | Response |
| --- | --- |
| Default summary | Source stamp, pending choices, combined ID if valid, flags, search status and sample counts |
| `show: "conflicts"` or `"edits"` | Paths, proposed decisions and three values. Long values show previews. |
| `show: "sources"` | Content IDs of the three sources and any valid candidate |
| `show: "settings"` or `"pools"` | Installed overrides or limits, peak demand and margin by version |
| `show: "events"` | Examples, admission, completion, external control and search coverage |
| `show: "trace"` with `index` | Paged event names for one example, with a zero-based index |
| `show: "signals"` or `"targets"` | First differences or all original measurements. Use `fine: true` for the half step. Set `all: true` to include unchanged signals. |

Copy the returned `stamp` into the request before supplying `picks` such as `{"c6":"right"}`. Choices are `base`, `left` or `right`. Read the new summary after changing any choice. Pin `expected` on every evidence page. Do not reuse an earlier result with different choices.

An authorized workspace editor with `systems:design` can call `save_assembly` with the base ID as `source`. Use only `patch.merge` with the saved `left`, `right`, `stamp`, `picks`, `expected` and optional `scenario`. Set `acknowledge` only after reviewing the outstanding flags. Check `historyMatched` on replay. Saving records a draft. It never approves publishing, schedules work or authorizes an external action.

## Evidence and limits

For every observation where one draft changes the base, the combination must have the changed value. If neither changes it, the value must stay fixed. Distinct incompatible changes cannot both be satisfied. A legitimate new joint behavior can therefore appear as a difference. Decide whether to change an assumption, revise a draft or retain the change for a separate experiment.

- The event comparison traverses a synchronous product of four deterministic partial machines. A blocked sequence stays blocked. The search follows all named events including those unavailable in the base. It records a shortest example for each different answer pattern. The example closes 41 reachable combinations and checks 410 transitions. Caps are 12,000 states, a width-dependent state budget, 300,000 transitions and eight million work units. A capped search may establish a difference. Only exhaustive closure supports agreement for all finite event sequences on the three observed properties.
- Simulation compares exact finite sample values. It can expose roundoff. Clocks must match. A changed unit or signal kind prevents direct comparison. Initial conditions, untested scenarios and behavior between instants remain open. The four simulations use the existing work limits. Half steps run when they also fit. A measured match never proves stability, safety, liveness or equivalence in a real system.
- `python3 scripts/verify-merge.py` checks 4,352 list orders, 625 observation tuples, 768 generated products, 3,335 shortest examples and 67,166 numerical comparisons. Python replays event words from the beginning and independently classifies the simulator's raw series.
- `lean -DwarningAsError=true kernels/structure/Merge.lean` checks the observation law, disagreement, closure, rejection and witness arguments. The abstract proofs do not verify model compilation, data quality, numerical simulation or deployed code.
- The observation rule adapts [Sousa, Dillig and Lahiri, Verified Three-Way Program Merge, OOPSLA 2018](https://doi.org/10.1145/3276535), section 4, to system versions and measured observations.
