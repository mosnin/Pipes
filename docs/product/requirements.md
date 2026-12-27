# Design from required scenarios

[Compare two shifts](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west) · [Inspect a conflict](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress&required=handover,reserve) · [Find a starvation loop](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress&required=solo) · [Operator guide](https://docs.admetos.si/pipes/requirements) · [Agent procedure](../../src/skills/design-from-scenarios/SKILL.md)

A shared fleet completes another round of service in at most 19 events. Its controls pass all 15 state rules. On both shifts, half the scheduled commands fail. A limit on the length of a round cannot tell an operator whether a particular grant will be available on the next handover.

In **System studio → States → Progress policy**, choose a [recurring checkpoint](progress.md) or [service cycle](cycles.md). Select **Require commands** and choose one to eight distinct scenarios. Keep any separate scenario check for a fresh test. The design can use every represented machine state and the service register. A hidden shift name, command index or clock reading cannot influence a guard.

## The cost of keeping both shifts

[Two sites](../../src/domain/studio/examples/lab.ts) share two accelerators. Each shift attempts 18 commands. One starts in the east and one in the west. In **Command comparison**, compare the same order and preference with and without requirements. Select an attempt and inspect its state. A missing trigger counts as a missed command. Repeated failed attempts at one command count once.

| Order | Preference | Required shifts | First round | Next round | Longest individual gap | Guards | Reachable states | External transitions |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Grouped | Direct | Both | 26 | 28 | 35 | 8 | 107 | 136 |
| Interleaved | Direct | Both | 35 | 37 | 33 | 13 | 131 | 165 |
| Interleaved | Direct | East first | 17 | 19 | 19 | 10 | 37 | 43 |
| Grouped | Preserve | Both | 32 | 40 | 35 | 8 | 238 | 307 |
| Interleaved | Preserve | Both | 41 | 49 | 33 | 13 | 196 | 250 |

All bounds count events. All 36 commands succeed on the first design, up from 18 with replay alone. A team can be served early in one round and late in the next. Inspect `east.vision.served` for a 35-event gap despite the 28-event round bound. Interleaving improves the longest individual gap while increasing the duration of a full round. Requiring only the east-led shift changes the question.

On the press line, the direct policy can drop both optional gauge checks. Requiring `two_pairs` keeps them. The first matched transfer moves from 9 to 10 events and the next from 11 to 12. The replay now fires 22 commands and blocks two release attempts.

## How the constraints work

1. [Reconstruct the requested walk](../../src/domain/studio/scenario.ts) using the original sampling period, settings, numerical readings and follow-up rules. A requested refusal may withhold an enabled controlled action on this walk. No command can invent a missing transition, remove an existing block or disable an external event.
2. [Map each attempt](../../src/domain/studio/requirements.ts) to a source state and event on the complete graph. Require a fired controllable event to stay available, even when it was only observed, so later commands see the intended state. Record a requested refusal of an enabled control as a prohibition. Existing blocks and unavailable observations require no new guard. Reject a missing trigger or opposite instructions for the same state and event.
3. [Solve the recurrence game](../../src/domain/studio/progress.ts) on those constraints. At each nonterminal state all external and required transitions must enter the desired set. There must be at least one enabled, permitted successor in that set. Exclude prohibited transitions during both the fixed point and subsequent widening. Check every retained alternative under arbitrary scheduling. Marked terminal states must satisfy the endpoint rule.
4. [Check the projection and replay](../../src/domain/studio/progress-review.ts) on the candidate with the ordinary simulator. Compare attempt count, times, command IDs, events and outcomes. Reject missed commands, violated rules, negative stocks, unmet measurement or timing checks and demand beyond capacity. The desired walk alone provides no evidence that a controller works.
5. Keep a separately chosen `exercise` out of synthesis. Require its replay to pass too. Use **Review checks** and **Apply to draft** only after all gates pass. Keep the IDs and proof with the original source. Saving the controls does not commit future redesigns to the same scenarios.

The construction adapts the attractor argument in [Games on Graphs, chapter 1, lemma 1.5 and theorem 1.6](https://arxiv.org/abs/2305.10546v2). Here the supervisor chooses a nonempty set of enabled actions and an adversary picks one. Compulsory actions and prohibitions restrict the first choice. No individual action is assumed fair.

## Why a proposal can fail

- `handover` and `reserve` ask for opposite decisions on `east.grant_language` at S0. The physical state and all prior observations agree. A controller would need an explicit distinguishing input or a different requirement.
- `solo` asks for nine east batches. The same idle configurations recur. A scheduler can repeat the allowed sequence forever and starve other teams. This obstruction applies to the represented memory. A controller with additional history has a different state space. [Compare event counters](event-memory.md) to see which of those alternatives can admit the burst.
- A safe state policy can still exceed a limit in a numerical replay. Inspect the failing measurement or pool before changing a bound. An incomplete search is inconclusive. These checks neither actuate nor certify physical equipment.

## Evidence and reproduction

[All 60 fleet trials](review/required-scenarios.json) cover the 15 nonempty subsets of four scenarios, two orders and two preferences. Twenty proposals passed all 28 selected replays. Sixteen admitted starvation and 24 had opposite decisions. Of 52 additional replays outside the selected sets, 44 failed. The additional cases include deliberate conflicts. This is a synthetic challenge set with no estimate of production failure rates. The [pinned Pion kernel](../../kernels/resource/README.md) and Systems Pro agreed on 135 separate capacity checks including 63 expected holds.

The [independent oracle](../../scripts/verify-progress.mjs) used transitive closure, premature stops and cycles away from the checkpoint. It enumerated all five choices for each ordered edge on three states (absent, optional control, external, required control or prohibited control), every subset of sinks marked terminal and all goal and forbidden sets. Across [2,000,376 graphs and 128,024,064 cases](review/requirements-oracle.json), 653,972,032 policy assignments agreed with both synthesis strategies on the winning sets. It checked 256,048,128 solutions and 768,144,384 traces. This finite comparison does not test arbitrary graph sizes or the physical simulation.

[Seven Lean 4 results](../../kernels/progress/Requirements.lean) cover the one-step choice, conflicting obligations and finite walk replay. [TLC](review/state-machines.json) checks concrete temporal models including both shifts. The parser, physical assumptions, simulator and compilation of a policy still need independent review.

```sh
npx vitest run tests/unit/system-studio-requirements.test.ts
SYSTEMS_PRO=../systems-pro node scripts/verify-requirements.mjs
node scripts/verify-progress.mjs --requirements
node scripts/verify-states.mjs /path/to/tla2tools.jar
lean kernels/progress/Requirements.lean
node scripts/check-progress.mjs fleet-progress.json source.json handover,west
```

The [offline verifier](../../scripts/check-progress.mjs) accepts v1 and v2 proofs and reconstructs v3 requirements, witnesses, controls, service bounds and replays. Use an independent source and the ordered comma-separated IDs to check the intended contract. Inspect `canApply` separately. A valid proof can describe a losing design. Proofs contain model data and should stay in the authorized workspace.
