# Choose the signals a controller needs

[Carrier sorter](https://docs.admetos.si/pipes/lab#/studio?example=sorter&view=watch) · [Service carousel](https://docs.admetos.si/pipes/lab#/studio?example=carousel&view=watch) · [Agent skill](../../src/skills/choose-readings/SKILL.md) · [Offline tool](../../integrations/fabric1/watch.mjs)

A carrier passes through two identical optical readers inside a station. One reader tells north from south. The other tells west from east. Both clear when the belt advances. Can a dispatcher send every carrier to its destination without reading the drive's internal register?

## Try the sorter

1. In **System studio → States → Sensor policy**, leave **Bay clears again** as the checkpoint. Nothing is selected. Choose **Explain failure**.
2. Follow the refuting report `#tick`, then the acknowledgement `advance`. The lamps are clear. Four machine states remain possible. Each state needs a different route. There is no common command and waiting cannot move the belt.
3. Return to **Readings**. With the sample prices the minimum costs four. Choose **Use minimum**. The policy uses the two early lamp readings. The drive register remains private.
4. In **Replay** choose the anonymous tick with both readings equal to `first`. Acknowledge `advance` with both lamps empty. The controller remembers the two earlier values and selects `route_nw`. Try the other three combinations.
5. Open **Review**. The independent replay of this controller visits nine concrete machine and memory pairs and checks twelve transitions. Every reachable point is at most two events away from a clear bay. The bay starts clear, so a new arrival, a belt advance and routing take three transitions from clear to clear.
6. In **Readings** change the cost of the drive register to one. The cheapest plan now uses the register. A lower price makes a different plan attractive. A separate owner decides whether that observation is appropriate.

| Signals | Illustrative cost | Result under the clocked model |
| --- | ---: | --- |
| No optional readings | 0 | The required route remains ambiguous. |
| One lamp | 2 | Two destinations remain possible. |
| Two lamps | 4 | Four distinct histories are enough. |
| Three named arrivals | 6 | The fourth is the only anonymous arrival left. |
| Internal drive register | 9 | One sensor identifies the destination at the decision. |

These are integer comparison units. They are not prices from a supplier or measurements of a deployed system.

## Decide which information may cross a boundary

- **Fixed** readings are mandatory and treated as already available. The sum covers optional readings only.
- **Optional** readings have an integer cost from zero to one million. Choose at most ten. A check mark includes a signal in the current selection. Setting it to optional keeps it eligible for search.
- **Off** readings are unavailable. Use this for disallowed or unavailable data. Confirm the field paths and event direction for the actual installation. The initial comparison nominates up to ten readings with example costs. It cannot determine a physical sensor, license price or data processing basis.
- **State** exposes a field at an installed path after each event. Two instances of a shared definition have independent fields. **Outside event** names one external action. A previously hidden outside action then has its own observation, distinct from the remaining ticks.

The [search](../../src/domain/studio/watch/price.ts) checks selections by total optional cost, breaking ties by number of readings and then by mask. It inspects ties until it reaches a more expensive set or a limit. In the sorter it checks 22 of 128 sets, including every set of cost four or less. No assumption about the efficacy of an untested cheaper system is needed.

**Minimum** means every cheaper eligible set failed. **Feasible** leaves a lower-cost candidate unresolved. **Impossible** rules out all nominated sets under the observation contract. **Unknown** means a limit prevented a verdict. A tie count is complete only when `tiesComplete` is true. A known minimum can coexist with incomplete ties. The selected controller is checked separately.

## Check what the dispatcher can know

Each plant starts in the model's initial state. At each step the controller can issue one local command that is immediately enabled in **every** possible active state. It may wait instead if every active state can advance on an outside event. Every enabled outside event stays eligible, even when a command was chosen. The environment may preempt a command forever. There is no fairness or statistical assumption.

Every transition generates one ordered report. Acknowledgements identify their command. An outside transition reports its selected ID or `#tick`. The report contains the selected fields in the order listed in `view.fields`. Terminal paths must meet the checkpoint and remain there. `#done` records completion. Unfinished deadlocks and forbidden states lose. An input that may be lost, reordered, duplicated or mismeasured needs its own machine and failure assumptions. **Silence is not a tick.** A private step in [interface comparison](interfaces.md) can be silent. Align contracts before using these two checks together.

Any positive machine rule can supply the checkpoint. The controller requires that condition to recur everywhere, including before a response trigger. This is stronger than merely reaching it once. A permanently true condition counts. To require fresh deliveries, include a state that clears or acknowledges each delivery and impose a return condition. Check other requirements independently, along with [timing](timing.md), [progress](progress.md) and physical [operating limits](operating-limits.md).

## Why memory matters

In the service carousel the loader can place an item at the left pocket, service port or right pocket. A pulse swaps the port and one pocket. No sensor identifies the loaded pocket. The set of possible locations stays the same. Repeating either command forever leaves one pocket untouched. Try **Replay**. The checked controller changes commands while the location remains unknown. It tracks which executions still owe a visit. The three hidden paths need not visit the port on the same turn.

The [arena](../../src/domain/studio/watch/arena.ts) holds a set of possible states and a subset still awaiting a checkpoint. For each eligible command it partitions all concrete outcomes by what the dispatcher receives. It carries forward only outstanding paths that still miss the condition. When the outstanding set is empty, the next transition starts a fresh round with every possible path.

The [solver](../../src/domain/studio/watch/solve.ts) looks for a strategy that clears the outstanding set infinitely often. It computes the least set that can force a clear inside a candidate region, discards positions outside that set and repeats until stable. Outside a clear, all replies to the selected command must descend in rank. On a loss, each common command has a refuting reply that stays in the losing region. A cleared round strictly reduces the loss index of such a reply. A locally checked partition covers both successes and failures.

The [independent replay](../../src/domain/studio/watch/policy.ts) uses only the controller table and original finite machine. It verifies command availability, all preemptions and readouts. It checks that removing checkpoint positions leaves no cycle or bad stop. The longest remaining distance gives **events off target**, measured from any reachable position. Distances are counts of events, with no conversion to physical time. The strategy satisfies the contract, without a claim that it minimizes memory or latency.

## Exchange a review and replay a log

**Export review** binds the original system, selected checkpoint, prices, observations, tested sets, verdict and controller reference. **Check file** reruns the calculation against the open system. A changed plan, even one producing the same controller, requires a new review. **Export controller** gives only the selected observation contract and the public decision table. It omits internal possibilities, costs and losing alternatives. Review event and field names before sharing either file.

Use **Export numbered log** for the offline kit. From the unpacked agent kit with Node 22 or later, run the following. Obtain the `fwd_` reference through an independent trusted review channel.

```sh
node watch.mjs controller.json "$REVIEWED_DEVICE" < readings.jsonl
```

For example, the first two observed events for the reviewed northwest route are

```jsonl
{"step":1,"event":"#tick","values":["first","first"]}
{"step":2,"event":"advance","values":["empty","empty"]}
```

The runner checks the table and consecutive numbers. The first mismatch closes the replay without producing a further command. Accepted input is a prefix. Confirm the final sequence number independently to detect a missing suffix. The studio's **Export readings** writes a plain JSON array for interactive replay. It has no sequence numbers. Neither a successful replay nor the content reference gives permission to operate a machine.

## Agent access

With a read grant, use `simulate_assembly`. On Admetos discover the corresponding `pipes_` name first.

```json
{"source":"sorter","watch":{}}
```

Read `plan` and `pricing.selected.mask`. Replace the plan mask and request a fresh summary. Keep the exact source, plan and returned `expected` inside subsequent watch requests. Use `show` equal to `trials`, `positions`, `commands`, `branches`, `path`, `states`, `policy`, `follow` or `controller`. To start from another machine use `targets` and `sensors`. List pages use outer `offset` and `limit`. Indices in the API start at zero. The UI labels positions and memory from one. Never feed reviewer state vectors to a controller that was approved for limited observations.

## Limits and verification

- A complete source search is required. Each information game is bounded by 16,000 memory positions, 64,000 command choices, 180,000 outcomes and 280,000 state memberships. The [work budgets](../../src/domain/studio/watch/plant.ts) also cover game construction, solving and independent replay. Pricing stops at 256 candidate sets or its work limit. A single plan supports at most 32 fixed state fields, 64 fixed outside events and ten optional readings.
- Studio and MCP replay accept up to 512 reports. Single-call controller export uses up to 64 KiB. The offline tool accepts a table up to 32 MiB and one report per line up to 64 KiB. Keep the two file types separate.
- [Games with imperfect information](https://arxiv.org/abs/0706.2619) explains observation strategies. [How to win when belief fails](https://arxiv.org/abs/1107.2141) illustrates the limits of a current state estimate. The model here is deterministic in its controller decisions and adversarial in outside choices. It makes no almost-sure or noisy-sensor claim.
- The [Lean 4 statements](../../kernels/watch/Progress.lean) prove return bounds and recurrence for streams satisfying the stated rank and obligation updates. They also show that a stream of refuting replies cannot keep clearing. They leave the implementation, instrumentation and input assumptions to separate review.
- Run `node scripts/sample-watch.mjs | python3 -B scripts/challenge-watch.py`. Independent set equations agreed on 106,848 checks of 35,616 finite plants. The [built-in example comparison](../../scripts/compare-watch.mjs) covered 43 objectives in 14 systems, with all fully observed results matching the separate progress solver. The [offline exercise](../../scripts/benchmark-watch.mjs) streams 120,000 synthetic reports, checks the first bad step in another run and performs no remote operation.
