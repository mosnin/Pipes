# Design a dispatcher for late reports

[Peak evaluation demand](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=schedules&panel=reports) · [Press line](https://docs.admetos.si/pipes/lab#/studio?example=shifts&view=schedules) · [Agent instructions](../../src/skills/check-dispatch-delay/SKILL.md) · [Dispatch policies](turn-policies.md)

Two routing designs can each pass a test while requiring incompatible choices. Even a schedule that works for both can depend on information the dispatcher will receive too late. Use **Reporting delay** to find a single response rule for every tested outside request.

[Download four worked examples](https://docs.admetos.si/pipes/fabric1-reporting-examples.zip). Each example includes the solver input, the full review, a numeric record and a Lean file. The three feasible examples also include a witness. The fourth shows why delay can make the same schedule impossible.

## Try the fleet

1. Open **Peak evaluation demand**. Run **64 schedules**. The comparison covers two designs, 24 preparation runs and 128 simulated orders. Both designs pass 19 of the same 64 orders on the tested clock. The search keeps their intersection.
2. Under **Dispatch policy**, choose **Both designs** and **Reporting delay**. Leave turns 1 and 2 outside, with the dispatcher in control of turns 3, 4, 5 and 6. The four possible outside histories are AA, BA, AB and BB. A costs 3 units, B costs 5 and changing streams costs 2. These example units have no billing effect.
3. In **Report history**, select BA, then turn 2. At delay +0 the dispatcher sees B, and both BA and BB remain possible. On turn 3 it can use A as well. The selected order is BABABA. Its three A turns, three B turns and five changes cost 34.
4. Select **+4**. The first report arrives on turn 6. BA and BB now require different response sequences while the dispatcher has the same information. Each can succeed in isolation. With these four controlled turns there is no common policy. Inspect the conflict in **Study JSON** or check the impossibility claim in **Reporting proof**.
5. Open **Compare control, cost and delay**. Select turns 1, 4, 5 and 6 at +2. At the same level of control the worst cost drops to 28. That assignment still works without reports at cost 30. A dispatcher with complete advance knowledge could achieve 28. Keeping the extra two units covers that information gap.
6. Return to +0 and restore control of turns 3, 4, 5 and 6. Under **Prices and limits**, set a spend limit of 33, capacity 18, loads A = 1 and B = 2, and changeover load 1. The original assignment no longer fits. Try the proposed replacement. Reserve turns 1 and 2 to see why it disappears.

| Controlled turns | Cost bound | Last delay at that price | Outside histories |
| --- | ---: | --- | ---: |
| 3, 4, 5, 6 | 34 | +3 | 4 |
| 1, 3, 5, 6 | 28 | +0 | 4 |
| 1, 4, 5, 6 | 28 | +2 | 4 |
| 1, 4, 5, 6 | 30 | No reports needed | 4 |
| 1, 2, 3, 4, 5 | 22 | No reports needed | 2 |
| 1, 2, 3, 4, 5, 6 | 18 | No reports needed | 1 |

The table uses the default prices without extra limits. The last two rows restrict what an outside party can do. They require a different agreement with the requester. Set reservations before comparing prices. A fully controlled order still needs one successful execution, represented by one empty outside history.

## Read a result

- **Delay** counts extra turns. A choice on turn t becomes visible before the decision on turn t + 1 + delay. The dispatcher knows its own earlier actions. At the final distinct delay no report can arrive in time. A faster report may be buffered until the modeled delivery. Missing, reordered and independently varying reports need a separate timing model.
- **Worst cost** is the smallest ceiling a single policy can meet across all outside histories. **With foresight** lets the dispatcher know the entire outside history before choosing. **Delay cost vs +0** compares two causal policies with different report timing. A dash means a required bound does not exist. Zero is a valid price.
- **Control** selects a fixed set of dispatcher turns after the fixed start. Every other free turn can carry any stream. A reservation keeps a turn outside across all proposed assignments. A recommendation minimizes controlled turns first, then worst cost. Ties favor the longest guaranteed delay at that price, then the longest delay at any feasible price. Remaining ties use the original assignment order.
- **Compare control, cost and delay** retains a choice unless another one uses at most as much authority, costs at most as much and tolerates at least as much delay, with one strict gain. Ties using different turns remain visible. A row gives the price ceiling through that delay. At a shorter delay a new policy might be cheaper.
- The **capacity** calculation includes every turn and each change between adjacent streams, including a switch from the fixed start. It is cumulative across one order. Check simultaneous demands across installed copies in [shared pools](shared-pools.md). No outside probabilities or average utilization enter this bound.

A failed row identifies an outside history without a passing order (`empty_domain`), an outside history for which every passing order violates a limit (`resource_limit`), or a conflict between histories that share the same reports (`observation_conflict`). Each test explains one obstruction. Removing it can reveal another.

Unknown orders never enter a witness. When results are missing, the upper estimate for feasibility treats every unknown as passing. If only that estimate admits a policy, collect new evidence. The proof still refers only to the confirmed passing table. Inspect overlap with training cases, state checks, solver resolution and operating assumptions before using it as evidence.

## Reuse the result

**Controller JSON** exports an ordinary Fabric1 Studio model. **Open controller draft** opens a separate copy in States. A delayed dispatcher is a finite machine, so it can become a child of another system. Give each copy its own state, due reports and clock. Do not use the reviewer's outside row as a controller input.

- The model uses one normalized turn per free slot. Original event labels retain one-based turn numbers. Run the fixed start separately. A report such as `report_1_b` carries B from turn 1 when it becomes due. If no report is due, no report event fires.
- At each integer time read **Next command** after any report. A value of zero means no command. Values 1–4 select A–D in order. At the following half tick an outside turn uses an anonymous `tick_2`, for example. An owned turn uses its chosen event such as `issue_3_b`. Sample the output before that transition. The transition can immediately prepare the next command.
- **Sequence complete** rises on the final half tick. The included scenarios bind those outputs to the machine's state. Preserve the bindings, map incoming reports and retest the receiving clock when embedding the child. The component has no network connection or authorization to send a live command.
- Every history is replayed against the compiled state graph. During export each response is also checked on half-turn and quarter-turn steps, including command hold times and the completion edge. The file includes up to three example scenarios, including a worst case.

Several histories can reach the same state when they have identical future behavior. The compiler merges those futures and checks that a report state accepts every stream and a response state has a unique action. If the component exceeds the 64-state model budget, shorten the study. Controller export and evidence export are separate.

## Use a read-only agent

Record the comparison first. In the Admetos Studio profile call `pipes_inspect_experiment`. A direct Fabric1 client uses `inspect_experiment` with `systems:read`. Begin with one row.

```json
{
  "study": "<recorded study ID>",
  "view": "dispatch",
  "limit": 1,
  "dispatch": {
    "show": "reports",
    "both": true,
    "control": [3, 4, 5, 6],
    "reporting": {
      "output": "frontier",
      "delay": 0,
      "prices": [3, 5],
      "change": 2,
      "capacity": { "loads": [1, 2], "change": 1, "limit": 18 }
    }
  }
}
```

Follow `next` with a top-level `offset`. Use `assignments` to compare all permitted choices at one delay, `frontier` for cost ceilings and delay margins, `delays` for the selected assignment, `histories` for complete outside cases and `rules` for the chosen responses. Repeat a frontier choice with its exact `control` and `through` as the delay. Include `dispatch.outside` to preserve reservations. Do not combine reporting with a path, nested-service request or a different dispatch view.

Fetch `packet`, `proof`, `witness` or `system` only when needed. The last two require a confirmed policy. All replies keep the external action on hold. A recorded outcome, a supervisor's approval and a command grant are separate decisions.

For custom terms, use two to four streams, up to twelve total turns and at most 64 free orders. Set nonnegative integer prices and loads up to 1,000,000 each. Optional `budget` and `capacity.limit` are at most 23,000,000. Set `changes` from 0 to 11 to cap the number of switches. The API defaults to a unit price per stream and zero change cost. The UI shows an explicit example price list. Send that list to reproduce the screen.

### Save a reusable version with a short request

With only `systems:read`, request `reporting.output: "draft"`. The response returns a compact `draft` and a `receipt`. The receipt compares the source version, recorded study, complete schedule outcomes, reservations, control, delay, resource terms, selected policy and compiled controller. It grants no permissions.

When authorized to save a design, pass that exact `draft` as the arguments to `derive_assembly`. The service replays the recorded experiment, solves the reporting problem again, recompiles the controller and compares the review ID before saving. A changed price, reservation, delay or design needs another review. Repeating an unchanged request returns the same version. Simulate one of `receipt.exercises` with `path:"finished"` and `events:true` and verify the final reading and missed commands. Review the separate state checks on the source model before reuse. No project starts.

### Replay a saved file

Keep the same designs and reservations. Use **Check and restore** with a **Study JSON** file up to 512 KiB. The lab reads the saved controls and prices, recomputes the evidence from the current order results and compares the complete file before applying those settings. It also checks a recorded study ID when present. A match on an unsigned sample covers the reported outcomes and terms. A different physical model could produce the same observations. Keep the original system and scenario files for a full replay.

### Track comparisons privately

Use **Metrics JSON** for a smaller file. The [MLflow importer](../../connectors/mlflow/README.md#delayed-dispatch) independently computes the assignment and delay curves. Its local experiment distinguishes no passing order, resource failure and a need for information the agent cannot yet have. It stores cost only when feasible and verifies each numeric history on repeat import. The numeric file still contains sensitive aggregate outcomes. Keep it private.

Run the following with the connector requirements installed, using the path to that environment's interpreter.

```sh
MLFLOW_PYTHON=/path/to/venv/bin/python node scripts/verify-reporting-tracking.mjs
```

The [recorded comparison](review/reporting-tracking.json) covers 3,344 synthetic input tables and 57,727 assignment and delay cases. The independent reader found 829 covered inputs, 1,460 with a missing passing order, 874 with a limiting resource and 181 conflicts between indistinguishable observations. The 549 unresolved inputs are a subset of the blocked inputs. They would admit a response if every uncertain trial passed. No unconfirmed result contributed to an exported policy.

## Verify a decision independently

**Study JSON** records the outcome table, pricing, assignment, reservations, delay comparison, alternatives, histories, Systems Pro packet and any witness. Store the original study alongside it. A packet can contain private timing and resource data. Keep verification inside the authorized environment.

The browser uses backward intersection. A prefix of actions remains possible only if it has a continuation for every outside history still indistinguishable at that turn. The solver repeats this from the last observation back to the first and searches the distinct path costs for the smallest feasible ceiling. Equal-cost decisions use stable lexical order. Independent solvers may select different optimal words.

### Lean 4

Download **Reporting proof**. Review the embedded numbers against the study. Run the file with Lean 4.37.1 and its standard library.

```sh
lean -j1 -DwarningAsError=true Reporting.lean
```

The file reconstructs outside and owned choices from the passing bit table. It counts turns and switches including the fixed start. It proves that removing incompatible prefixes preserves every covering function of the report history. With a solution, `feasible` checks the emitted policy and `minimum` excludes any cheaper bound for that assignment. Otherwise `impossible` excludes coverage by any such function. Review the printed axioms. The file uses kernel reduction for the finite cases. The simulator, the physical model, the comparison across different assignments and actual service timing remain outside the theorem.

### Systems Pro

Build the simulator examples in a trusted checkout of [Systems Pro at 4eb3c2e](https://github.com/mosnin/pro/tree/4eb3c2e36cce139c995b851d9d2020fdd409e7e3/rust) with access to that repository. The exported JSON and Lean files work independently of this checkout. The examples below use Cargo's default target directory.

```sh
cd /path/to/pro/rust
cargo build --locked --release -p pro-simulator --example systems --example replay
export SYSTEMS_PRO_BIN="$PWD/target/release/examples"
cd /path/to/downloads
"$SYSTEMS_PRO_BIN/systems" bounds packet.json
"$SYSTEMS_PRO_BIN/systems" verify-bounds packet.json witness.json
```

Each `systems.bounds.v2` world carries the received symbols and its successful paths. A dash marks a tick without a symbol or decision. Resource columns are cost, switches and one count per stream. A shared capacity constrains a weighted sum of these columns. The Rust search checks the supplied paths. It cannot tell whether the source simulation omitted one. Keep the packet, witness and original study together. A stopped search is inconclusive.

To repeat the repository comparison after `npm ci`, run from Pipes with both examples available.

```sh
LEAN="$(command -v lean)" node scripts/verify-reporting.mjs
```

The check compares the TypeScript solver, a separate small-instance enumeration and the Rust search. It also tests altered witnesses, bounded searches and false Lean claims. The [solver review](review/reporting-delay.json) covers 21,776 cases and 93,162 outside histories. It includes 1,903 conflicts between histories with indistinguishable reports. Six exported systems passed their replay checks. Eight Lean claims checked and four changed claims failed. The [tracking comparison](review/reporting-tracking.json) checks 57,727 assignment and delay combinations across 3,344 studies against the separate Python importer.

The [full comparison](review/reporting-all-four.json) adds all 65,536 binary outcome tables on four turns. Each has 16 assignments and four reporting delays. The combined run covered 4,216,080 cases and 21,326,826 outside histories. TypeScript and Rust agreed on cost, perfect information cost and reason in every case. A separate enumeration also checked the two costs for 4,214,639 cases. It skips large branching problems. The check replayed both solvers' selected actions on every feasible case. Equal costs can admit different actions.

| Result | Cases |
| --- | ---: |
| Feasible minimum | 1,794,703 |
| Some outside history has no passing response | 1,578,887 |
| Reports cannot distinguish histories in time | 837,769 |
| Resource constraint prevents a policy | 4,721 |

In 485,176 feasible cases an implementable policy cost more than a policy with perfect information. The binary tables exhaust this particular four-turn test space. They provide no sampling estimate for a deployed system.

```sh
LEAN="$(command -v lean)" node scripts/verify-reporting.mjs --all-four
```

Omit `LEAN` to run only the numeric and state checks.
