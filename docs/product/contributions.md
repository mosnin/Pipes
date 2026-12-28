# Explain a change across nested systems

[Open the packing network](https://docs.admetos.si/pipes/lab#/studio?example=packing&view=contributions) or choose **Behavior → Explain change** in any assembly with an adjustable constant. Work with a model you can defend. An allocation answers a question about a proposed intervention under its assumptions. Operational evidence still matters.

## Why two packing lines can both be worth improving

Two sites each pack and inspect eight orders per hour. A shared carrier can take sixteen. Over eight hours the network ships 128. Increase both stations in the east to fourteen, both in the west to twelve and the carrier to twenty-two. The network ships 176.

Neither site adds a shipment by itself. Neither does the carrier. Looking only at isolated changes would miss the entire gain. Two accounts of those 48 orders answer different questions.

| Installed block | Share in orders | Effect if it goes first |
| --- | ---: | ---: |
| Carrier | 29⅓ | 0 |
| East site | 13⅓ | 0 |
| West site | 5⅓ | 0 |

**Parts** divides the change among siblings. Open East to see two 6⅔-order shares. Select Inspection to see the precise installation and the before and after cases. The carrier's effect ranges from 0 to 48. The weights depend on which other changes have already taken place.

**Interactions** adds the first effects to three joint terms. The carrier with East contributes 37⅓, the carrier with West 21⅓, and the sites with each other −10⅔. These also sum to 48. The last term shows competition for capacity. Select it to see the biggest difference. With the carrier already upgraded, neither site gives 128, East gives 176, West gives 160 and both give 176. The joint term in that context is 176 − 176 − 160 + 128 = −32. The carrier comes before both sites in one third of orders. The other starting condition has a zero joint term.

Use one account at a time. Adding the interactions to the shares counts part of the result twice. Adding a parent's share to its children also double counts. The values use the measurement's units, so a negative share of a delay can be favorable.

## Change the question

1. Open **Settings**. Select the measured variable and statistic. Choose a scenario to keep the same commands in every run. Select settings by the full installed path. Two sites can share a definition while using different values.
2. Enter a proposal, take the settings from a current experiment candidate or load an exported compatible system. For a system file, the editor compares definitions after removing constant values and instance overrides. It requires the remaining content, including the clock, structure, equations and seed, to agree. It compares installed values and reassembles the proposed settings locally. The alternative file cannot replace equations in the open system. The candidate option copies only values into a standalone comparison under base conditions.
3. Compare the quote. Keeping nested systems together gives 24 orders and 24 distinct combinations here. Allowing cross-site interleaving gives 120 orders and 32 combinations. Both result in 48 extra shipments. With unrestricted ordering the carrier receives about 20.267. The hierarchy changes the interpretation of an average contribution.
4. Inspect **Over time**. Move the cursor or use the arrow keys on the time slider. The instantaneous gap rises to 48. Selecting Integral measures the area between the curves, 192 item hours. The trace still shows instantaneous values. Up to 33 points are displayed.
5. Review **Cases**. Seventeen nested cases miss the 160-order requirement, including the baseline. A case is one unique combination. Its frequency in the table is not a probability of failure. A completed allocation can have missed requirements. Review the proposed endpoint separately.
6. Export the review. For independent replay, open the exact baseline and settings and select **Check file**. The comparison runs again in a local worker. The whole saved packet has to equal the newly computed packet. The digest alone never approves an edit or a release. A mismatching review has no effect on the calculation.
7. Export the proposed system to try elsewhere or review and apply its settings to the draft. Undo restores the previous draft. Save a version separately. Check operational limits, disturbances and [held-out cases](study-history.md) before adoption.

## Give an agent only the calculation

The [explain-system-changes procedure](../../src/skills/explain-system-changes/SKILL.md) needs `systems:read` and a single MCP descriptor, `explain_change`. The gateway name is `pipes_explain_change`. The initial example takes this input.

```json
{"source":"packing","query":{"preset":"packing","show":"summary"}}
```

Keep the returned request reference. Inspect `parts` with `path` set to `east`, or request `pairs` without a path for the root. Send the returned reference as `query.expected` with every follow-up. Select a case with `show` set to `case` and `at` set to its number. Page using top-level `limit` and `offset`. Order and trace pages use the same fixed request. A changed source or request stops the read. Each comparison query recomputes from the source. Use summary first.

For a saved assembly, start with `settings` and `targets` and keep the source reference. Replace the preset with a `spec` like the one below. Use `quote` with the expected source before using `summary` with the expected request. The editor accepts this request as a JSON file.

```json
{
  "target": "delivered",
  "reading": "end",
  "hierarchy": "nested",
  "changes": {
    "carrier.limit": 22,
    "east.pack.limit": 14,
    "east.check.limit": 14,
    "west.pack.limit": 12,
    "west.check.limit": 12
  },
  "tolerance": 0.005
}
```

## Method and limits

Let V(S) be the selected reading with precisely the settings in S changed. At a split with n children, a particular set of k siblings comes before one child in k! (n−k−1)! of the n! orders. Multiply by the probability of the incoming context at its parent. Each marginal V(S ∪ i) − V(S) receives that weight. For an interaction, use the second difference before the earlier of two siblings and double the weight to cover either sibling going first. The first effect is conditional on the incoming context. A pair can contain part of a higher-order effect. A zero average can hide offsets of opposite signs.

The algorithm enumerates admissible **states** exactly, using bit masks to share simulations. A balanced binary hierarchy of 64 changes has 2⁶³ orders and requires 2,732 distinct states. This is an order-planning result. Whether a specific model can run that study depends on its evaluation cost.

- Up to 64 settings, 11 children at one split, 384 groups, 3,072 distinct cases and 131,072 marginal and pair terms. Exact simulation work is bounded separately by the quote. Unrelated changes are never silently dropped. Split an oversized question deliberately and report the change of scope.
- Each case uses the original clock and a replay at half step. Use the original seed. Compare the statistic, common clock points, event outcomes and timing, share, first effects, net change and interactions. The drift setting uses fractions in JSON and percentages in the UI. It defaults to 0.5% and cannot exceed 5%. Shares and pair differences use the magnitude of the total change as a scale floor. Near-zero comparisons have a floor of 10⁻¹².
- A calculation failure, invalid nonnegative stock, missing or exceeded capacity, inconsistent event history, unresolved precision or exceeded budget holds the answer. A reconciliation gap over 10⁻⁹ times the larger of one and the absolute parent effect also holds it. Numeric simulations still have integration and rounding error. An unmodeled dependency, a physically impossible intermediate setting, a restricted order of rollout or a different seed may invalidate interpretation. Group interventions that are truly indivisible before comparing them.
- A review with `external_action_authorized` false is evidence. Keep settings, scenario names and results private as appropriate. The sample computes in the tab. It issues no external work.

## Evidence

- Winter's [value for games with levels of cooperation](https://doi.org/10.1007/BF01268161) motivates the nested order restriction. [The Shapley–Taylor Interaction Index](https://proceedings.mlr.press/v119/sundararajan20a.html) gives the prefix rule used at each split. [Kumar and colleagues](https://arxiv.org/abs/2002.11097) discuss limits of interpreting an allocation as feature importance.
- The [Lean kernel](../../kernels/contributions/Orders.lean) proves the ordered and second-order telescoping identities, symmetry under commuting changes, block conservation and weighted conservation on integer scores. These lemmas specify the algebra. They do not certify the numerical implementation or the model.
- [Direct enumeration](../../scripts/challenge-contributions.py) compares the implementation to explicit admissible permutations, without sampling. The [tests](../../tests/unit/studio-contributions.test.ts) cover repeated installations, hard holds, negative interactions, order restrictions and evidence changes.

```sh
node scripts/contribution-cases.mjs | python3 -B scripts/challenge-contributions.py
lean -DwarningAsError=true kernels/contributions/Orders.lean
npx vitest run tests/unit/studio-contributions.test.ts
```
