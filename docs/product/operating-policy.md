# Choose an operating policy

[Rotating instruments](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=choice&panel=sensors) · [Support team](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=choice&panel=service) · [Agent procedure](../../src/skills/choose-an-operating-policy/SKILL.md) · [Online guide](https://docs.admetos.si/pipes/operating-policy)

Two instruments have different correction settings. Adjusting both always costs 90 credits. Sometimes neither needs it. Reading an instrument costs money and takes time. The question is which reading, if any, is worth buying before the operator commits.

## Test the decision

Go to **System studio → Checks → Policy**. In **Rotating instruments**, each of the two spin rates can be slow or fast. Fabric1 checks all four combinations against three settings. The 12 continuous trials each check four output limits, including excursions between samples.

| Maximum wait | Best first step | Worst extra cost | Fits a 12-credit limit |
| ---: | --- | ---: | --- |
| 0 | Correct both | 90 | No |
| 3 | Read left | 35 | No |
| 5 | Read left | 10 | Yes |

1. Under **Rule**, press **slow**. The rule proposes correcting both instruments. No second reading can change the choice enough to justify its cost.
2. Reset. Choose **fast** and then **slow**. This time only the right instrument needs adjustment. The proposal shows the specific control change. **Apply to draft** changes only those controls. Use **Undo** to reverse the edit. Measured conditions and trial overrides stay in the study.
3. Under **Waiting**, choose the three-step point. A setting still passes all output limits, but worst regret exceeds the budget. **Test wait 5** recovers the first acceptable deadline. Five steps are needed on the longest branch. A shorter branch can finish earlier.
4. Under **Cases**, select a failing cell. **Open continuous check** loads that exact setting, condition and target set. Inspect the crossing and use **Back to policy**. The individual trial can have different coverage requirements from the full policy. Check finite and all-time verdicts separately.
5. Open [Coarse intervals](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=choice&panel=coarse). Seven choices across the table lack sufficient evidence. Refine the calculation. The original trial used 128 intervals. An unresolved option cannot support a guarantee.

The separate **Support team** example gives processing costs, lateness and exposure for three staffing choices. A hidden day or night shift changes the costs. The tree may request volume and scope. It must work for both shifts. With no time to wait the worst regret is 94 credits. Two steps reduce that to 38, and five reduce it to 10. Hide volume and the best guarantee returns to 94. These are illustrative costs and thresholds.

## Bring a different system

For an installed affine model, open [Continuous limits](continuous-limits.md). Configure targets, held inputs, initial uncertainty, varying rates and a duration. After a check use **Build policy**. Select the input paths and credible levels in **Setup → Inputs**. The generated two-level example requires two free controls. Its suggested numbers are starting values for editing. Confirm the prices, units, limits, ranges and deadline. The operating policy can cover the full duration or require an all-time certificate.

Each model condition controls one independent installed constant. Every choice can change several other constants, including those in different component instances. Unlisted controls use their installed values. A condition, a fixed input and a choice cannot override the same constant. A price or deadline edit can reuse an identical local set of solved trials. A different model, criterion, coverage requirement, starting range or physical setting requires new evidence. Verification always reruns the calculation.

For other domains choose **New decision table** or open **JSON** to import a plan. A grid can describe the measured or simulated outcomes of a machine configuration, queue, business decision, team allocation or research strategy. Specify each complete combination once. Use the same baseline, costing convention and limits for all choices.

```json
{
  "kind": "grid",
  "max_wait": 2,
  "probes": {"load": {"cost": 1, "delay": 2}},
  "problem": {
    "id": "Routing", "unit": "credits", "regret": 3,
    "axes": [{"name": "load", "levels": ["light", "heavy"], "observable": true}],
    "alternatives": ["single", "reserve"], "limits": ["late"],
    "rows": [
      {"at": [0], "values": {"single": [4, -3], "reserve": [18, -6]}},
      {"at": [1], "values": {"single": [4, 2], "reserve": [18, 0]}}
    ]
  }
}
```

Here the first entry is cost. Each remaining entry is actual value minus the permitted maximum. For minimum requirements reverse the subtraction. Zero passes. Use `null` for an unknown limit. A positive excess excludes the choice even if another limit is unknown. A cost must be present. The only fixed choice is reserve, with worst regret 14. A load reading guarantees a suitable choice for 3 credits including the wait.

### Data contract

- Use ASCII identifiers that start with a letter, followed by up to 63 letters, digits, dots, underscores or hyphens. Avoid reserved object keys. Monetary and time inputs use integral units. Choose the scale before entering the data. Each step of waiting costs one unit. A probe can have zero fee and zero delay. Omitting it removes access to the reading.
- The grid supports 1–8 axes with 2–8 levels each, 2–24 choices, 0–12 limits and up to 4,096 complete conditions. Index each level from zero in declaration order. The model route allows up to six axes, 12 choices, eight continuous targets and 128 trials. It caps the combined continuous work estimate at 28 million units.
- The optimizer stops if the full search exceeds 40,000 information states or 16 million counted comparisons. Plans are limited to 1 MiB and reviews to 2 MiB. A refused calculation carries no conclusion.
- Each condition stays fixed during the decision. Measurements are assumed truthful, identified by their requested name, and available within their declared delays. No probability distribution is needed. A changing condition, correlated measurement error, simultaneous requests, delayed physical actuation or changing costs require different modeling assumptions. [Measurement policies](measurement-policies.md) address bounded sensor errors and drift.

## How regret is computed

For a condition and a feasible choice, subtract the cost of the cheapest feasible choice in that same condition. Add the fees and delay charges for every reading used on its branch. The policy minimizes the largest such sum. It cannot see a condition index. A branch may choose only from the ordered readings already supplied.

The search stores a profile for each set of known coordinates. An immediate action must pass in every remaining condition. For each unread, permitted probe, group the remaining conditions by its answer. Give every child the same residual time, add the probe charge and take the largest child loss. The maximum changes only at a child breakpoint. Retain the least wait for each improvement. Equal results prefer less waiting, then an immediate choice, then identifier order. The replay checks the deadline and recomputes the maximum across all conditions.

| Evidence | What the reviewer can conclude |
| --- | --- |
| For review | A certified rule meets the cap even against cheaper options that may still pass. |
| Hold | Even the optimistic problem has no acceptable rule at the specified deadline. A feasible rule may still exceed the cap. |
| Unresolved | Optimistic and guaranteed results disagree about whether the cap can be met. Gather evidence or refine the model. |

For the lower bound the search admits possible choices, compares only against certified competitors and never credits a negative difference. For the upper bound it permits only certified choices and compares against every possible competitor. The gap collapses when every cell is settled. A missing bound may indicate that no rule exists.

## Run from an agent

Use the `systems:read` capability and `inspect_assembly`. The [skill](../../src/skills/choose-an-operating-policy/SKILL.md) explains pagination and the two separate interfaces for observations and audits.

```json
{"source":"drift","view":"structure","structure":{"choice":{"case":"sensors"}}}
```

The summary includes `expected` and the next allowed step. In the next request keep the source and case and add `expected`, `show` set to `next` and the history inside `choice`. Use the actual elapsed steps per reading. An out-of-order, late or unknown reading stops the decision. Never turn a hypothetical audit row into an observation. Selecting a cell for a separate `trial` returns the continuous input for that case. Reassess after any change in assumptions.

## Verify and compare

**Record** downloads the review, the editable plan, a case CSV, Pro evidence and local MLflow metrics. The review binds the installed source, plan, limits, outcomes, rule and replay. **Verify file** requires the matching revision and the original compact review file. Reproduction does not establish authorship, validate field reports or authorize a change.

The Pro bridge requires a resolved grid within Decision Lab's evaluation budget. Install a trusted copy of [Pro](https://github.com/mosnin/pro/tree/8c0cd0ef1dbfbb6a0184a6e262e752c521279e67/research) separately. Supply the review ID from the independent calculation, never from the file under review. Files carry model inputs and should stay within the approved boundary.

```sh
python3 -B scripts/verify-choice.py policy-pro.json --expected "$REVIEW_ID" --bin "$PRO_BIN"
python3 -B scripts/test-choice.py "$PRO_BIN"
lean -j1 -DwarningAsError=true kernels/adaptive/Choice.lean
npm exec -- vitest run tests/unit/choice.test.ts tests/unit/choice-oracle.test.ts
python3 -B connectors/mlflow/import_choice.py policy-metrics.json --check
```

- [Decision Lab](https://github.com/mosnin/pro/blob/8c0cd0ef1dbfbb6a0184a6e262e752c521279e67/research/decision-lab/src/decision.rs) validates the grid. [Frontier](https://github.com/mosnin/pro/blob/8c0cd0ef1dbfbb6a0184a6e262e752c521279e67/research/decision-lab/src/control.rs) independently prices the readings. The verifier compares the optimum and replays every Fabric1 path. Equally good trees may differ. The native tools check the decision on the supplied grid. Verify the underlying continuous study in Studio.
- The seeded [comparison](../../scripts/test-choice.py) checked 192 grids and 3,562 conditions with Pro releases 0.3.0 and 0.5.0. Both produced 84 ready and 108 held studies. In 44 of the held studies no feasible policy existed. Ten grids required at least one reading to find a feasible rule. Four changed exports were refused.
- The [exhaustive oracle](../../tests/unit/choice-oracle.test.ts) checks every integer deadline on 144 small grids and every completion of 96 more with missing evidence. [Lean 4](../../kernels/adaptive/Choice.lean) checks the eligibility bounds, hidden information, timing and branch decomposition under the stated assumptions. Neither verifies the continuous solver or hardware.
- The optional [MLflow connector](../../connectors/mlflow/README.md) validates numerical totals and stores the wait curve and groups by reading count in a local tracker. It omits names, history values and installation IDs. Treat measurements as sensitive.

## Research connections

[Golovin and Krause](https://arxiv.org/abs/1003.3967) distinguish average and worst-case costs of adaptive information gathering. Their greedy bounds require structural assumptions. Fabric1 enumerates bounded finite decisions and makes no diminishing-returns assumption. [Golovin, Krause and Ray](https://arxiv.org/abs/1010.3091) show how to reason about classes of hypotheses with noisy tests. A Fabric1 branch can stop once its remaining conditions admit a common satisfactory action. Its current observation model assumes exact answers.
