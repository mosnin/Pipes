# Coordinating systems

The state model answers questions about order, synchronization, failures, recovery and progress. The solver measures quantities over time. Treat each result as conditional on its assumptions. A successful search establishes a property of the finite model only. Equipment, operators and production agents may behave differently.

[Compare interfaces](interfaces.md) before substituting a nested machine. Replay a hidden input refusal, inspect a reduced public model and check the containing systems before editing one installation.

## Two ways to try it

| Model | Failure | Result |
| --- | --- | --- |
| [Electric drive](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=states) | Charging and restarting after an overheat before recovery | Six combinations reachable out of twelve. Five after applying the proposed start interlock. The original controller fails two of four rules. All four hold after rechecking. |
| [Research](https://docs.admetos.si/pipes/lab#/studio?example=research&view=states) | Either reviewer can send work back indefinitely | Ten combinations reachable out of sixteen. Every state has a route to joint publication. A possible infinite loop defeats the stronger requirement that all paths finish. |

Each point has its own state number within one assembly. Even when two axes cannot identify points uniquely, the viewer preserves distinct combinations. A local view of a large graph limits drawing work. Search coverage is reported separately. Use the event list to branch from a trace or choose a point for a shortest path.

## Contracts

Each definition may have one `protocol`. The [schema](../../src/domain/studio/format.ts) validates the data and the [compiler](../../src/domain/studio/protocol.ts) resolves instance paths, names and policies. Reusing a definition gives each occurrence fresh state. The initial combination contains each machine's initial state. A coordinator may have no states and combine its children's events.

- Each transition is deterministic for one source and event. Different enabled events are alternatives. An event can have several source states. Use a consistent external policy.
- Conditions are conjunctions of equality or inequality tests relative to the declaring instance. A guard observes the state before the move. A joint event consumes participant events and tests all guards together. Participants move atomically. Other events interleave. Forward one event through each boundary to synchronize across distant subsystems.
- Declared guards and synchronizations restrict which environmental events are physically possible in this abstraction. Review them critically. An enabled joint event is external if any participant is external. An interlock may only disable a controlled event.
- A stop is intentional only when all machines are terminal. An unmarked sink is a deadlock. Local unreachable modes, inactive triggers, partial searches and failed checks have different meanings.
- The [checker](../../src/domain/studio/states.ts) explores from the initial combination in breadth first order. The vector count, storage, transition count and total work have independent bounds. Its default maximum is 24,000 combinations. A partial search can exhibit a violation or a concrete reachable goal. Universal results require completion.

| Rule | Meaning | Evidence |
| --- | --- | --- |
| forbid | No reachable combination matches the condition | A shortest path to a violation |
| reach | Some path from the initial combination reaches the goal | A shortest path to the goal |
| recover | Every reachable combination has some route to the goal, including zero steps | A route to a state from which the goal is impossible |
| recur | Every maximal path from every state must visit the condition now or later. A marked terminal must meet it. | A reachable stop or an indefinitely repeatable cycle outside the condition. See [return policies](progress.md). |
| eventually | All maximal paths from the initial combination reach the goal. With a trigger the obligation begins every time it holds. A goal in the same state qualifies. | A prefix followed by a finite stop or a cycle outside the goal. An unreachable trigger is inactive. |

Recovery uses the least fixed point of existential predecessors starting with the goal. Progress requires all successors to belong to the growing set and at least one successor for a point outside the goal. A possible exit from a loop never forces the model to take it. No individual event gets priority or fairness by default.

## Interlock synthesis

Start with forbidden combinations and unexpected stops. Repeatedly exclude any state with an external move into that set, or with no way to continue outside it unless terminal. If the initial state survives, retain every transition between reachable surviving states. For each decision into the excluded set, simplify the blocking condition only if it still permits every retained move with that event. Reassemble the proposed draft and check all rules again. This is a safety and deadlock objective. Progress and reachability can still fail.

[The independent oracle](../../tests/unit/system-studio-states.test.ts) enumerates all 729 assignments of absent, controlled or external to six edges. For each assignment it enumerates all 64 subsets of decisions. It compares feasibility and the entire union of reachable transitions under safe policies. This is a finite regression experiment.

## Independent replay

[The generator](../../src/domain/studio/state-export.ts) translates the compiled relation directly to TLA+. It emits only numeric positions, generated expressions and validated names in comments. It does not read the breadth first results. TLC still shares the compiler and the modeling assumptions. Its independent exploration tests the translation and graph algorithms.

1. From States, select Export. Download the module and configurations. The safety configuration checks invariant violations and deadlocks. The progress configuration checks temporal obligations. Fabric1 evaluates reachability, recovery and trigger coverage separately.
2. With a JDK, obtain the official [TLA+ tools 1.8.0](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0). Run the commands below in a private working directory. TLC can write traces, including system identifiers.
3. To reproduce [the checked examples](review/state-machines.json) from the checkout, run `node scripts/verify-states.mjs /absolute/path/to/tla2tools.jar`. The script checks the pinned artifact digest and runs ten examples in temporary directories. It checks the drive counterexample step by step, corrected drive, research loop, multiple source cases, one-state livelock, deadlock and four versions of the paired press line.

```sh
java -cp tla2tools.jar tlc2.TLC -config FabricSystem.cfg FabricSystem
java -cp tla2tools.jar tlc2.TLC -config Progress.cfg FabricSystem
```

Explicit self transitions flip a bit so a real event remains observable even when no mode changes. Weak fairness of the disjunction of moves excludes an artificial infinite pause when work is possible. It does not force any particular event. Intentional terminal states can remain still. TLC may report more states because of the bit. A temporal check can pass vacuously for an unreachable trigger. Fabric1 surfaces that separately.

## Agent boundary

Use the [state checking skill](../../src/skills/check-system-states/SKILL.md). The scoped studio profile exposes `check_states` as a workspace read. Summaries are paged and prioritize failures. Ask for one trace or the enabled moves at one state. The server recomputes proposals on the supplied version. A shortcut patch with `interlock` set to true is accepted only after a complete successful recheck. Only an explicit `save_assembly` with write authority persists an edited version. No running controller changes.

## References

- [Leslie Lamport, The Temporal Logic of Actions](https://lamport.azurewebsites.net/pubs/lamport-actions.pdf), especially sections 5.1 and 5.3 on stuttering and fairness.
- [Ramadge and Wonham, Supervisory Control of a Class of Discrete Event Processes](https://doi.org/10.1137/0325013) for the distinction between controlled and uncontrolled events.
- [pstack statechart practice](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7/skills/statechart) motivated executable checks and concrete counterexamples.

## Nested service memory

A definition can declare one `protocol.rotation` with an ID and 2 to 16 positive rule IDs relative to the occurrence. Each copy keeps independent phase memory. The passive register participates in local transitions and synchronized handoffs. It can condition a controlled block. It cannot alter source eligibility, positive predicates, external events or numerical parameters. See [service cycles](cycles.md) for the semantics, nested replay, read-only agent calls and proofs.
