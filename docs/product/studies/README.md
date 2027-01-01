# Fabric1 · A study that another agent can finish

**Release candidate · 27 December 2026**

To verify all path counts and record tool timing, [export study evidence](tracking.md). Keep the original receipt private.

For more than one system, [plan a study batch](batches.md). Preserve `comparisons` on any individual continuation or subsequent evidence check.

Start with a brief, saved components, a system version or an existing report. Finish with evidence that another person or agent can check. No project starts. Publication stays with an authorized person.

```mermaid
flowchart LR
  G[Goal and checks] -->|design_system| D[Version and scheduling report]
  P[Published components and ports] -->|draft_system| V[Pinned system version]
  V -->|evaluate_system| D
  D -->|get_evaluation| E{All paths support the agreed mix?}
  E -->|No| H[Hold with limiting path and reason]
  E -->|Yes, no change| K[Keep current schedule]
  E -->|Yes, proposed change| Q[Check the receipt and drafting authority]
  Q -->|Reader| R[Hand off the report and exact limits]
  R -->|Authorized designer rechecks| Q
  Q -->|Designer| T[refine_system and fresh confirmation]
  T -->|get_evaluation| B{Same target and range still supported?}
  B -->|No| H
  B -->|Yes| C[Checked draft for separate human review]
  H -->|Inspect| W[Case trace and nested task]
  W --> A[New hypothesis and independently assigned study]
```

## Control and recovery

| Operator | May do | Stop or recover |
| --- | --- | --- |
| Reader | Inspect a report with one call | Missing evidence, wrong source, uncertainty or a new loss ends the study |
| Evaluator | Measure a pinned version and inspect the report | The next agent resumes at the returned report |
| Builder | Compose pinned systems or design a draft from a goal | A completed version is a checkpoint, even when evaluation is unavailable |
| Designer | Retest the exact returned proposal when explicitly assigned | A saved request cannot authorize another operation. Verify the range and digest, reuse the original payload after an interrupted reply |
| Reviewer | Inspect fresh evidence, dependencies, external effects and real outcomes | Release, revise or archive in a separate authorized action |

The operating mix, maximum variation and study inputs are fixed before trials. The caller controls whether to allow a second draft. An imported request cannot broaden that choice. Receipts contain record identifiers, decisions and numerical evidence. No raw projects, service tokens or private workspace payloads belong in a handoff.

## How to run it

In **Evaluations → Agent study**, select the starting record. A reader can inspect a scheduling report. A designer can measure a version, enter a goal and independent checks or import JSON that wires several published systems together. The form shows every method and the maximum number of calls. Stop at the report by default.

| Starting point | Required tools before retest | Maximum calls | With authorized retest |
| --- | --- | ---: | ---: |
| Existing report and its version | `get_evaluation` | 1 | 3 |
| Version | `evaluate_system` → `get_evaluation` | 2 | 4 |
| Goal, checks and optional pins | `design_system` → `get_evaluation` | 2 | 4 |
| Pinned parts and links | `draft_system` → `evaluate_system` → `get_evaluation` | 3 | 5 |

Counts cover application tool calls per invocation. Transport negotiation, HTTP reads, permission checks, local work and an operator's subsequent recovery attempt are separate. A retest always needs **two** remaining calls. One creates and evaluates a new draft. The other checks the range on that draft. Never spend a final slot starting a retest that cannot finish within the assigned call budget.

- **Run one step** stops after creating a version or report. **Pause after step** lets an in-flight call finish. Neither cancels a committed write. **Continue study** goes only as far as a decision. **Retest proposal** re-reads the source under the current permissions and exact saved limits.
- **Save request** exports an assignment that may contain a private brief. **Save checkpoint** exports only record references, limits, any remaining trial settings and the available evidence digest. A checkpoint carries the assigned target, trial settings and parent evidence when known. It has no token, endpoint, operation list or retest permission. **Export result** gives a receipt of work already done. It cannot be imported as a new command.
- **JSON** accepts a request or checkpoint from another operator. Check the selected workspace, record identities and assumptions. A changed request loses its previous opt-in, even after undo. After a completed check, **Inspect source** and **Inspect confirmation** open the matching path evidence.
- The sample is local to one browser tab. Its records and identifiers disappear on reset. A real handoff uses an authorized connection to the workspace where the records exist.

## Example assignments

Use [goal.json](goal.json) to propose an equipment repair review. The controller screens structures and schedules from named checks. Domain experts must still supply engineering evidence. [assembly.json](assembly.json) specifies a fork and join. Replace each angle-bracket placeholder with the ID of a published version. The intake system provides results to staffing and inventory in parallel. Review receives both results. Each pinned system can itself contain components.

```mermaid
flowchart LR
  d[Intake] --> c[Crew availability]
  d --> p[Part availability]
  c --> r[Evidence review]
  p --> r
```

`source` selects exactly one of `design`, `assembly`, `version` or `report` with its version. New evaluations require `options` with 48–384 trials, a fixed unsigned 32-bit seed and one of `balanced`, `cost`, `latency` or `reliability`. A report reuses the saved evaluation and forbids those options. The range uses three whole percentages for normal, slow and outage service. `shift` is the maximum percentage points moved between conditions. Choose the range independently of the outcome.

```json
{"format":"fabric1.study.v1","source":{"version":"<system version>","report":"<scheduling report>"},"mix":[70,20,10],"shift":15}
```

A goal allows up to twelve checks and six published pins. An assembly uses up to sixteen named parts with explicit versions and up to 96 links. The underlying compiler also checks cycles, ports, task counts and graph depth. The study does not silently replace a missing pin with the latest version.

## Terminal or MCP

Use the [agent kit](../../../integrations/fabric1/README.md) from this revision. Run the planning commands offline from the extracted `fabric1` directory. Check each reported method against the intended workspace and grant. Configure an approved direct MCP endpoint or Admetos gateway and the token in the process environment. A reader needs `systems:read`. The named write methods also need `systems:design`. The client uses the same unprefixed operation names and adds `pipes_` for the gateway. Before a write it checks discovery for the assigned route, including input fields for stress evidence. A one-step assignment checks the first method only. A single read skips discovery. Server authorization always applies.

```sh
node client.mjs study-plan < goal.json
node client.mjs study-plan draft < goal.json
```

The following step creates a draft and a scheduling report. After inspecting the result, extract a paused checkpoint and let another reader finish the study if desired.

```sh
node client.mjs study-step < goal.json > step.json
jq -e 'select(.status=="paused") | .resume' step.json > checkpoint.json
node client.mjs study < checkpoint.json > decision.json
```

A separate, explicitly assigned designer may extract the verified proposal and retest. Use `study-draft` only after checking the decision, identity and scope.

```sh
jq -e 'select(.status=="proposal") | .resume' decision.json > proposal.json
node client.mjs study-draft < proposal.json > review.json
```

Inspect the JSON status even for an exit code of zero. `held` is a successful decision to withhold the change. `current` keeps the same policy. `proposal` is a candidate. `confirmed` records a new draft with fresh checks. `paused` awaits a checkpoint handoff. `invalid` and `stopped` exit with code 2. If no durable record was returned, inspect the workspace before resubmitting exactly the original request. Never substitute a nearby report, change the random seed or tighten the allowed range to make a result pass.

## What the receipt means

[Operating range](../operating-range.md) describes the paired stress trials and uncertainty calculation. The reader checks versions, reports, digest, bounds, adverse mix, path counts, losses and proposal. The service recomputes the challenge before drafting. The controller checks the new draft's ordinary holdout, including reliability, count and path gates, then replays the same question with fresh cases. A fresh confirmation must retain the schedule, target and path count, with no paired losses. An interrupted final read can resume on the new report. That yields a standalone decision about the new version. Preserve the original receipt for lineage.

In the service recovery sample the center is 70/20/10. A 15-point shift leaves the field path uncertain. A separate ten-point example qualifies for retest. The minimum simulated lower bound is 90.2% initially and 91.4% on fresh cases against a 90% target. These are distinct samples. Their difference is not evidence of causal improvement. Neither result establishes field performance or output quality.

## Review a draft

New drafts created with a reviewed operating range register the confirmation seed, trial count and objective at creation. The source proposal and the new draft have separate evidence. An authorized reviewer opens the new report and inspects **Draft confirmation**. Fabric1 repeats the path and range checks in a worker. Before limited testing or publication the service independently recomputes the check from the stored records.

If you opened a different search, use **Run assigned retest**. That reuses the registered conditions. A different favorable report cannot replace a failed confirmation. A new hypothesis gets its own version. Ordinary drafts and earlier reports without a registered range keep their existing review procedure. Retirement does not require a favorable score.

## Reproduce the decision checks

Use Agent Core Pro revision `89032f3b99e2bc22b1795d90995b0d96d647a344` on the Python path. From the repository root, generate synthetic worlds and feed their structured observations to the same controller as the browser and MCP client.

```sh
PYTHONPATH=../agent-core-pro python3 -B scripts/study-cases.py | node scripts/verify-study-agent.mjs
npx vitest run tests/unit/study-session.test.ts
```

| Split | Cases | Correctly stopped or held | Reads | Draft attempts | Distinct drafts | Recovered |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 18 | 11 | 24 | 4 | 4 | 2 |
| Holdout | 18 | 16 | 21 | 3 | 2 | 1 |
| Canary | 19 | 14 | 25 | 5 | 4 | 2 |
| Total | 55 | 41 | 70 | 12 | 10 | 5 |

The four remaining cases returned read-only decisions. The harness models the server's idempotent records and an operator who explicitly resumes after three simulated rate limits and two lost write responses. It checks the supported operations and actual effects in a synthetic world. It does not score natural-language understanding, uptime, latency or real network delivery. The unit and transport suites separately use actual scheduler outputs, the application handlers, direct grants and a local gateway fixture.

## Design checks

- Make a single study usable from a terminal, the Admetos MCP bridge and the same black Fabric1 workspace. Preserve the existing individual controls for manual review.
- Show the required methods and maximum calls before work. Check each response before admitting the next operation. The controller must have no publish, live project or external execution command.
- Test visibility changes, stale inputs, interrupted replies, duplicate submissions, incomplete evidence and a held confirmation. A completed stress check never replaces a service measurement or a release decision.
- Agent Core Pro produced 55 synthetic decision cases for the two review gates. The table above records the controlled exercise. Transport runs have separate evidence.
- Product Pro review compares the goal, the chosen intervention, the limits, source evidence and the next permitted step. Owner judgment and a first-time human walkthrough remain separate.

[Current product map](https://docs.admetos.si/pipes/lab#/map?view=product) · [Known deployments and boundaries](https://docs.admetos.si/pipes)
