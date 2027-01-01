# Event memory for bursts across nested systems

[Find an unavoidable repeat](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west,solo) · [Compare site policies](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=states&panel=progress&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror) · [Operator guide](https://docs.admetos.si/pipes/event-memory) · [Agent procedure](../../src/skills/bound-event-memory/SKILL.md)

The [two-site fleet](../../src/domain/studio/examples/lab.ts) reuses the same lab twice and the same team six times. The two shifts can share the devices. A third request runs nine consecutive batches on the east side. Requiring all 63 commands creates a possible starvation loop. To resolve it an operator needs a way to tell whether this is the first, second or third visit to a particular idle state.

Select **States → Progress policy → Compare counters**. Inspect the intervening events, choose **Try** and compare the event bounds and command replay. Choose **Custom counter** to change the observed actions, number of values or placement. Use **Review checks** before applying the draft. Preserve the original and run a different shift on the saved version.

## Minimum memory for a repeated state

In the grouped order, east finishes its first three batches. West is due. After events 9, 18 and 27 the original state is S45, including the same values on the registers inside both labs. No full round finishes between these visits. Every fired action on the required walk must stay possible.

If two visits have the same additional memory, the scheduler can repeat the intervening events forever. The three visits therefore require three distinct joint memory values. This argument assumes a fixed plant, service order and original observations. It covers any deterministic register updated on fired events. The argument does not assume fairness of an individual action.

| Count east language grants | Values at the three visits | First round | Next round | Individual gap | States reached |
| --- | --- | ---: | ---: | ---: | ---: |
| Repeat every three | 1, 2, 0 | 44 | 52 | 44 | 463 |
| Hold at three | 1, 2, 3 | 44 | 28 | 36 | 426 |

Each row prioritizes short returns and passes all three scenarios. The repeating counter attains the lower bound. The holding counter uses four values and admits fewer states after its final increment. These are different objectives. Bounds count events. A team may be served early in one round and late in another.

## Search and composition

1. The [planner](../../src/domain/studio/memory-plan.ts) reconstructs required walks on the original model and resets its visit groups at each checkpoint. It counts entries on fired actions, including self-moves. Passage of time, blocked commands, missed triggers and attempts on unavailable actions give no extra step. It reports a longest group of repeated visits as a lower bound.
2. The planner checks every repeated group in every selected walk. For each label, it tests the observed prefix counts modulo candidate sizes. For a holding counter, the penultimate visit must precede saturation. Separating the displayed visits alone can miss a second loop. One interleaved example visits the same state after events 3, 12 and 21. Holding the vision-grant count at two distinguishes those three visits and leaves a different pair indistinguishable.
3. If no single label works, the planner greedily covers intervals between adjacent visits with up to eight labels. A label scores once for each remaining interval containing it. It tests both overflow rules on the proposed set. If the labels correspond to the same action at each copy of a reusable child, [compare independent registers](../../src/domain/studio/compare-counters.ts) too. A failed suggestion or incomplete search cannot rule out other placements, labels, general automata or controller architectures.
4. Each definition may have one [counter](../../src/domain/studio/counter.ts) with 2 to 32 values. Each occurrence starts at zero. The [compiler](../../src/domain/studio/protocol.ts) resolves names before a parent consumes the child event. Two selected actions combined into one atomic transfer advance a common counter once. A counter can be observed in a guard on a controlled action. It cannot create an enabled action, change a scenario parameter, block an external event or declare a checkpoint reached.
5. Before synthesis, [drop the newly added registers](../../src/domain/studio/service-cycle.ts) on each reachable state and check the initial state, terminal status, all enabled labels, control authority and every original successor. Keep the previous counters and service history. Recompute the constrained recurrence game. Recompile the proposed blocks, verify the exact projected graph and replay the original schedules with ordinary controllers, capacity and measurement limits.
6. The controller sees all registers, including child counts. Separate storage alone does not implement independent distributed decision making. A hidden clock, a scenario ID or an unobservable distinction cannot resolve opposing requests at the same history.

The finite-memory product follows [Games on Graphs, section 1.8](https://arxiv.org/abs/2305.10546v2). The new choices concern which event observations to keep, where to place them, the memory lower bound for required walks and the independent checks on the resulting system.

## Learn from missed shifts

[Reproduce the trials](review/event-memory.json). For each of two service orders, two control preferences, four subsets of shifts containing the east burst, nine event choices and two overflow rules, the smaller counter failed. The 288 proposed sizes passed 576 requested replays. A separate depth-first traversal of the compiled graphs checked 2,016 round and individual wait results.

Three extra shifts used the same model and a different timing pattern. Of 288 proposals, 108 handled a tenth east batch, none handled twelve and none handled nine west batches. These additional cases can guide redesign. Keep them out of any later claim of independent validation.

[Peak evaluation demand](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=states&panel=progress&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror) adds all three cases to the original requirements. All six shifts now require 156 commands. The table fixes the interleaved order and prioritizes short returns.

| Location | Overflow | Possible joint values | First | Return | Team gap | Guards | States | Additional schedules passed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Shared | Repeat every four | 4 | 53 | 55 | 60 | 12 | 473 | 35/64 |
| Shared | Hold at four | 5 | 53 | 37 | 45 | 12 | 398 | 35/64 |
| Each lab | Repeat every four | 16 | 53 | 55 | 55 | 35 | 983 | 19/64 |
| Each lab | Hold at four | 25 | 53 | 19 | 24 | 22 | 850 | 19/64 |

[Give each lab its own count](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=states&panel=progress&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror&counter=grant_language,saturate,5,lab) to inspect the last row. A count is incremented by a language grant in that lab. The complete product has 2,090,188,800 nominal combinations. A reachable-state exploration examines 5,960 before the new guards and 850 after them.

The second challenge used every assignment of six serial batches to two sites. Each site followed its local order. Of 1,024 candidate and schedule pairs, 794 passed. [Grouped teams with optional actions preserved](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=states&panel=progress&cycle=all&preference=preserve&required=handover,west,solo,ten,twelve,mirror&counter=east.grant_language~west.grant_language,saturate,5) and a shared count held at four passed all 64 additional schedules. Its next round bound is 37 events with six guards. The same 37-event bound with interleaving and short returns covered only 35 schedules. These synthetic measurements provide no production acceptance rate or equipment assurance.

## Reproduction and verification

```sh
npx vitest run tests/unit/system-studio-counter.test.ts
node scripts/verify-memory.mjs
node scripts/verify-states.mjs /path/to/tla2tools.jar
lean kernels/progress/Memory.lean
node scripts/check-progress.mjs fleet-progress.json source.json handover,west,solo,ten,twelve,mirror grant_language,saturate,5,lab
```

- [Eight Lean 4 results](../../kernels/progress/Memory.lean) cover the update laws, projection, unrelated events, injection into the available values, strict descent and lower bound. They assume a valid rank on required off-target stretches.
- [TLC 1.8.0](review/state-machines.json) compares 26 concrete models including the two-site alternatives, a five-counter press transfer and earlier unsafe designs. [State export](../../src/domain/studio/state-export.ts) includes Mermaid and executable TLA+.
- The [v4 verifier](../../scripts/check-progress.mjs) reconstructs the original model, optional service register, event memory, required walks, partition, exact controls, service bounds and scenario checks. Bind the ordered IDs and the intended counter separately. For a shared count use `east.grant_language+west.grant_language,saturate,5`. A valid proof of impossibility still has `canApply` false. Keep proofs private because they contain model data.
- For agents use the `states` profile, `check_states` view `progress_memory`, then `progress` with the exact proposed `counter`. The first page includes at most four reviewed alternatives. Later pages carry only the visits. For separate registers the `order` field identifies each component of the count vector. The only write here is a versioned draft through `save_assembly` with explicit authorization.

## Test the accepted controllers

[Schedule comparison](schedule-tests.md) repeats the 64 serial orders, explains the first blocked command, checks each first-turn partition at two resolutions and measures four ways to retain a failing order as a requirement. [Open the comparison](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=schedules).
