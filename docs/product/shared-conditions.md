# Shared conditions

After identifying a shortage, [choose measurements](measurement-trace.md) to test whether a passing start can give the same readings.

Suppose two operating teams split one shift. A surge can affect one team more than another even though both are on the same shift. Treating every combination of observed loads as possible mixes different shifts. Forcing the teams to take identical loads loses legitimate starts. A shared condition keeps starts whose **labels** agree. Several loads can share a label. Each team keeps its own plan, load values and local checks.

Use this when a declared operating condition such as shift, product class or power state ties otherwise separate installations together. Use a signal, a shared stock or a feedback model for a physical connection. Before interpreting a count, check that the labels actually apply over the same interval.

## Find a single overloaded start

Open [Regional power system → Conditions](https://docs.admetos.si/pipes/lab#/studio?example=region&view=scale&panel=conditions). In this synthetic example, twelve sites each contain two cooling yards. The grid serves all four districts. The mobile reserve backs one district at a time. See [joint capacity](joint-capacity.md) for the assumptions behind the feeder, grid and reserve.

1. Choose **Link shifts and districts**. All 24 yards share the shift. The six yards inside each district also share one demand state. Different districts may have different states.
2. In **Labels**, inspect the six cases in order. Each yard contributes one of six loads. A state never creates an extra load or a second copy of a case.
3. Choose **Boundaries**. Site checks keep the shift and district open. A district can finish checking its demand state once all six members agree. Only the shift still matters when joining districts. The region closes the shift.
4. Choose **Replay shortage**. Combination `4738381338321616895` has the night shift and four high-demand districts. It passes local checks, needs 1,512 kW from a 1,488 kW grid and uses all 378 kW of reserve. The roughly 100% headline still leaves one failure. The display keeps the exact count.
5. Fix the shift to **day**. There are 16 allowed starts, only one local pass and no overloads. Reopen the other states before comparing prices.
6. Set the **Budget** to 24 with both prices at one accounting unit per kW. All 17,850,626 local passes fit after adding 24 kW to the grid. A budget of 23 cannot clear the last overload. Adding reserve leaves the grid short.
7. **Recheck all loads** carries the proposed limits back to the full catalogue. It clears conditions and readings. Only 50.99% of all local passes fit with those limits. This broader check is required before the studio offers a change to the draft. No dispatch or purchase follows from a study.

| Case | Nominal | Load 1 | Load 2 | Load 3 | Load 4 | Load 5 |
|---|---|---|---|---|---|---|
| Shift | day | day | night | night | night | night |
| District demand | low | high | high | low | low | high |

| Scope | Allowed starts | Local passes | Within both original limits |
|---|---:|---:|---:|
| All loads | 4,738,381,338,321,616,896 | 531,441,000,000,000,000 | 245,525,892,257,859,057 |
| Shift plus four district conditions | 268,435,472 | 17,850,626 | 17,850,625 |
| Same conditions, day only | 16 | 1 | 1 |

A manual check helps explain those numbers. By day, low and high each select one load per yard. Four districts each choose a label, so the total is 2⁴. By night, either label offers two loads per yard. Each district has 2 × 2⁶ starts. Across all districts the total is 128⁴ + 16. Feeder checks further restrict those starts. The counts describe an unweighted catalogue. Estimating risk or availability requires evidence about how often states and loads occur.

## Define a condition on your own system

Use **Structure → Installed modes → Joint capacity → Conditions → Add condition**. Name the condition. Choose at least two installed plans. In load order starting with Nominal, give each load a state. Use a lowercase letter first and up to 23 further lowercase letters, digits or underscores. Use at least two different states. Every member must expose the same set of state names. Assignments and the number of loads can differ.

Use **Copy to selected instances** to reuse labels on copies of the same definition. Inspect other definitions separately. Apply the condition, then check the label matrix. Add further conditions where memberships overlap. Fix one or more states to study a narrower question. An impossible combination of readings and labels can leave no starts. Empty coverage is undefined. Export the study to keep the assumptions and the exact model. Treat that file as private.

Readings narrow the starting cases first. Every boundary reports the count before condition checks and the number removed up to that boundary. The count removed here excludes incompatible cases already discarded inside child systems. Counts for different branches use different populations. Multiplying the surviving child counts and subtracting the new exclusions gives the parent count. Adding exclusions from different levels double counts starts.

## Use one read grant

The [trace-shared-loads skill](../../src/skills/trace-shared-loads/SKILL.md) needs `systems:read` and `inspect_assembly`. Pin the source revision with `view: "structure"`. Pass `structure.scale` alone. Start with `{"show":"installations"}` and page by `next`. Each row contains the installed path, definition ID and number of load cases. Check the installed plan for load order.

For a study of one shared shift, supply this value for `structure.scale`.

```json
{
  "request": {
    "selectors": [
      {"id":"shift","definition":"yard","count":24,"states":["day","day","night","night","night","night"]}
    ],
    "budget":24,
    "prices":{"grid":1,"reserve":1}
  }
}
```

To reproduce the five-condition study, add four selectors like `{"id":"district1","definition":"yard","under":"zone1","count":6,"states":["low","high","high","low","low","high"]}`. Change both numbers in the ID and path for each district. A selector uses an exact definition and, optionally, a containing path. The declared count must match. To fix a state add `"state":"day"` to the shift selector. For nonuniform assignments use `request.drivers` in place of selectors. Each entry contains `id`, optional `state` and a `members` array of `{path, states}` objects. Selectors expand to explicit membership before the study identity is computed.

- Use `show: "quote"` to estimate local simulation work. Omit `show` for the summary. Retain the returned `expected` and repeat the request with it on each detail call. A changed request or revision requires a fresh summary.
- Page `show: "drivers"` to read each path, count after readings, cumulative exclusions, new exclusions here, remaining condition names and number of distinct states carried to the parent. The root path is empty.
- Use `show: "replay"` with `id` equal to the decimal string in `held.first`. Keep the digits as a string, including in JSON. The replay runs the complete model and returns the shared states and pool margins. Filtering preserves the original combination numbers.
- A filtered study can be replayed, priced, exported and checked. Both previewing and saving a capacity edit require a separate study of all loads. Saving also requires a designer grant.

## What the checks cover

The solver carries only the state labels that still occur outside each partial system. It matches shared labels before combining counts and demand tables. Once a label has no remaining members, it adds the counts for alternatives. The work depends on how many states cross each boundary. A feedback connection still keeps the coupled block together. The method follows the local elimination principle in [Dechter, Bucket Elimination](https://doi.org/10.1016/S0004-3702(99)00059-4).

**Method → Lean proof** rechecks each merge of compatible populations, the breakdown into unknowns, local failures and local passes, and coverage of the supplied aggregate demands. With a budget, it also checks that no affordable integer expansion covers more and none covering as many costs less. It takes the local populations, masks and demand distribution as inputs. It cannot establish that the assumptions, simulations or measurements describe a real installation. The [joint checker](joint-capacity.md#bounds-and-reproduction) can replay the full study or check a pinned numeric ledger separately.

Use `python3 -B scripts/verify-drivers.py` to compare the region against an independent enumeration of external states, all affordable allocations at five settings, and selected full simulations. Run `npx vitest run tests/unit/shared-conditions.test.ts tests/unit/linked-proof.test.ts` for overlapping memberships, irregular assignments, original IDs, edited inputs and proof limits.

The study permits up to ten conditions on up to 32 installed plans. It stops beyond 4,096 states in a table, 32,000 stored states or 200,000 matching pairs, in addition to the joint capacity limits. Conditional proof generation caps the sum of intermediate rows at 600 and pair comparisons at 1,600. Narrowing a study changes the claim. Keep the original assumptions with the result.
