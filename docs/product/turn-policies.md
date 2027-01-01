# Design and test a dispatch policy

[Press line](https://docs.admetos.si/pipes/lab#/studio?example=shifts&view=schedules) · [Agent fleet](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=schedules) · [Agent skill](../../src/skills/design-turn-policy/SKILL.md) · [Verification data](review/dispatch.json)

A production team chooses which batches it can move. A customer can choose any request on the other turns. How much control does the team need, and will a response still finish while other systems run?

To run the tested policy as a team, see [Turn projects](turn-projects.md). The project records one order for independent human review.

When outside requests take time to arrive, [price and verify a dispatcher with delayed reports](reporting-delay.md). Compare the cost of taking more control with the cost of waiting for evidence.

## Choose who owns each decision

1. Run 16 schedules on the press line. Open **Dispatch policy**. Eight orders satisfy the physical limits and command expectations at both resolutions. Select the candidate with its service checks.
2. Inspect A on turn 1. A second A is too hot. The dispatcher can offer B. Select the rejected branch to find the failed measurements. The first turn is outside because both streams still have a response.
3. Compare the alternatives below. Reserve a turn to keep it outside the search. Press **Find minimum** to recompute with those reservations.
4. Use **Both designs** to require the same decisions to work on both columns of this study. Choose one design for a nested test.

| Dispatcher turns | Orders retained | Meaning |
| --- | ---: | --- |
| 1 | 0 | An outside actor can still force a failure |
| 1, 3 | 4 | Best minimum after reserving turn 2 |
| 2, 3 | 6 | Minimum with maximum coverage among the tied sizes |
| 2, 4 | 6 | Another assignment with the same score |
| 2, 3, 4 | 8 | Preserve every passing order |

The minimum is conditional on the recorded outcomes and fixed starting choices. A stream choice is visible after its turn. Seeing which stream a customer will choose later could change the answer. The solver never uses that information.

## Read the graph

A circle accepts any stream. A square is a dispatcher decision. The double ring ends a response. Prefixes share a state when the same set of continuations remains available. For the fleet candidate, 127 visited prefixes reduce to 7 states and 12 transitions. Follow a state to see a representative history. The list of passing orders can include inputs that a smaller policy must exclude.

The calculation works backward. A final pass contributes one order. A dispatcher keeps every child with a response. At an outside turn, one child with no response invalidates that prefix. Sum the allowed children everywhere else. Equivalently, take the union of all passing sublanguages closed under the outside choices. A refutation branches over every dispatcher choice, then needs just one adverse choice at an outside turn. One bad leaf usually cannot refute a strategy.

A missing trial, error or unstable comparison leaves an outcome unresolved. For both designs, a known failure of either excludes that order. Unresolved outcomes count only in an optimistic second calculation. Check overlap with training cases, the clocks and the underlying state rules. A strategy built from a study needs independent tests before use.

## Store or compose

**Open policy draft** creates a separate state machine with outputs for the number of continuations and completion. The machine accepts the unfixed suffix only. Its event labels retain absolute turn numbers. Use the supplied scenarios for the first and last admitted orders. Save a version or export JSON. Bind its outputs explicitly when inserting it in another assembly.

**Test inside the parent** creates a copy of the chosen design with a new child, normally `turn_policy`. Its `begin` request starts a single response. The first free turn can occur in the same tick. A scenario supplies both the choices and the original physical commands. Equal-time policy choices run first. This component observes the assigned batch sequence. It does not send commands to a device or enforce the mapping from stream labels to physical inputs.

- **Observe one order** replays a retained input. Order 5 on the press matches 21 original signals across 321 and 641 samples. It finishes on both clocks. The combined state search still exposes an execution that keeps moving the press without completing the response.
- **Preserve detours** protects every admitted policy move, every outside action, the observed commands, and all original behavior before and after the request. The optimizer may delay other controllable events while the response is active. It tries to keep extra paths when they cannot create a loop. This makes no global minimum-guard claim.
- **Direct progress** uses descending ranks. It can need more guards or exceed the model limits. A hold returns no coordinated draft. A failed attempt with one register does not exclude other memory designs.

Repeated states inside a protected walk can hide an infinite loop. The press needs at least two memory values given the current state representation. A wrapping transfer counter distinguishes the two visits. The search rebuilds the graph, verifies the passive counter, compiles guards and checks the resulting graph again. The clock and the selected order cannot appear as extra guard inputs. In the fleet, existing service memory is sufficient.

| Nested candidate | Retained orders | States after coordination | New guards | Worst event count |
| --- | ---: | ---: | ---: | ---: |
| Press, turns 2 and 3, preserve | 6 | 686 | 5 | 56 |
| Press, turns 2 and 3, direct | 6 | 686 | 174 | 40 |
| Press, turns 2 through 4, preserve | 8 | 882 | 7 | 56 |
| Fleet, all turns outside, preserve | 64 | 4,959 | 12 | 61 |

Counts include the request and the last turn. The guarantee concerns every maximal path in the reachable event graph. There is no obligation to initiate a request. Event counts give no elapsed-time bound. Replay evidence covers the recorded scripts only. A physical signal sampled on a particular schedule need not stay in bounds on other schedules.

For the six-order press, 12 timed replays and four named scenarios preserve 148,176 original signal samples and 596 attempts. The four named scripts still have unmet checks. For the fleet, 64 replays and seven named scenarios preserve 461,997 samples and 1,327 attempts. All six required scenarios pass. The optional reserve scenario still has unmet checks. The direct fleet plan exceeds an interlock limit. The fleet reference exceeds the combined search budget. The press reference cannot satisfy the retained decisions with the register tried.

## Reproduce the checks

Run `node scripts/verify-dispatch.mjs` from the repository root. The script independently enumerates subsets for 157,316 small outcome tables, tests 1,441,940 permission assignments and checks each emitted language against the union of closed subsets. It checks reduced state counts by counting distinct suffix languages. It also removes the waiting and accepting states from each coordinated graph, checks the remainder for cycles and computes the longest path from an accepted request. [The recorded run](review/dispatch.json) includes all ten attempts.

Download **Lean proof** and run `lean Dispatch.lean` with Lean 4.37.1. The file contains only numeric inputs and uses kernel reduction. It establishes the recommended minimum and coverage tie break, the optimistic optimum, the selected counts, and equivalence of the emitted transition table to the admitted orders with every outside choice enabled on reachable paths. It does not prove the simulation, physical model, provenance or parent integration. Check those separately.

For agents, use the [studio procedure](../../src/skills/design-turn-policy/SKILL.md). The read tool returns the exact arguments for a separate authorized draft save. An observational draft can retain unresolved rules. A coordinated hold omits the save request. No draft operation deploys a controller.

## Further reading

- [Games on Graphs](https://arxiv.org/abs/2305.10546), especially controllable predecessors and reachability strategies.
- [Daciuk, Mihov, Watson and Watson, Incremental Construction of Minimal Acyclic Finite-State Automata](https://aclanthology.org/J00-1002/), especially equivalence by right language. Fabric1 uses a bottom-up reduction on a complete, finite tree.
- [Schedule families](schedule-tests.md), [event memory](event-memory.md) and [required scenarios](requirements.md) explain the evidence behind a nested test.
