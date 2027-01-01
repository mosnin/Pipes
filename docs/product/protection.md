# Plan shared protection

[Three services sharing two drive systems](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=structure&from=primary&to=loss&cause=custom&protection=cooling) · [One price per cause](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&protection=unit) · [Agent procedure](../../src/skills/plan-protection/SKILL.md) · [Failure assumptions](causes.md)

A pair of installed drives feeds three services. The owner needs a combined measurement and a working readout for each cooling system. A shared supply fault can break the measurement even with separate wires. A control that helps several services costs its stated price once.

## Work through the decision

Open **Structure → Trace routes → Shared causes → Plan protection**. The three-service example supplies its own events and prices. An ordinary study starts at tolerance 1 with a unit cost per eligible event when the list fits. For more than 96 events, add a shortlist of controls.

| Service | Path | First failure cost | Must survive through |
| --- | --- | ---: | ---: |
| Combined measurement | primary → loss | 8 | 9 |
| Primary cooling | primary.motor.armature.loss → primary.cooling.loss | 5 | 9 |
| Reserve cooling | reserve.motor.armature.loss → reserve.cooling.loss | 4 | 9 |

1. Choose **Compare**. Splitting the supply costs 3, duplicating the reserve meter costs 2 and an independent cooling readout costs 2. The last control shields both cooling wires. This plan meets the three tolerances for 7. All three routes retain a path under the union of the listed losses.
2. Choose **Loss 2**. Even after other changes, the shared supply failure can remove wires 171 and 172. Every successful plan must address the event or at least one of those wires. The planner allocates 3 units to this loss. Across all recorded losses the charges add to 7. No eligible control is charged more than its price. Together with a feasible plan costing 7 this proves minimality.
3. Choose **Independent cooling readout → Exclude**. The cheapest feasible combination now costs 9. **Include** it again and require **Shield primary lead**. The best cost becomes 8. Required controls count in the baseline and the final price.
4. Release the requirement. Change the combined service tolerance to 8 and leave both local tolerances at 9. The best price drops to 5. A loss costing exactly the tolerance must still leave a path. Higher failure costs are better. Lower control prices are better.
5. Use **Before** and **After** on a route, switch to **Rings** or **Layers**, then expand a level. Paths are checked on resolved quantities at every depth. The displayed hierarchy groups wires for inspection. A single line can represent several installed wires.
6. Save the plan, keep its original system revision and load the file against the same boundary. Loading checks the source, replays the settings, recomputes the result and compares the entire record. An identifier detects changed content only when compared against a trusted copy. It does not identify the author.

## Choose assumptions deliberately

A duty describes two disjoint sets of installed quantities and a whole-number tolerance. Every loss combination costing at most that tolerance must leave **at least one** directed path from the first set to the second. The path may differ by combination. For two independent measurements that must both work, add two duties. A broad set might be satisfied by either measurement alone.

Loss cost is additive across events. An event can affect several wires. Several events can affect the same wire. A control can prevent an entire event everywhere in this boundary, shield particular wire ranks against all modeled events, or do both. The controls have their own one-time costs. Both cost scales are relative. A change never restores a wire omitted before the study. Excluding an event removes a failure assumption. Excluding a control takes an intervention off the table.

| Result | What to report |
| --- | --- |
| Optimal | A feasible selection and a matching lower bound. A baseline solution only needs required controls. |
| Bounded | The lower bound and the price of a feasible selection. A cheaper selection may exist. |
| Unknown | No verified selection yet. Retain the lower bound and limit reason. Raise the applicable limit or reduce the study. |
| Impossible | A listed loss still breaks a route with all available controls applied. Inspect the loss with no options. An already disconnected duty needs a design change. |

**Survives** is stronger than meeting one tolerance. A route remains after all supplied events together. The solver makes no claim about unlisted hazards, capacity, probability, delays, real hardware, control stability, service quality or permission to act. Use separate simulations, evidence and reviews for those decisions.

## Reproduce through MCP

Call `inspect_assembly` with `systems:read`. For the direct example, begin with this summary.

```json
{"source":"transfers","view":"structure","limit":4,"structure":{"focus":"primary","to":"loss","causes":{"mode":"definition"},"protection":{"tolerance":1}}}
```

- Copy the returned source digest into `structure.expected` before using event IDs, omitted wire ranks or a custom control list. Read IDs from the matching [cause study](causes.md). Use the same revision, boundary, direction and assumptions throughout.
- For the three-service case use the [exact settings](../../src/domain/studio/separation/twins.ts) with the pinned source. Supply `protection.also` for additional routes. A control has a name, cost, optional state and lists of events or wires. Omitting controls requests unit pricing. An explicit empty list permits no controls.
- Copy the summary study ID into `structure.expectedStudy` for each detail page. Start with `selection`, `duties` and `obstacles`. Use `coverage` with control, `crossing`, `events` or `options` with obstacle and `failures` or `survivor` with duty. Use the returned next offset at the top level. Drop the study pin and reprice after editing assumptions.
- Treat `fabric1.protection.v1` files as sensitive. Their 2 MiB cap includes applied settings and evidence. The static lab keeps the exercise local. A saved file grants no deployment permission.

## Method and checks

This is a bounded variant of a fortification problem. The outer search chooses controls. An inner search looks for an affordable loss that disconnects a required service. Each verified example records a set of crossing wires. A future feasible plan has to intervene on one of the events or crossings. An intervention alone may be insufficient. The search retests every duty before accepting a plan. It reuses known losses across branches and retains the floors of unfinished branches.

At most 12 duties, 96 controls, 192 custom events, 19,200 control assignments, 128 loss records, 8,192 graph probes and 4,096 branches per study. Graph size and work budgets can lower the effective limits. Each inner search is also bounded. A stop reason distinguishes the limits.

- Run `npx vitest run tests/unit/protection.test.ts tests/unit/protection-evidence.test.ts` for exhaustive small examples, early limits and replay.
- Run `python3 scripts/verify-protection.py` with NumPy and SciPy. The independent model shares binary control decisions across flow constraints for all affordable loss sets. The reference run checks 354 cases, 54 nested and 300 seeded, with 6,629 flow scenarios.
- Run `tests/e2e/protection.spec.ts` on the static lab. It checks pricing, editing, maps, exclusions, bounds and imports at four widths.
- Use Lean 4.37.1 from the repository root with the commands below. The proofs cover necessary intervention, infeasibility and lower bounds under the stated hypotheses. They assume correct route and loss definitions and do not verify the TypeScript implementation.

```sh
cd kernels/structure
out="$(mktemp -d)"
lean -DwarningAsError=true -o "$out/SharedCauses.olean" SharedCauses.lean
LEAN_PATH="$out" lean -DwarningAsError=true Protection.lean
```

The price argument draws on [fortification cuts](https://arxiv.org/abs/2111.13400) and [implicit hitting sets](https://arxiv.org/abs/1102.1472). It uses installed wire identities, simultaneous service requirements and explicit affordable failures.
