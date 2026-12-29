# Installed modes

[Test the twin yards](https://docs.admetos.si/pipes/lab#/studio?example=twin&view=modes) · [Startup plans](startup.md) · [Wiring](wiring.md) · [Agent instructions](../../src/skills/test-installed-modes/SKILL.md)

Two installations of one design can pass every local check and still trip a shared limit. A business example is two service teams drawing on one on-call pool. The same analysis applies to shared fixtures, transport capacity or a common power feed. Supply a measured limit on the enclosing system. Omitting a resource leaves it outside the decision.

## Read the example

The example uses two independent copies of Cooling yard, called alpha and beta. Each has six loads. Each load selects a wiring layout from the same local rule. It uses the east and west load readings, each with an absolute error of up to 5 kW. The feeder has a 135 kW limit. The maximum rack rise is 10 K.

| Row in alpha | Column in beta | Combination | Feeder | Result |
| --- | --- | --- | --- | --- |
| 0 | 0 | #0 | 116 kW | Both pass. Some possible readings overlap a miss. |
| 1 | 1 | #7 | 136 kW | The shared limit fails. |
| 2 | 2 | #14 | 146 kW | Both local systems pass. The feeder fails by 11 kW. |
| 2 | 3 | #15 | 131 kW | Clear at the modeled error. One load differs from #14. |

* Show the hottest rack in the matrix. All 36 combinations stay below 10 K. Changing the displayed metric leaves each classification intact because all limits are checked.
* In Show list choose Issues to see the six misses. Of 30 passing combinations, seven have some readings in common with a miss. The other 23 are clear.
* Choose #0. With east readings of 14 and west readings of 9 the two layouts are #22. Change both east readings to 19. Four cases remain possible at that boundary. They use the same layouts but #7 overloads the feeder. Hold the decision.
* Inspect #14 and compare #15. A nearby clear combination changes the smallest number of load indices. A different load may be physically or operationally impossible. A comparison never changes or schedules a load.

Combination numbers enumerate joint load cases. Layout ranks identify port assignments within one design. Equal numbers in those columns have no special meaning.

## Reuse a system

1. Use [Fallbacks](https://docs.admetos.si/pipes/lab#/studio?example=yard&view=wiring&panel=fallbacks) in Wiring on a scope with open inputs. Choose the settings and confirm a plan covering every declared load. All load paths must be inside that occurrence.
2. Select **Keep modes**, inspect the scope and layout count, then **Add to draft**. The original connections remain unchanged. The rule belongs to this local occurrence. Save the version and insert it into a parent. Repeated copies may share one source definition and choose independently.
3. Open **Modes** on the parent and inspect **Installed plans**. Each rule lists local values and connections. Define measurements for the local systems and their enclosing system. Test the full assembly. A new parent can impose different conditions on a reused design.
4. Removing a rule isolates the selected occurrence. Other copies retain it. Undo restores the draft. Export a study before changing it to preserve a reproducible result.

## How the study works

A `fabric1.modes.v1` declaration records relative typed ports, matching constraints, load settings with units, sensor cost and absolute error, and a case table of layout ranks and assignments. It is data. Installed studies validate this table against the actual topology and controls. An edited table receives a new identity. An imported rule is never treated as a proof of its origin or independent physical validation.

The compiler expands the containment tree from the leaves up. Instances with the same source, rank and child variants share a compiled definition. Different choices split only the definitions that must change. Controls stay specific to their installed paths. The compiler rejects multiple owners of a setting or input, changed nominal values, invalid ranks, incompatible units and any local observation that can pick two different layouts. A physical control cable or link that someone adds later can invalidate a formerly usable rule.

Each trial evaluates the assembled model at the original step and half step. Both runs must pass. A local measurement missed twice counts twice. A failure inside two nested plans can appear in both local summaries. Global totals count each failure once. A stock deficit, capacity violation or numerical warning can also block a row. Failing to compile, having no checks, missing a page or supplying a reading outside the tested ranges cannot return a matched layout.

Up to 32 installations may each have one to six cases. The last occurrence changes fastest. Decimal string indices keep the exact position even above the safe JavaScript integer range. A page evaluates at most 128 combinations within the simulation work allowance. The detail view can display eight measures per case. It still evaluates every configured check. Overlap is a pairwise comparison of closed intervals for every signal. The rule considers all cases consistent with the readings. There is no independence or probability assumption about those errors. These bounds say nothing about unmodeled loads, delays or plant behavior.

## Agent protocol

Use `systems:read` with `inspect_assembly`. Retain one immutable source. For a first look omit `show` for a summary or use this quote without simulating.

```json
{"source":"twin","view":"structure","structure":{"modes":{"show":"quote"}}}
```

Inside `modes`, set `request` to an optional object such as `{"start":"0","limit":64,"readings":[0,1]}`. For the following reads repeat the same request and the summary's `expected` identity. Use top-level `offset` and `limit` to page through those items. Move to another combination page only by changing `request.start` to the summary's decimal `next` and obtaining a new summary.

| show | Required field | Returned items |
| --- | --- | --- |
| occurrences | none | index, path, name, definition, cases, layouts, signal count |
| signals | none | path, unit, error, cost, occurrence index |
| cases | at, the occurrence index | case, rank, relative path, value, unit, observed flag |
| rows | none | id, result, confidence, local case indices, flags, other flags, closest clear case |
| checks | id, a string on this page | measurement index, name, path, original value, half step value, unit, lower bound, upper bound, pass |
| read | observed, a value for every signal path | possible combination IDs and either matched layouts or a reason to hold |

For a reviewed draft request `show: "preview"` and `edit` only. Use `op: "record"` with the prior wiring request, expected wiring identity, policy and the exact [planning settings](startup.md). Or use `op: "remove"` with the full occurrence path, empty for the root. The preview returns the checked draft identity. A separate `systems:design` grant can call `save_assembly` with the same source and only `patch.modes` containing that `edit` and `checked`. The server rebuilds the draft and compares its identity. A read permission cannot save it.

Export contains the full model and report page. Treat it as workspace data. Opening the file recomputes the report and compares its contents before showing a preview. The digest is for replay consistency. It does not attest who created the model. No mode operation starts, switches or authorizes a real process.

## Verify the example

Run `python3 -B scripts/verify-installed.py` from the repository with dependencies installed. The script enumerates both one two-yard site and two such sites under one region. It integrates the cooling equations separately in Python, checks each meter on both grids and verifies that no partial page produces a matched layout. The region has 1,296 combinations. Both sites pass in 900 and at least one feeder misses in 396. Counts alone cannot clear an observation.
