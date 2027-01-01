# Coordinate recurring service across nested systems

[Two-site fleet](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress) · [One shared lab](https://docs.admetos.si/pipes/lab#/studio?example=lab&view=states&panel=progress) · [Commands that miss their handover](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress&cycle=all) · [Operator guide](https://docs.admetos.si/pipes/cycles) · [Agent procedure](../../src/skills/coordinate-service/SKILL.md)

A lease broker can always give a device to one team and leave the other two waiting forever. Inspecting a single successful simulation cannot reveal that possibility. In **System studio → States → Progress policy**, choose **Service cycle** to ask whether the system can guarantee every selected condition repeatedly, even if the environment picks any allowed event.

To design a policy around commands on more than one shift, add [required scenarios](requirements.md). Compare the round bound and each team's gap separately.

## Two levels of service

The [lab and fleet](../../src/domain/studio/examples/lab.ts) reuse the same definitions across 21 system occurrences. Each team has a runner and a result log. A lease starts the runner. Its external score changes the runner and log together. A handback clears the log, releases the device and restores the same idle configuration.

A policy based on the idle state alone has eight subsets of three possible grants. An empty set stalls the lab. For every other subset the environment can keep picking the same grant forever. The repeated-service policy uses a small register to remember which team is due. It restricts six grant choices and leaves every external report and handback possible.

| Shared lab | First result by event | Longest gap in events | Cases in two simulated rounds |
| --- | ---: | ---: | ---: |
| Language | 2 | 9 | 16 |
| Vision | 5 | 9 | 10 |
| Planning | 8 | 9 | 6 |

The seven source configurations expand to 19 states with memory. Nine remain reachable with the controls. The two-round scenario fires 18 events and blocks two attempts to take another turn. The exclusive reservation of one accelerator at the lab boundary agrees with the lease model. The [Pion capacity check](../../kernels/resource/README.md) consumes the declared concurrency mode. It does not infer exclusivity from a schedule.

Now compose two identical labs. Even with perfect local rotation, one site can take every step. The original interleaving has 81 reachable states and eight failed recurrence properties. The parent can track a sequence of all six team obligations. Both orders below pass all 15 state rules, including both child cycles.

| Fleet outcome | Alternate sites | Group by site |
| --- | ---: | ---: |
| Reachable with memory, before controls | 446 | 262 |
| Reachable after controls | 72 | 108 |
| Additional guards | 8 | 8 |
| External transitions retained | 90 | 138 |
| First full round, events | 23 | 23 |
| Next full round, events | 31 | 31 |
| Longest gap for west language | 28 | 34 |
| Scheduled expectations missed | 0 | 9 |
| Eligible to apply with handover selected | Yes | No |

The alternate order allows a west grant before the east handback. The model uses two devices concurrently and processes 33 simulated cases. In the grouped order the first missed command is `west.grant_language`. Check **Edit order → Group by system** to reproduce it. **Interleave systems** alternates by the first path segment and preserves the current order within each group. It is an editing shortcut. A successful order has no claim of optimality.

## Semantics and proof boundary

The [turn register](../../src/domain/studio/rotation.ts) reduces a conjunction of Büchi objectives to [one recurring checkpoint](progress.md). The construction follows [Fijalkow et al., *Games on Graphs*, chapter 1, Fact 1.7](https://arxiv.org/abs/2305.10546). Fabric1 observes state predicates. It also handles terminal states and simultaneous satisfaction. The [pstack discussion of separating shared state](https://github.com/backnotprop/pstack/blob/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/principle-separate-before-serializing-shared-state/SKILL.md) informed the decision to keep local registers independent and place coordination at their common owner.

1. Each occurrence owns at most one register with 2 to 16 distinct positive rule IDs. References are relative to its scope. A goal uses the rule’s `when` predicate. A response trigger is not part of this new obligation. The original rule remains in force. A positive condition can hold continuously. To require fresh service use a completion state that must be exited.
2. Observe the initial state and the physical result of each local action, including parent actions that synchronize multiple participants. Every observer sees the same post-state. An unrelated event leaves this register unchanged. A tracker may only condition a block on a controlled action. It cannot supply a numerical parameter or participate in another predicate.
3. If all conditions hold, mark the round complete. At a terminal any missing condition fails the round. Otherwise consume the due condition if it holds. On the next local event after completion the first goal is due again. Service outside that order is allowed.
4. Before synthesizing guards, [forget just the proposed register](../../src/domain/studio/service-cycle.ts) and verify every reachable state against the source transition function. The initial vector, terminal flags, enabled actions, ownership, destinations and nested registers must agree. Solve the recurrence game on this product. Recompile guards and compare the exact retained graph. Check every original rule again. In particular, preserve each individual recurrence even when a child has no further local events.
5. Compute a separate longest wait for each recipient. Give every state meeting that predicate distance zero. Admit another state only after every retained successor has a finite distance. Its distance is one plus their maximum. **First** reads the initial distance. **Gap** takes the maximum over edges leaving a visit of one plus the destination distance. No outgoing edge at any visit means terminal. The timeline follows a maximizing successor at each step. A single round bound can hide unequal individual waits.
6. A scenario adds a separate gate for scheduled commands, safety violations, measurements, negative stocks, timing and declared capacity. Clear it explicitly to review only state rules. A passing model neither commissions a machine nor dispatches a live agent. An event bound assumes another enabled event occurs and says nothing about elapsed time.

The model assumes complete state observation and arbitrary choice among enabled actions. No scheduler fairness is assumed. **No guarantee** applies to the selected safety and recurrence objective. **Rule conflict** applies to a specific extracted policy. An incomplete search makes no universal claim. The finite check retains the existing work and graph limits. Additional observers consume machine, transition and predicate budgets.

## Agent protocol

Use `?profile=states`. With an authorized workspace grant call `check_states`. Page the summary for positive rules without `derived`. Supply a cycle to stage it, or a rule for an existing checkpoint. For detail pages repeat the source, preference and cycle without the exercise.

```json
{"source":"lab","view":"progress","cycle":["language.served","vision.served","planning.served"],"exercise":"two_rounds"}
```

| View | Detail |
| --- | --- |
| `progress_goals` | Turn, ID, visit states, first and return bounds, start of a longest gap |
| `progress_states` | Due goal, pulse, layer or rank, target and retained flag |
| `progress_events` | At a given state, each enabled choice with its ownership, decision and destination |
| `progress_trace` | Include a recipient ID for a longest gap. Include state 0 to trace from the start. |
| `progress_controls` | Candidate block predicates by event |

State numbers belong to the current search. Use the same cycle with `view: "state"` to read the machine vector. Save only a reviewed proposal with `canApply`, under write authority. Use an immutable source ID and the identical cycle, preference and exercise in the sole `patch.progress` field. The server recomputes the checks and writes a separate version. For that version use the returned checkpoint as `rule` and omit cycle. Start from the original to change orders.

## Reproduction

```sh
npx vitest run tests/unit/system-studio-cycle.test.ts
node scripts/verify-cycles.mjs
node scripts/verify-states.mjs /path/to/tla2tools.jar
lean kernels/progress/Cycles.lean
node scripts/check-progress.mjs fleet-progress.json source.json
```

- The [independent oracle](../../scripts/verify-cycles.mjs) solves the two-goal game directly on physical states. It intersects separate attraction conditions in a common safe region until stable. It enumerates every absent, external or controlled assignment to nine ordered pairs, terminal possibilities at sinks, safety masks and both overlapping goal masks. [Results](review/service-cycles.json) cover 11,239,424 cases and 22,478,848 policy checks. This is exhaustive for that three-state family.
- [TLC 1.8.0 results](review/state-machines.json) include the original lab, the same lab with only a tracker, the proposed controls, both fleet models and two terminal variants. TLC checks the emitted TLA+ specifications. It independently reproduces starvation and the repaired cases.
- [Twelve Lean 4 results](../../kernels/progress/Cycles.lean) cover the local reduction in both directions, marked termination, interleaving, freezing, an explicit frozen-pulse counterexample and the memoryless hub. They concern the mathematical model. They do not verify the TypeScript implementation.
- **Proof JSON** contains the model and may be sensitive. The [offline verifier](../../scripts/check-progress.mjs) checks the supplied partition, source projection, per-goal distances and any scenario. Version 2 adds service evidence. Version 1 still handles single checkpoints. Retain an independent source file to bind the check. A valid report of failure is still a valid report. Check `canApply` before relying on a candidate.
