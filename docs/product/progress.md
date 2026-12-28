# Safe return policies for nested systems

[Try the line](https://docs.admetos.si/pipes/lab#/studio?example=line&view=states&panel=progress) · [See why research can stall](https://docs.admetos.si/pipes/lab#/studio?example=research&view=states&panel=progress) · [Operator guide](https://docs.admetos.si/pipes/progress) · [Agent procedure](../../src/skills/ensure-progress/SKILL.md)

A controller can block every dangerous command and still let operators repeat an unproductive step forever. In **System studio → States → Progress policy**, select a condition that should keep coming back. The result is a proposed policy on the original hierarchical machines, a checked obstruction, or a stated limit. A selected scenario tests the proposal at the model's sampling rate before the editor or agent can apply the shortcut.

When a controller can see only selected readings, [compare sensor policies](sensor-policy.md). Check whether it needs an extra signal or can use its own memory to return to the checkpoint.

For several independently recurring goals, [track a service cycle](cycles.md). This preserves the separate conditions and adds the memory needed to coordinate them.

To keep both gauge checks in the proposed policy, choose [required scenarios](requirements.md). A separate replay tests the result after design.

## Two cells, one transfer

[The example](../../src/domain/studio/examples/line.ts) mounts the same forming cell twice. Each owns a fixture and a ram. A limit switch and the arrival of a new blank are external events. A local handoff synchronizes ejection and reset, then the parent synchronizes both handoffs. One transfer moves four machines atomically. The cells have different motor ratings. The two holding requirements come from their shared definition.

There are 256 nominal combinations. The original model reaches 169 along 703 transitions. A repeated stroke can postpone work forever. Releasing a clamp mid-stroke violates a holding requirement. The checkpoint requires both fixtures to be empty. Both start loaded, so a transfer has to occur before the first visit. Each following feed clears the condition.

| Design | States reached | Transitions | New guards | First visit | Subsequent gap | Replay |
| --- | ---: | ---: | ---: | --- | --- | --- |
| Original | 169 | 703 | 0 | Unbounded | Unbounded | 14 missed expectations and one violation |
| Safety interlock | 49 | 127 | 6 | Unbounded | Unbounded | Passes the schedule, permits endless repetition |
| Keep optional steps | 49 | 99 | 4 | ≤11 events | ≤13 events | Both transfers, both gauges and both safeguards |
| Prioritize short returns | 36 | 61 | 6 | ≤9 events | ≤11 events | Two requested gauge checks blocked |

The four controls disable release in place and repeat stroke on each copy. They remove 70 distinct decisions from reachable states and retain the 28 external transitions available there. Numbers in the map refer to the original breadth-first search. The axis counts the longest remaining wait in events. Solid edges show one-rank descents. The selected reset is dashed. Inspect a state to see all choices including shortcuts and exclusions. The view limits large diagrams to actual states around the selection. Use the state index and paged inspection for the complete search.

The two-cycle replay schedules two release attempts while the right ram is moving. The selected policy fires 22 events and blocks both attempts. At a 100 ms controller period, numerical steps of 25 ms and 12.5 ms agree on 3,570 W peak demand and 7,536 J over eight seconds. Only clamp holding and the downstroke are modeled. The Pion capacity kernel separately reserves 60 W per clamp plus 1,600 and 1,850 W against a concurrent 4,000 W panel. Raise the first motor to 2,030 W and the reservation fits exactly. At 2,031 W the same events still pass but capacity fails by 1 W. See [resource semantics](../../kernels/resource/README.md).

## Meaning of a guarantee

- A **recur** rule means AG AF target on maximal paths. At every reachable state all continuations must encounter the condition, possibly immediately. Marked terminals remain there. A terminal outside the target loses. An unexpected deadlock is disallowed even if the last state meets the goal. A permanently true condition counts. Model a separate completion state and enforce an exit to distinguish fresh completions.
- The supervisor observes the full machine vector and may disable only controllable actions. Every enabled external action remains possible, including a synchronization with an external participant. If any action is available, at least one must remain. The scheduler chooses any action left enabled. The result assumes events continue while enabled. No individual action is fair. There is no wall-clock promise.
- The target may come from any positive rule. For a triggered response, its goal is deliberately required everywhere. The original response and every other requirement still undergo a recheck. For a positive rule other than recurrence, applying the policy records a new root recurrence requirement. Undeclared disturbances, partial observations and model mismatch require a new analysis.

## How to check a proposal

The [solver](../../src/domain/studio/progress.ts) implements a supervisory variant of a Büchi game. The fixed-point construction follows the attractor and repeated reachability treatment in Fijalkow et al., [Games on Graphs](https://arxiv.org/abs/2305.10546v2), chapter 1, sections 1.1 and 1.6. The action boundary and finite stops belong to Fabric1.

1. Start with the region outside every forbidden condition. A state can keep the next event inside a region if every available external transition stays in it, or, with no external events, some controllable transition stays in it. A marked terminal can stay.
2. Seed the current region with targets that can stay inside it. Give them rank zero. Add states that can force the next event into the growing set. Require a successor for a non-target. Reverse traversal assigns the largest compulsory successor rank plus one, or the first attainable rank plus one when the supervisor can choose.
3. Remove all other states. Repeat until stable. Each losing state records the pass that excluded it. Layer zero denotes an immediate violation. A target that will later be lost cannot be used to justify an infinite run.
4. At rank zero retain any move inside the winning region. Elsewhere keep only moves to a lower rank. The direct policy uses these ranks. The preserve policy tries other internal edges in source order. It accepts a detour when it cannot close a cycle outside the target, then recomputes longest paths. A completed scan yields an inclusion-maximal extension of that starting policy. Different orderings can trade different optional steps. There is no global minimum guard count or cycle-time claim.
5. Compress disabled events over the reachable source states, reassemble the candidate, then compare every retained vector, action, destination, external flag and terminal to the proposed relation. Recheck all rules and deadlocks. A conflict means this proposal failed that recheck. Other policies may exist. Never offer a save on a truncated search, failed recheck or inactive obligation.

The independent partition checker requires every winning non-target to have a descending continuation and every external move to be admissible. In the losing region either a compulsory event or every possible decision keeps the scheduler inside the losing set at a nonincreasing removal layer. Leaving a target must decrease the layer strictly. An indefinitely recurring run there would require infinitely many strict decreases of a natural number. An adverse trace illustrates just one play. The layer condition is the argument over all supervisors.

The state search retains [its finite limits](state-machines.md). The fixed-point budget charges 3V + 2E per pass, up to 24 million units. Detour checks can scan four million arcs before falling back to the verified subset. The response reports whether the detour search finished. The 256-guard and 64-term limits still apply. Limits on search, reassembly or checking yield unknown or limited. An impossible result requires a complete search and a verified partition.

## Agents and handoff

Use the five-tool `states` profile over direct MCP or the kit's Admetos bridge. A model ID and compact rule ID suffice. Keep the source unchanged for each query. The profile filters discovery. Credentials and server checks determine authority. The optional exercise adds a before and after replay with command expectations, forbidden states, timing, measurement limits, stock constraints and declared capacity. Without an exercise the policy check covers only the finite protocol.

```json
{"source":"line","view":"progress","rule":"pair","exercise":"two_pairs"}
```

The compact response from `check_states` distinguishes state policy status from `canApply`. The latter also accounts for a selected scenario. A passing check is separate from workspace write permission. The `bounds` fields report the first visit, largest subsequent gap, maximum distance from a retained state, and transition and guard counts. With terminal-only goals there is no next visit bound. Request `progress_trace`, `progress_events`, `progress_states` or `progress_controls` to diagnose specific states. These pages use the original search. Loop offsets are zero-based path steps.

```json
{"source":"line","patch":{"progress":{"rule":"pair","exercise":"two_pairs","preference":"preserve"}}}
```

Pass the reviewed patch by itself to `save_assembly`. It recompiles and checks the proposal. Use the original immutable system ID as source to retain parentage. A successful save creates an immutable version in the current workspace. The shortcut neither deploys a controller nor launches a project. Confirm the new version independently. A different version needs new evidence.

## Reproduction

Download **Proof JSON**. Treat the file as sensitive since it includes source, rule, ranks and removal layers, a selected trial if present, and a candidate only when applicable. The file is self-contained model evidence. Supply an independently saved source for identity checking. The reader verifies local proof obligations and reconstructs the candidate without the fixed-point solver. The preference label is descriptive. No signature authenticates the author. Browser Wasm and the fallback arithmetic yield the same integer receipt.

```sh
node scripts/check-progress.mjs line-progress.json source.json
node scripts/verify-progress.mjs
node scripts/verify-states.mjs /path/to/tla2tools.jar
lean kernels/progress/Progress.lean
npx vitest run tests/unit/system-studio-progress.test.ts tests/unit/cloud-mcp.test.ts
```

- [Exhaustive oracle](../../scripts/verify-progress.mjs) enumerates every absent, controlled or external assignment on nine ordered edges, with every choice of terminal among sinks and independent goal and unsafe sets. The 21,952 graphs give 1,404,928 cases and 17,576,000 policy assignments. Boolean reachability, stops and off-target cycles agree with both strategies on all 2,809,856 solutions. The checker inspects 8,429,568 traces and attempts single-edge restoration on the preserve strategy.
- [TLC 1.8.0 results](review/state-machines.json) reproduce an invariant and a recurrence failure on the original line, a recurrence failure under safety-only controls, and passing safety and recurrence under both policies. The independent temporal model uses an explicit tick for repeated self-moves and weak fairness of the disjunction of moves.
- [Nine Lean 4 results](../../kernels/progress/Progress.lean) establish closure, safety, bounded visits, recurrence, the next-visit bound, adversarial choice and the losing argument. Lean checks the mathematical implications of local witnesses. The parser, model fidelity, numerical code and TypeScript implementation still require separate verification.
