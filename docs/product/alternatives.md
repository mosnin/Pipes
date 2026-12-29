# Find compatible changes

Use [Alternatives](https://docs.admetos.si/pipes/lab#/studio?example=research&view=review&case=alternatives) after [version review](version-review.md). The question is which requests the team can keep together. Treat the original versions and every agreed choice as immutable inputs. Cost is a positive integer supplied by the reviewer. It might represent staff hours, priority or loss of value. Use one meaning throughout a search.

## Research example

Methods inherits the capacity of the reusable review system. Data overrides it. Increasing the shared default to eight and the Data override to nine would consume 17 of the 16 available slots. A joint assignment and a new transition to reopen a review also permit a sequence absent from either individual draft.

| Group | Edit | Effect if kept |
| --- | --- | --- |
| G1 | c1 | Data reserves nine slots |
| G2 | c2 | Both reviewers can receive the same assignment |
| G3 | c4 | Methods inherits eight slots |
| G4 | c5 | An accepted review can reopen |

Keep the ordering choice and the shared pool limit locked. Test all 16 combinations with unit costs. Nine pass and seven fail. The failure sets for shared capacity, sampled responses and measurement targets are G1 with G3. The event failure requires G2 with G4. In this example each cheapest option withdraws exactly one change from each pair. Four options cost two.

Open **Edit search**. Give G1 a cost of five and G2 a cost of three. Put c5 in G3 with c4 at a group cost of one. Eight combinations remain. Withdrawing G3 clears the selected checks at cost one. Withdrawing G1 and G2 instead also clears the checks, at cost eight. The two solutions are incomparable by inclusion. The cheaper solution is unique.

Choose **Export review** to preserve the search. **Try in review** restores c4 and c5 to base and rechecks the proposal against both original requests. The Data override and joint assignment remain. Demand is now 16. A missing event is still a change from the original request. Review every difference before accepting a new draft. Saving requires separate authority.

## What is being tested

1. Combine the base and both drafts using the chosen resolutions. Resolve direct conflicts before searching. Eligible fields are changes from the base that are present in the decision. Groups are disjoint. Every omitted change keeps its current resolution. The default menu takes up to four one-sided, non-order automatic changes. Review the omissions.
2. For each combination, restore the withdrawn fields from the base in each independent request. Apply the same restorations to the combined choices. Build the three resulting systems. A missing dependency can invalidate a combination. Order decisions operate on the remaining IDs. An omitted parent can remove a child, so inspect the effective model, especially after changing a type, definition or ordered list.
3. Compare the resulting requests and decision to the original base. Run only the requested checks. A failed check settles that combination even when a different check has no conclusion.
4. Rank passing combinations by cost, then by group mask. Return choices with no known passing strict subset of withdrawals. For each failed check, separately return retained groups with no known failing strict subset of retained groups. These are conditional on the locked fields. Mark minimality only if no unresolved smaller valid configuration can overturn it.
5. A one-group restoration can clear a particular failure. Such a restoration says nothing about other checks. No step assumes that failure or success is monotone in the set of changes.

| Check | Evidence |
| --- | --- |
| Shared limits | All comparable pools have sufficient capacity. A known overrun fails even if another pool cannot be compared. |
| Installed settings | Effective settings in the expanded instances respect the changes from the retained requests. |
| Event behavior | Compare allowed sequences, completion and external actions in the four-model product. A counterexample settles failure. Success requires closure. |
| Sampled responses | Compare every compatible signal on the nominal and half-step grids. A missing grid or incompatible series can leave the answer open. This covers the selected time samples only. |
| Measurement targets | Keep and check the original measurements and observe changes relative to both requests. Include the combined tests and negative stocks. Misses report the larger of the original-target and active-test failure counts on the worst grid. |

The available checks depend on the starting decision. Some combinations remove comparable observations. A missing test or incomplete calculation cannot supply affirmative evidence. An invalid combination is excluded from the design domain. Check invalid reasons before relying on an impossibility result.

## What a minimum means

**Best** is the cheapest tested pass. **Lower** is the cheaper of that and the cheapest still-possible result. When both are equal the minimum cost is established. A same-price open case can hide another equally cheap solution. **Tied complete** requires every open case to cost more. The search can establish a minimum while leaving some individual checks incomplete. With no known success, an open case makes the result incomplete. With neither a success nor an open case there is no passing choice in this menu.

Allow up to eight groups, 32 field IDs per group, positive whole costs up to 1,000,000 and at most 256 distinct choices and group fields combined. The search orders up to 256 combinations by cost and reuses the starting review. Additional projections have cumulative limits of 10,000,000 input bytes, 120,000 structural entries, 12,000,000 evaluation units, 54,000 event states, 600,000 transitions and 16,000,000 event work units. Each component check retains its own limits. The versioned review file must fit 768 KiB including the three source models. Exported files contain system content. Keep them inside the approved workspace.

## Read with an agent

Use the [resolve-interactions skill](../../src/skills/resolve-interactions/SKILL.md) with `systems:read`. The following example uses `inspect_assembly`. The read-only example needs no saved revisions.

```json
{
  "source": "research",
  "view": "structure",
  "structure": {
    "merge": {
      "sample": "teams",
      "show": "alternatives",
      "search": {
        "checks": ["events"],
        "groups": [
          { "edits": ["c2"], "cost": 4 },
          { "edits": ["c5"], "cost": 1 }
        ]
      }
    }
  }
}
```

For stored models, use the base ID as `source`, omit `sample` and pass both version IDs as `left` and `right`. Read the summary first. Include `stamp` with explicit `picks`. Pin `expected` to the resolved summary and use `show` set to `menu` to list eligible fields. Use `alternatives` to receive a short result and a reference. With the same menu, stamp, choices and scenario, supply that `reference` and request `options`, `interactions` or `trials`. Offset and limit go at the top level. The reference binds both the menu and evidence to the original decision.

For the first option, copy `review_picks` to `picks` and read a new summary against the original inputs and stamp. Remove `search`, `reference` and the old `expected`. For another option set its withdrawn IDs to `base` in a copy of the current picks. Inspect changed settings, events, limits, signals and targets. A workspace design grant and an explicit decision are separate from these reads. No automatic deployment or execution follows from this search.

## Reproduce

- Run `python3 scripts/verify-alternatives.py`. It checks 10,000 exhaustive small tables plus 864 additional cases from zero through eight groups. It also compares the 64 projected model records against hand-constructed references for all 16 combinations in the example.
- Run `lean kernels/structure/Alternatives.lean` with Lean 4.37.1. The statements cover possible completions, cost bounds, ties, inclusion minimality and the failure of a monotonicity assumption. They do not verify the simulator or establish physical validity.
- Run `npx vitest run tests/unit/alternatives.test.ts`. The connected test in `tests/unit/cloud-mcp.test.ts` checks read scope, revocation, evidence freshness and rejection of an unauthorized save. Browser coverage is in `tests/e2e/alternatives.spec.ts`.

[Zeller and Hildebrandt, 2002](https://doi.org/10.1109/32.988498) motivate isolating interactions in failure-inducing changes. Fabric1 enumerates a bounded design space and distinguishes a minimal set from a minimum-cost solution. The comparison uses the observational obligations discussed in [version review](version-review.md).
