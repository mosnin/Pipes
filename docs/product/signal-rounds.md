# Run a signal round

[Try a round](https://docs.admetos.si/pipes/lab#/studio?example=shifting&view=signals&panel=round) · [Read the policy](signal-planning.md) · [Agent skill](../../src/skills/confirm-signal-round/SKILL.md) · [Dedicated Workers](signal-passes.md) · [Bounded Node client](../../integrations/fabric1/README.md)

A regional service has two local desks. Both respond to the same two readings. Remote and mobile capacity were fixed before the shift. A round records the readings once, confirms four modeled rates and sends one reviewed cost to the parent system. It creates no equipment command, financial transfer or permission to act.

```mermaid
flowchart LR
  subgraph allocation["One allocation"]
    Zone["Time zone"] --> East
    Zone --> West
    Priority --> East
    Priority --> West
    East --> Check["Human review"]
    West --> Check
    Remote["Fixed remote rate"] --> Check
    Mobile["Fixed mobile rate"] --> Check
  end
  Check -->|approved summary| Parent["Parent system"]
```

## Reproduce one decision

1. In Studio choose **Checks**, **Signals**, **Project**. The default example uses both signals. The half-hour horizon includes a quarter-hour hold. Save the source in this workspace. If you edited the plan, keep the tested change first.
2. Choose **Draft signal system**. The seven tasks include an independent human review. In **Signals**, switch the category combination from `0 · 0` to `1 · 0`. The two local decisions change. The two fixed rates stay the same. The selector only explores the plan.
3. Run the evaluation. Check the target, lower bound, expired readings, minimum review slack, budget and candidate. A person must decide whether to publish. A passing evaluation is evidence about scheduling under the model.
4. In the public lab, put `{"shift":1,"priority":0}` in **Project input** and start a project. **Simulate team** fills the assignments with synthetic evidence. For a manual trial, choose **Collect shift**, claim it, enter the value and a unique reference, then record the reading. Use another identity for the controller. In the lab, **Simulate this task** can play that part.
5. Inspect the review. Each desk sees categories 1 and 0. A cut at zero assigns zero to the lower category. Check evidence and the remaining time. Record decision notes. Rejection stops the project. The lab can role-play a separate reviewer. In an organization, a worker who claimed any assignment in the round cannot review it.
6. Export the round. **Compare export** checks it in this tab against the current project. Edit a cost in a copy and compare again. A file with changed contents fails. The file is never an instruction to execute.

| Assignment | Information available | Checked value |
| --- | --- | ---: |
| East | Shift 1, priority 0 | 181/40 cases per hour |
| West | Shift 1, priority 0 | 219/40 cases per hour |
| Remote | No readings | 1763/140 cases per hour |
| Mobile | No readings | 114/35 cases per hour |
| Fees | Both signals once | 21/20 |
| Total for this observation | Four commands plus fees | 22549/280 |
| Worst total for this set | Maximum over all four combinations | 11607/140 |

These totals use the model's cost coefficients. Worker spending is a separate ledger in millionths of a US dollar. The lab uses example charges. A command's first number is a compact display of the exact value beside it. Do not substitute this rounded display for the fraction.

## What one round guarantees

The server resolves the saved source in the same workspace. It reconstructs the selected robust optimization, checks the policy fingerprint and compares the derived payload, titles, instructions, roles and skill list. A copied or reprioritized version can change task IDs, estimates and execution policy. It cannot substitute another decision table, clock, recipient list or objective coefficient by editing a task.

Each input buys one observation. A collector returns a ticket, evidence ID, value, exact unit and sampling time in Unix milliseconds. The range allows the declared reading error. The project journal keeps the **category**, receipt times and evidence reference. The raw instrument value is processed transiently. Preserve it in an authorized evidence store if a future audit will need it. Do not include readings, secrets or person names in references, decision notes, task names or project input. A trusted process must check the instrument, units and external evidence. The protocol cannot see a fabricated reading inside the legal range.

A controller receives one checked command and only its subscribed categories. The runtime requires the exact rational text and local key on return. `*` marks a fixed command. A controller cannot pass an unlisted reading or replace the result with a free-form explanation. Every accepted evidence ID is distinct within the project. Use different credentials and maintain a separate authorization trail for each adapter. One identity can take multiple tasks on the same side and therefore observe their combined inputs. Issue separate assignments where that matters. An authorized workspace reviewer can inspect the whole round.

A human reviewer cannot have participated on either side, including an unsuccessful attempt. The server rechecks membership, attempt, clock, role separation, evidence IDs, stored categories and exact confirmations. A reviewed model summary contains references, total, approval time, latest eligible review time and an explicit denial of external action. The reviewer note, individual readings, rates, worker identities and private evidence IDs stay out of the summary. Place a separate approval before a downstream workflow. External tasks already require a direct approval and cannot use a signal review as that approval.

## Time and failure

A successful collection starts its own clock at the reported observation. A reading cannot predate the claim or be in the future at receipt. The latest valid review instant for the round is

```text
minimum over all observations of
  takenAt + floor((horizon - requiredHold) × millisecondsPerUnit)
```

The last eligible millisecond is included. The following millisecond closes the window. Lease expiry and project deadlines can stop work earlier. Pausing or renewing a lease cannot extend observation validity. A stale unreviewed round stops the project at the next clock check. An already reviewed round stays reviewed while other teams continue. Treat its output as a historical decision. Launch a fresh round before using a new reading.

The paired scheduler uses `fabric-scheduler-signals-v1`. It starts each window conservatively at the beginning of the **successful** collection attempt. Failed attempts consume money and time. Only a successful attempt supplies a reading. At the earliest expiry the trial records a missed deadline against that round's review. It also reports the number of expired trials and the fifth percentile of the least remaining time in each passing trial with a review. Skipped rounds supply no margin. Independent routes are checked separately. The stress timeline clips unfinished tasks to the stop event. A better schedule cannot remedy bad source values or invalid physical assumptions.

In the example, set the hold to 0.49999 hour. Only 36 ms remain. The supplied timing estimates cannot finish that fast. Keep the release on hold and reconsider staffing, the required hold or the measurement design. Changing the horizon changes the physical uncertainty. Recompute the policy.

## Compose repeated systems

Use a published round as a component. Two plants may mount the same release, even in parallel. Each copy has separate task IDs, duties, attempt histories, readings, costs, windows and human review. The same worker can collect for one plant and confirm for another. A scheduling dependency can delay a round. A routing decision must enable or skip all its members together. A result link can originate only at review. Each unreviewed clock can stop the whole project.

A project supports up to 16 rounds from four different policy requests. Each has at most five measured signals, 32 local decisions and 32 category combinations. The 128-task, 32-dependency, route and storage limits still apply. Plans require physical time units from milliseconds through days and a remaining observation lifetime of 1 ms through 365 days. Use independent projects when failures need to be isolated.

## Agent procedure

Use `admetos_search` and the enabled `pipes_` names through `admetos_call`, or the directly authorized Fabric1 tools. Actual discovery and product grants take precedence. Replace identifiers with returned values.

| Role | Minimum work | Result |
| --- | --- | --- |
| Designer | `systems:read` and `systems:design` with simulate_assembly, draft_system and evaluate_system | Draft and held-out schedule results |
| Coordinator | launch_project on a human-published version and the grants advertised for that tool | Project ID and current revision |
| Collector or controller | `runs:read` and `runs:write` with project_queue and work_project | One receipt per successful attempt |
| Human reviewer | Authorized workspace access through Admetos | Approval or rejection with notes |
| Auditor | `runs:read` and `systems:read` with get_project | Paged ledger, checked references and model totals |

1. Inspect a saved assembly with `simulate_assembly({source,recourse:{}})`. If selecting another set, request it first using `recourse.inspect`. Use the returned expected value. Keep the reviewed plan on the saved source. Send `draft_system({signals:{source,expected,inspect,hold:0.25}})`. Run `evaluate_system` on the returned version. Review `control.freshness`, failures and accepted routes.
2. Use `project_queue({signal:true,role:"Collector",readOnly:true})`. Keep the same filters when paging and claiming. The worker needs only the returned task packet. Claim with a stable key. Set `signalGuard:{expected,cap:10000}` to exclude another policy or an expensive assignment before allocating a lease. A busy or idle reply carries no instruction to act.
3. Report via `work_project` with project, taskId, attempt, op report, a new outer key, success and costMicros. Stringify the receipt into result. A collector sends `{ticket,evidence,unit,value,atMs}`. A controller sends `{ticket,evidence,key,exact}`. The inner key identifies a local decision. The outer key deduplicates transport retries. An explicit failed attempt records a charge and a generic failure. A failed receipt check leaves the lease unchanged.
4. `get_project({project,signals:"review",limit:6})` accepts a review ID or any member ID. For nested copies use the namespaced task ID. Continue with offset equal to next. Restart pagination if reference changes. The same round can keep its reference during unrelated project updates. A consistent set of receipts still needs the human review.
5. The agent kit's `client.signalJobs` preflights the remote schema, divides the specified budget evenly, claims only explicit IDs, verifies scope, filters the packet, and submits matching receipts. It can run 1–32 tasks in one pass with up to eight concurrent calls. It handles one dropped report acknowledgement using the original body and key. It never repeats an adapter for a replayed lease. Check ambiguous claims and stopped rows against the project before continuing. Use read-only adapters with their own ticket-based deduplication. The kit makes no model calls in this path.

## Review files and verification

A `fabric1.signal-round.v1` export contains the project, version, review, source, inspected policy, category receipts, decisions, timestamps and model cost. Its `fra_` reference covers the round, excluding the parent revision, parent status and reference field. It uses the project canonical JSON function and SHA-256. The browser compares all round fields to the current workspace. It can distinguish an earlier parent revision with identical round content. The reference is a content identifier. Authenticity depends on your trusted workspace, the evidence store and the reviewer. An exported file cannot prove its own origin.

The test suite covers simultaneous reports against the fixture and disposable Convex, wrong-workspace refusals, receipt mutation, duty changes, failure and retry, category cut boundaries, clocks, stale evidence and held publication. The scheduler check derives expiry from completed sample and review intervals for 2,592 serial and parallel cases. A browser test covers four widths, both themes, manual and simulated work, denial and changed exports. Measurements are synthetic. No physical equipment or production workers participated.

```sh
npx vitest run tests/unit/signal-round.test.ts tests/unit/signal-scheduler.test.ts tests/unit/agent-kit.test.ts
npx vitest run tests/unit/cloud-mcp.test.ts -t 'priced signal round|claims only pinned'
```
