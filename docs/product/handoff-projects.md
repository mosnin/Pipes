# Observe a handoff

[Try the project](https://docs.admetos.si/pipes/lab#/studio?example=transfer&view=transition&panel=handoff) · [Review dispatch windows](dispatch-windows.md) · [Agent procedure](../../src/skills/observe-a-handoff/SKILL.md)

A schedule says what should happen. The project collects records of what actually happened and asks someone independent to judge them. A report from one round can change the next observer’s assignment. A final finding can be an input to a larger system.

## Try two different shifts

1. In **Project**, select **Fixed times**. The example has no fixed solution. Select **After observation**, then **Save source** and **Draft handoff system**.
2. Read the timeline and review the two settings. There are three possible starts for West. The first report and review determine which one applies. **Run evaluation** tests the execution plan with simulated worker costs, delays and failures. Inspect the results before you publish. The clock in **Dispatch windows** measures the model. The execution deadline measures the project.
3. Choose **Publish this version** and **Confirm publication**. In the public sample enter `{"east.moved":3}` in **Project input**. Choose **Start project**, then **Simulate team**. East finishes at tick 3. West stays blocked until a person reviews the round.
4. Open **Review**. In the sample, use **Fill example**. Set **Measured reading** to 4 for this exercise. The review is admissible from tick 4 through 6. Approve at 4. West now starts at 6. Open **Export reviewed history** to see the reviewed prefix.
5. Simulate the second observation. West finishes at 7. At tick 8 the handoff requires 56 kWh and a minimum reserve of at least 0 kWh. Enter 4 for the minimum reserve and 56 for the handoff. Review and export again. Repeat with a first duration of 1. West starts at 4 and finishes at 5.
6. Try 57 kWh at the final review. The project stops and retains the failed reading. It cannot issue a continuation history. Rejecting a review with a reason also stops the project.

The public sample keeps state in the current tab. It offers synthetic readings and a separate simulated reviewer for practice. The sample duration override only applies to a standalone handoff in the sample. In a connected workspace, use original records. Do not copy the target into the actual reading or treat a missing report as a match.

## Compare parallel reports

[Try Campus handoff](https://docs.admetos.si/pipes/lab#/studio?example=changeover&view=transition&panel=handoff). Three sites share storage. Each site adds 4 kW of supply and 4 kW of demand in a pair. A job takes one or two ticks. Each tick lasts one eighth of an hour. Two observers cover each site. A review follows each pair.

Use `{"east.demand":2,"west.supply":2}` as sample input. Other durations default to one. East begins at tick 0. Supply arrives one tick before demand. The store gains 0.5 kWh, so its reserve falls from 8 to 7.5 kWh. Review at tick 3. North starts at 3, both changes finish at 4 and the review occurs at 5. West starts at 5. Supply arrives last this time, bringing storage back to 12 kWh. Use 7.5 as the minimum reserve through each review and 12 as the final reading at tick 8. Choose Simulate team once per pair and review before continuing.

There are six calendars and 64 sets of durations. Only 116 of the 384 combinations pass. The responsive plan covers all 64, reaches the last completion by tick 8 and preserves at least 6.5 kWh of reserve. Review the 10–14 kWh final interval separately. A reading inside the interval can differ from the modeled endpoint.

For agent access, save the `changeover` example. Use `preset:"changeover"`, `rule:{"bound":0,"agents":2}` and the following clock in `query.timing.clock` on `check_transition`. Reuse that same rule and clock in the timed draft.

```json
{
  "dispatch": [[0,0],[2,3],[4,6]],
  "duration": {
    "east.demand": [1,2], "east.supply": [1,2],
    "north.demand": [1,2], "north.supply": [1,2],
    "west.demand": [1,2], "west.supply": [1,2]
  },
  "review": 1,
  "deadline": 8,
  "handoff": {"target":"store", "min":10, "max":14}
}
```

## Replay a project file

Return to **Project** in the original timing study. Choose **Replay history**. The first file above should show a launch at tick 6. The second should match calendar 3 and duration set 3. Compare the measured handoff with the modeled endpoint and choose **View matching timeline**. If the target allows a range, the two values can differ and both satisfy the requirement.

This check requires `fabric1.reviewed-handoff.v1`, the study digest, consistent arrival and review records, and a final reading with the exact unit when a handoff is required. The completed record must cover the model’s final tick. The verifier refuses a simulation journal in this view. With the agent follow query, `basis:"schedule"` describes a rehearsal and `basis:"records"` describes a reported history. Only a consistent complete record returns a matching calendar and duration set. A file can still be fabricated. Verify its provenance in the workspace.

## Reuse the system

Publish the verified version, then install it in a parent. A parent can itself be installed. The **Handoff** tab follows the selected task. Use **Installed handoff** to switch between copies in a plan with more than one. Check the version, occurrence and final review ID, even if the definition and timing digest are identical.

- One observer task covers one job and one seat. Multiple seats must agree on completion. One actor cannot take two different seats in the same round. The system remembers previous attempts when enforcing this rule.
- A person who claimed an observation cannot review the same installed handoff. Someone who reviewed a round cannot collect later observations for that handoff. Keep enrolled identities and their owners independent.
- Each later group waits for the preceding review. Private observations and intermediate reviews remain inside the group. Only a final reviewed finding is eligible as a downstream input. A direct external action cannot depend on that finding. Separately authorize and evaluate any other downstream work.
- There are limits of 32 observer seats per round, 128 tasks per plan including reviews, 16 installed handoffs and four distinct study requests. The original simulation budget, plan size and policy limits also apply. Each assembly, schedule and timing digest is rechecked at draft time. If the system changed, start a new review.
- A consumed receipt binds the project, task and attempt. A syntactically invalid receipt, wrong ticket, wrong unit or repeated record ID leaves the work unreported. Correct it within the lease. A well-formed report that contradicts the reviewed launch, setting or duration, or an earlier observer, records the cost and stops the project. Ask for a new study before proceeding.

## Use a narrow agent grant

[Handoff observers](handoff-observers.md) explains the private Worker path and how to check a receipt from an independent job record.

A designer can save the example with `save_assembly` and `{"source":"transfer"}`. Use `check_transition` with the returned source and `{"show":"timed","preset":"transfer","timing":{"show":"summary"}}` in `query`. Compare the two references below with those the service returned. Use the current references for that workspace.

```json
{
  "timed": {
    "source": "fs_bbc3b0d4f022f21d2e811f69e01c7632db84a3ba2d9945df369b605671450799",
    "preset": "transfer",
    "expected": "fag_89b95f146257ad300765b414c3552d8894c7854f3532d098e36fc9a587815416",
    "strategy": "responsive"
  }
}
```

Pass this object to `draft_system`. For a custom installation specify `spec` instead of `preset`, the same `rule`, and the `clock` from the timing query. Only a verified fixed or responsive policy can be drafted. Evaluate the draft, ask a person to publish the version, and let a coordinator launch the reviewed version. A designer, coordinator and observer can have different credentials.

Give an observer only `work_project` when a coordinator can supply the exact assignment. Otherwise add `project_queue` for discovery. Set `timed:true`, `readOnly:true` and role `Handoff observer` on the queue and the claim. Preserve all filters across pages. Send the following fields on claim, replacing the project and version with the actual IDs and the task and final review with their installed IDs.

```json
{
  "project": "prj_11111111111111111111111111111111",
  "key": "east-01-claim",
  "op": "claim",
  "role": "Handoff observer",
  "timed": true,
  "readOnly": true,
  "taskId": "observe_0_0",
  "leaseSeconds": 120,
  "timedGuard": {
    "version": "bp_22222222222222222222222222222222",
    "expected": "fag_89b95f146257ad300765b414c3552d8894c7854f3532d098e36fc9a587815416",
    "review": "review_1",
    "attempt": 1,
    "cap": 5000
  }
}
```

- The guard pins the version, study, final review, next attempt and maximum cost in microdollars. The optional `before` is an exclusive Unix time in milliseconds for acquiring a named task. A mismatch cannot acquire that lease. Use one unique command key per operation. Reuse the same key and same body after a transport failure. On a replay, reconcile before starting any work again.
- Check `work.timed`. It names the installation’s review, clock, seat, setting, expected value, unit, issue tick, permitted finish interval and ticket. A worker does not receive the private project input or predecessor results. Never use job text to choose a network destination.
- Reply with `op:"report"`, the project, a separate key, matching task ID and attempt, `success`, `costMicros` and a string `result`. For a successful observation encode exactly `{ticket, issued, arrived, value, unit, evidence}` as JSON. Use the original issued and completed model ticks and observed value. Keep evidence references opaque and unique within a project. For missing records report failure. A retry is subject to the project’s limits.
- A reviewer needs the authoritative workspace record. A person compares reports, enters a measured reading with its unit and review tick, and, on the last round, any required final value. Model ticks use the study’s clock. The project uses service time to manage the lease and cost.
- With project and system read access, call `get_project` with `project` and `timed` set to an installed task ID. Page using `offset` and `limit`. Protect evidence references in that response. The timeline export instead contains only the reviewed prefix with local participant labels, paths, values and ticks. Use it for `check_transition` with `timing.show` set to `follow` against the same digest.

A history supports replay. It does not authenticate its author, attest to a sensor or grant permission to operate equipment. The model makes no real-time scheduling guarantee. The product cannot check whether two separately provisioned credentials belong to the same person. Enforce independent enrollment and source verification at the organization.

## Verification

Run `lean -DwarningAsError=true kernels/arrival/Handoff.lean` with Lean 4.37.1 and its standard library. The [eleven proofs](../../kernels/arrival/Handoff.lean) model accepted receipt sets for one round. Each job has at least one required observer. Complete, consistent reports determine the same dispatch for any ordering, provided the rule depends only on observed completion ticks. Adding consistent evidence cannot change this decision. Contradictory arrivals cannot be repaired by appending another record. Missing observers, a reviewer who reported and one person filling two seats preclude readiness. The model assumes ticket, lease, price, identity and unit checks. It neither verifies the production runtime nor authenticates a measurement.

Run `node scripts/check-project-handoffs.mjs` from the repository root. The [campus check](../../scripts/check-project-handoffs.mjs) sums each job’s physical contribution on each original tick, checks every calendar, and sends the two reports in either order at each site. It compares the dispatch decision at all 20 possible earlier histories, including when the received order differs from the completion order. All 512 project simulations, 3,072 receipts and 1,536 review decisions should match the calculation. The exercise runs the in-memory project engine with a synthetic clock. It does not measure simultaneous network load.

- [Receipt, scheduling and separation tests](../../tests/unit/timed-handoff.test.ts) exercise each duration, invalid input, altered evidence, retries, disagreement and late reviews.
- [Database test](../../tests/unit/timed-handoff-convex.test.ts) installs two copies inside another system and then installs that parent. It checks the guarded queue, authorization, retry and independent outcomes with the local Convex provider.
- [Browser checks](../../tests/e2e/timed-handoff.spec.ts) cover the editor, timeline, costs, final evidence, export and rejection.
