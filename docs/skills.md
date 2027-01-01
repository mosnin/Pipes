# Skills for Fabric1 agents

Each procedure describes one job. Start with the smallest profile that supports the job. Load one procedure with `get_skill` and request only the data needed for the next decision. Use the [product map](product/README.md) to find related screens, examples and guides.

The [checkout catalog](../integrations/fabric1/catalog.json) supports local assignment planning. For a managed profile the bridge asks Admetos for one product. [Check discovery, transfer sizes and compatibility](product/assignments.md#from-a-local-plan-to-a-gateway-call).

## The catalog

Read each row as an inventory for the complete procedure. Read-only steps often need fewer capabilities. A grant can be limited to specific tools and a workspace. A profile controls discovery. It never authorizes a call. A broad write grant for a benchmark or an operational change belongs with the responsible operator. A designer who only saves a version, runs an experiment or derives a draft can use `systems:read` and `systems:design`. See [agent permissions](product/agent-permissions.md).

| Skill | Task | Capabilities |
| --- | --- | --- |
| [analyze-reliability](../src/skills/analyze-reliability/SKILL.md) | Model shared failure causes across nested systems, find minimal failure sets and compare mitigations under a budget. | `systems:read`, `systems:design` |
| [audit-work-mix](../src/skills/audit-work-mix/SKILL.md) | Compare delivery at a common work mix, bound unresolved outcomes and find the first shift that could miss a target. | `systems:read`, `runs:read` |
| [bound-event-memory](../src/skills/bound-event-memory/SKILL.md) | Find the memory needed for a finite burst and recheck counters against required commands, service bounds and capacity. | `systems:read`, `systems:design` |
| [bound-feedback](../src/skills/bound-feedback/SKILL.md) | Bound persistent disturbances in a nested system, trace amplified rates and preview changes that keep every monitored state inside its limit. | `systems:read`, `systems:design` |
| [bound-material-origin](../src/skills/bound-material-origin/SKILL.md) | Bound how much of a selected supply can reach chosen exits through nested stores, delays and transfers. | `systems:read` |
| [challenge-designs](../src/skills/challenge-designs/SKILL.md) | Find a disturbance that breaks a leading nested design, compare alternatives and retain evidence for human review. | `systems:read`, `systems:design` |
| [check-port-contracts](../src/skills/check-port-contracts/SKILL.md) | Prove port limits across nested systems, locate missing relationships and test stronger rules on every copy. | `systems:read`, `systems:design` |
| [check-project-limits](../src/skills/check-project-limits/SKILL.md) | Check every reachable path at declared prices. Identify shared obligations and explain which limit fails before evaluating a release. | `systems:read` |
| [check-review-agreement](../src/skills/check-review-agreement/SKILL.md) | Compare two versions against private reference answers, group related cases and detect regressions hidden by repeated examples. | `systems:read`, `systems:write`, `runs:read`, `runs:write` |
| [check-system-states](../src/skills/check-system-states/SKILL.md) | Coordinate concurrent machines, replay failures, check progress and evaluate an interlock before saving a system. | `systems:read`, `systems:design` |
| [check-timing](../src/skills/check-timing/SKILL.md) | Add time limits to nested systems, find the first response to a trigger, explain a missed deadline or reconstruct a timed experiment. | `systems:read`, `systems:design` |
| [choose-a-route](../src/skills/choose-a-route/SKILL.md) | Pick where a run goes next when a step has more than one route, and use Pipes' suggestion well. | `runs:read`, `runs:write` |
| [collect-measurements](../src/skills/collect-measurements/SKILL.md) | Turn a measurement policy into a team project. Retrieve independent trial evidence, report once and return the reviewed finding. | `systems:read`, `systems:design`, `runs:read`, `runs:write` |
| [commission-review](../src/skills/commission-review/SKILL.md) | Turn a saved simulation study into a reproducible team review with independent checks and a final human decision. | `systems:read`, `systems:design` |
| [run-handoff-observer](../src/skills/run-handoff-observer/SKILL.md) | Check one approved job against its independent record. Report the observation once and preserve uncertain receipts for reconciliation. | `runs:write` |
| [observe-a-handoff](../src/skills/observe-a-handoff/SKILL.md) | Turn a verified schedule into a reusable team project. Collect independent job records and stop for a human review after each round. | `systems:read`, `systems:design`, `runs:read`, `runs:write` |
| [plan-repairs](../src/skills/plan-repairs/SKILL.md) | Compare repair priorities over time on a nested system. Share crews across failure causes and look up the next inspection decision. | `systems:read` |
| [test-dispatch-windows](../src/skills/test-dispatch-windows/SKILL.md) | Test a timed handoff with uncertain job durations. Find a dispatch rule that can use completed rounds without looking ahead. | `systems:read` |
| [rehearse-a-transition](../src/skills/rehearse-a-transition/SKILL.md) | Schedule parallel changes under a measured limit. Test partial completion, compare rounds and check a reported handoff before moving on. | `systems:read` |
| [explain-system-changes](../src/skills/explain-system-changes/SKILL.md) | Explain a change across installed systems. Trace interactions, inspect extreme cases and check the effect of the integration step. | `systems:read` |
| [choose-an-operating-policy](../src/skills/choose-an-operating-policy/SKILL.md) | Choose which readings to buy before committing to a setting, bound worst regret and replay a proposed rule. | `systems:read` |
| [choose-experiments](../src/skills/choose-experiments/SKILL.md) | Choose a minimum-cost set of disturbance tests to distinguish candidate groups even with missing and faulty stations. | `systems:read` |
| [choose-readings](../src/skills/choose-readings/SKILL.md) | Find the least costly readings for recurring service. Explain hidden choices and replay a controller using only its permitted observations. | `systems:read` |
| [compare-interfaces](../src/skills/compare-interfaces/SKILL.md) | Test replacements across nested systems. Find private steps that break public guarantees and copy compatible event logic into one draft. | `systems:read`, `systems:design` |
| [compare-joint-designs](../src/skills/compare-joint-designs/SKILL.md) | Search subsystem replacements and numeric settings together, check what fails after each removal and reserve independent conditions for one choice. | `systems:read`, `systems:design` |
| [compare-pool-limits](../src/skills/compare-pool-limits/SKILL.md) | Count independent installations under shared resource limits, compare upgrades at integer prices and replay a whole-system witness. | `systems:read`, `systems:design` |
| [compare-review-cutoffs](../src/skills/compare-review-cutoffs/SKILL.md) | Test whole-number review limits, identify lost answers and unrun rounds, and compare a draft against its parent with fresh inputs. | `systems:read`, `systems:write`, `runs:read`, `runs:write` |
| [compose-a-system](../src/skills/compose-a-system/SKILL.md) | Turn an objective into a reusable dependency graph with pinned workflows, a budget and human review. | `systems:read`, `systems:design` |
| [compose-shared-storage](../src/skills/compose-shared-storage/SKILL.md) | Connect child stocks to one physical owner, compare alternative installations and save a pinned draft. | `systems:read`, `systems:design` |
| [coordinate-service](../src/skills/coordinate-service/SKILL.md) | Guarantee recurring service to multiple systems, diagnose starvation, compare orderings and preserve external events. | `systems:read`, `systems:design` |
| [coordinate-turn-systems](../src/skills/coordinate-turn-systems/SKILL.md) | Coordinate nested systems under one limit. Compare when to observe requests, explain blocked responses, draft a policy and follow accepted turns. | `systems:read`, `systems:design`, `runs:read`, `runs:write` |
| [debug-a-failed-run](../src/skills/debug-a-failed-run/SKILL.md) | Find why a run failed or stalled, from its journal, and say what to change. | `runs:read`, `systems:read`, `comments:write` |
| [design-a-workflow](../src/skills/design-a-workflow/SKILL.md) | Turn a process into a working Pipes draft, trace its branches and prepare it for human review. | `templates:read`, `templates:instantiate`, `schema:read`, `graph:write`, `validation:read`, `versions:write`, `comments:write` |
| [design-from-scenarios](../src/skills/design-from-scenarios/SKILL.md) | Design controls from required scenarios, compare event bounds and trace contradictions or starvation. | `systems:read`, `systems:design` |
| [check-continuous-limits](../src/skills/check-continuous-limits/SKILL.md) | Bound an installed affine system between samples, localize a possible crossing and play a shared input history. | `systems:read` |
| [check-dispatch-delay](../src/skills/check-dispatch-delay/SKILL.md) | Find a dispatch policy that covers late reports, minimize worst cost and check shared resource limits. | `systems:read` |
| [design-turn-policy](../src/skills/design-turn-policy/SKILL.md) | Identify the smallest set of decisions a dispatcher needs and recheck a policy inside one tested parent. | `systems:read`, `systems:design` |
| [distribute-search](../src/skills/distribute-search/SKILL.md) | Quote a grouped design search, coordinate bounded screening workers, freeze the shortlist and verify the result before reuse. | `systems:read`, `systems:design` |
| [ensure-progress](../src/skills/ensure-progress/SKILL.md) | Derive safe recurring checkpoints across nested machines, inspect failure cycles and test controls against a timed scenario. | `systems:read`, `systems:design` |
| [evaluate-a-system](../src/skills/evaluate-a-system/SKILL.md) | Compare scheduling policies on paired simulated cases, inspect regressions and verify a candidate with fresh samples. | `systems:read`, `systems:write`, `runs:read` |
| [evaluate-without-launch](../src/skills/evaluate-without-launch/SKILL.md) | Evaluate a known system version using only two MCP tools. Record paired simulations and report regressions without drafting or starting a project. | `systems:read`, `systems:design` |
| [fit-a-model](../src/skills/fit-a-model/SKILL.md) | Calibrate nested parameters from time series, check residuals and omitted conditions, and challenge the frozen choice on independent data. | `systems:read`, `systems:design` |
| [hand-off-a-run](../src/skills/hand-off-a-run/SKILL.md) | Stop partway through a run and leave it so a person or another agent can carry on without asking you anything. | `runs:read`, `comments:write`, `runs:write` |
| [inspect-levels](../src/skills/inspect-levels/SKILL.md) | Inspect selected branches of a nested system under a point limit. Preserve occurrence addresses and trace the original connections behind an aggregate link. | `systems:read` |
| [inspect-ports](../src/skills/inspect-ports/SKILL.md) | Check how the surrounding system changes a component’s port connections across installations and reuse requirements on a compatible interface. | `systems:read` |
| [inspect-structure](../src/skills/inspect-structure/SKILL.md) | Inspect nested systems, trace crossings through any boundary and compare occurrences of a reusable part. Recover the wires behind a diagram link. | `systems:read` |
| [measure-transients](../src/skills/measure-transients/SKILL.md) | Test how a shock grows or fades across a nested system. Compare signed replays, measured outputs and hidden source combinations. | `systems:read` |
| [merge-systems](../src/skills/merge-systems/SKILL.md) | Combine two drafts of a nested system, resolve conflicts and test the combined version against both drafts and their common base. | `systems:read`, `systems:design` |
| [tune-a-system](../src/skills/tune-a-system/SKILL.md) | Tune several settings across installed systems, challenge a frozen design with reserved cases and hand off a reviewed draft. | `systems:read` |
| [check-sensitivity](../src/skills/check-sensitivity/SKILL.md) | Rank settings by their effect on a measurement, inspect the timing and replay a proposed change across installed copies. | `systems:read` |
| [align-system-clocks](../src/skills/align-system-clocks/SKILL.md) | Review clock conversions, match public signals and measure the feedback between two nested systems. | `systems:read` |
| [model-a-system](../src/skills/model-a-system/SKILL.md) | Compose nested systems, inspect one boundary at a time, trace impact and simulate a change before saving. | `systems:read`, `systems:design` |
| [nest-systems](../src/skills/nest-systems/SKILL.md) | Place published systems inside one another, control result sharing and inspect one subtree of a version or running project. | `systems:read`, `systems:design`, `runs:read` |
| [operate-a-loop](../src/skills/operate-a-loop/SKILL.md) | Review a standing objective, compare execution evidence and propose a bounded revision without activating it. | `systems:read`, `systems:write`, `runs:read`, `runs:write` |
| [place-channels](../src/skills/place-channels/SKILL.md) | Find low-cost sensor or actuator sites in a nested model, replay a hidden state and hand off a pinned placement for independent review. | `systems:read`, `systems:design` |
| [plan-fleet-access](../src/skills/plan-fleet-access/SKILL.md) | Plan MCP roles for a fleet. Compare extra access and context size, check separation rules and export one assignment for review. | `systems:read` |
| [plan-startup](../src/skills/plan-startup/SKILL.md) | Choose a bounded set of startup layouts for changing loads, price noisy readings and check one observation against a replayed plan. | `systems:read` |
| [plan-protection](../src/skills/plan-protection/SKILL.md) | Find the cheapest set of changes that keeps several routes connected under overlapping losses, with auditable bounds. | `systems:read` |
| [plan-measurements](../src/skills/plan-measurements/SKILL.md) | Decide which measurement to request under a worst-case cost limit. Check for a common action across plausible nested models. | `systems:read` |
| [reconcile-a-system](../src/skills/reconcile-a-system/SKILL.md) | Reconcile inventories across installed subsystems, including transport delays, reverse flows and adjustments. | `systems:read` |
| [record-policy-turn](../src/skills/record-policy-turn/SKILL.md) | Run one tested schedule as a team. Claim an intake or dispatcher turn, return one evidence reference and check the reviewed order. | `systems:read`, `systems:design`, `runs:read`, `runs:write` |
| [recover-from-a-refusal](../src/skills/recover-from-a-refusal/SKILL.md) | Read a refusal from Pipes, fix the cause and retry once, instead of retrying blindly. | `runs:read`, `runs:write` |
| [remember-what-matters](../src/skills/remember-what-matters/SKILL.md) | Decide what a later run should know, store it as a clean fact with a key, and correct facts that stopped being true. | `memory:read`, `memory:write`, `runs:write` |
| [replay-load-history](../src/skills/replay-load-history/SKILL.md) | Find and replay changing loads that can break a limit, compare constant inputs and test one setting across the entire system. | `systems:read`, `systems:design` |
| [replay-a-schedule](../src/skills/replay-a-schedule/SKILL.md) | Compare read-only task priorities against completed projects and retest a qualifying draft. | `systems:read`, `runs:read`, `systems:design` |
| [report-a-step](../src/skills/report-a-step/SKILL.md) | Complete a step with an output the next step can use, notes a person can read, and nothing that will be refused. | `runs:write` |
| [reserve-shared-capacity](../src/skills/reserve-shared-capacity/SKILL.md) | Set a per-slot limit for nested turn systems. Compare start windows and admissible orders, draft a fitting revision and follow accepted reports. | `systems:read`, `systems:design`, `runs:read`, `runs:write` |
| [resume-after-a-disconnect](../src/skills/resume-after-a-disconnect/SKILL.md) | Pick a run back up after a timeout, crash or restart without doing any step twice. | `runs:read`, `runs:write` |
| [resolve-interactions](../src/skills/resolve-interactions/SKILL.md) | Diagnose interactions between concurrent system edits and find low-cost sets of changes to withdraw. | `systems:read` |
| [review-a-run](../src/skills/review-a-run/SKILL.md) | Check a finished run step by step against each finish line and leave a short verdict. | `runs:read`, `systems:read`, `comments:write` |
| [review-experiment](../src/skills/review-experiment/SKILL.md) | Recheck a recorded experiment, trace the exact source and selected design, and identify reused test conditions before accepting a result. | `systems:read`, `runs:read` |
| [run-a-study](../src/skills/run-a-study/SKILL.md) | Run a scheduling study from a goal, pinned systems, a version or a report. Hand off a checkpoint or retest one proposal in a draft. | `systems:read`, `systems:design` |
| [run-feedback](../src/skills/run-feedback/SKILL.md) | Combine an author with a reviewer, stop on a typed decision, and measure when another round improves or damages a result. | `systems:read`, `systems:design`, `runs:read` |
| [run-study-batch](../src/skills/run-study-batch/SKILL.md) | Test a system and its pinned components under one error allowance. Budget concurrent studies and hand off pending work. | `systems:read`, `systems:design` |
| [search-architectures](../src/skills/search-architectures/SKILL.md) | Select compatible nested implementations under a shared cost limit, check performance and mission risk, and validate one frozen configuration. | `systems:read`, `systems:design` |
| [check-operating-limits](../src/skills/check-operating-limits/SKILL.md) | Check every declared stock boundary and input range across installed components, replay a limiting case and prepare a verified setting. | `systems:read`, `systems:design` |
| [dispatch-signal-pass](../src/skills/dispatch-signal-pass/SKILL.md) | Check and perform a single approved set of observation or model confirmation tasks with a dedicated signal Worker. | `runs:write` |
| [confirm-signal-round](../src/skills/confirm-signal-round/SKILL.md) | Collect a shared observation once, confirm a local model decision and check the independent review before the readings expire. | `systems:read`, `systems:design`, `runs:read`, `runs:write` |
| [check-an-assignment](../src/skills/check-an-assignment/SKILL.md) | Find skills covered by a grant, compile an exact tool list and check the installed definitions before starting work. | `systems:read` |
| [verify-handoffs](../src/skills/verify-handoffs/SKILL.md) | Prove decay under every allowed regime change, find a growing cycle or check a longer minimum hold for a nested system. | `systems:read`, `systems:design` |
| [compare-responses](../src/skills/compare-responses/SKILL.md) | Compare stock responses across two nested designs for every allowed regime history and find the fewest handoffs exposing a difference. | `systems:read` |
| [check-stability](../src/skills/check-stability/SKILL.md) | Check whether disturbances decay in a nested system, isolate feedback between components and find every stable interval for a setting. | `systems:read`, `systems:design` |
| [share-signals](../src/skills/share-signals/SKILL.md) | Compare signal costs and choose safe commands for nested controls when each can see only part of the available information. | `systems:read`, `systems:design` |
| [coordinate-controls](../src/skills/coordinate-controls/SKILL.md) | Coordinate independent controls across nested systems, price shared limits and verify a minimum or a conflict under bounded error. | `systems:read`, `systems:design` |
| [design-a-measurement-policy](../src/skills/design-a-measurement-policy/SKILL.md) | Find a low-cost decision tree when a single setting cannot cover the declared operating range. Bound measurement error and refresh time. | `systems:read`, `systems:design` |
| [check-workspace-connections](../src/skills/check-workspace-connections/SKILL.md) | Find which nested routes depend on workspace tools, trace blocked work, test shared losses and identify minimal repairs. | `systems:read`, `runs:read` |
| [size-a-system](../src/skills/size-a-system/SKILL.md) | Count exact nested resource allocations, price reserve capacity and compare a selected rank against the installed system. | `systems:read`, `systems:design` |
| [simulate-events](../src/skills/simulate-events/SKILL.md) | Rehearse disturbances and recovery in a nested system. Compare the event sequence, controller rules and numerical response across designs. | `systems:read`, `systems:design` |
| [stay-inside-the-rails](../src/skills/stay-inside-the-rails/SKILL.md) | Read a step's limits before starting it, and plan the work so it finishes inside them. | `runs:read` |
| [stress-test-a-policy](../src/skills/stress-test-a-policy/SKILL.md) | Test two scheduling policies across changing service conditions, locate nested failures and retest a proposal within an approved operating range. | `systems:read`, `systems:design` |
| [stress-test-a-system](../src/skills/stress-test-a-system/SKILL.md) | Test interacting conditions in a nested system, refine the design on observed misses and check whether coupled feedback decays. | `systems:read` |
| [synthesize-wiring](../src/skills/synthesize-wiring/SKILL.md) | Search typed signal connections, test each layout across loads, trace feedback and save one checked system draft. | `systems:read`, `systems:design` |
| [test-installed-modes](../src/skills/test-installed-modes/SKILL.md) | Test repeated subsystems together, find shared limit failures and hold observations compatible with any failing combination. | `systems:read`, `systems:design` |
| [test-schedules](../src/skills/test-schedules/SKILL.md) | Challenge fixed system designs across batches, reconstruct a failed command and retain it for a separately reviewed revision. | `systems:read`, `systems:design` |
| [test-shared-causes](../src/skills/test-shared-causes/SKILL.md) | Test whether a shared component or definition can break several paths and bound the least cost of overlapping failures. | `systems:read` |
| [test-system-answers](../src/skills/test-system-answers/SKILL.md) | Run bounded answer tests on authorized systems, compare paired results and propose a revision without touching live outcome metrics. | `systems:read`, `systems:write`, `runs:read`, `runs:write` |
| [trace-dependencies](../src/skills/trace-dependencies/SKILL.md) | Follow a record through nested systems to its sources or dependents, find records on every route and test alternate paths without changing work. | `runs:read`, `systems:read` |
| [trace-a-project](../src/skills/trace-a-project/SKILL.md) | Find related systems, runs, evaluations and workflows without loading full histories or private task outputs. | `runs:read`, `systems:read` |
| [trace-routes](../src/skills/trace-routes/SKILL.md) | Check whether two installed parts are connected, explain a misleading folded route and certify the fewest wires that separate them. | `systems:read` |
| [check-allowances](../src/skills/check-allowances/SKILL.md) | Find the largest whole-unit reservation a shared resource can support across one or every copy of a subsystem. | `systems:read` |
| [select-measurements](../src/skills/select-measurements/SKILL.md) | Rank ambiguous readings and find a minimum cost panel that distinguishes a target from every passing start. | `systems:read` |
| [trace-shared-loads](../src/skills/trace-shared-loads/SKILL.md) | Link conditions across installations, locate incompatible states and verify a rare shared resource shortage. | `systems:read` |
| [track-study-evidence](../src/skills/track-study-evidence/SKILL.md) | Recalculate scheduling decisions from aggregate counts and import a private numeric export into a local MLflow experiment. | `systems:read` |
| [transfer-a-system](../src/skills/transfer-a-system/SKILL.md) | Transfer a Fabric1 system, import Poggle graphs or Everest and Heat Ray checklists, or prepare an Operate process. | `systems:read`, `systems:design` |
| [verify-a-design](../src/skills/verify-a-design/SKILL.md) | Compare nested system designs under held-out conditions, retain failures and derive a reproducible candidate. | `systems:read`, `systems:design` |
| [verify-reservations](../src/skills/verify-reservations/SKILL.md) | Find the fewest missing reservations that can overload a nested system and verify the capacity bound with Lean 4. | `systems:read` |
| [wait-for-approval](../src/skills/wait-for-approval/SKILL.md) | Handle a step that a person has to approve, without guessing the answer or spinning. | `runs:read` |
| [walk-a-run](../src/skills/walk-a-run/SKILL.md) | Start a workflow run and carry it from the first step to the last, one step at a time. | `systems:read`, `runs:read`, `runs:write` |
| [work-a-project](../src/skills/work-a-project/SKILL.md) | Claim one task, renew ownership and report evidence once. Recover from interruptions and ambiguous external actions. | `systems:read`, `runs:read`, `runs:write` |
| [write-step-instructions](../src/skills/write-step-instructions/SKILL.md) | Write step instructions and a finish line that an agent new to the job can follow and a reviewer can check. | `systems:read`, `comments:write` |

## How agents get them

The [agent kit](../integrations/fabric1/README.md) bundles these instructions with a small stdio and command-line client. Fetch it from `/api/skills?kit=agent` on a deployment of this release. The kit contains no credentials.


- **MCP tools.** `list_skills` returns names, descriptions, triggers and the
  tools each uses. `get_skill { name }` returns the procedure. Both need only
  `systems:read`.
- **MCP prompts.** Clients with a prompt picker use `prompts/list` and `prompts/get` to show the same skills.
- **From a step.** A step whose `skills` names a catalog skill comes back from
  `get_current_step` with `guides`: the skill's name, description and the call
  to load it. Add the name in the step inspector under Skills.
- **Server instructions** tell every connecting agent to start with
  `walk-a-run`.
- Settings, Connect an agent lists the catalog for people setting agents up.

## A skill file

```markdown
---
name: walk-a-run            # folder name, lowercase words joined by hyphens
version: 1.0.0
description: One sentence, under 160 characters.
triggers:                   # phrases that mean this skill applies
  - run a workflow
tools:                      # MCP tools the procedure uses
  - start_run
capabilities:               # token capabilities those tools need
  - runs:write
---

# Title

## When to use
## Steps
## Rules
## Done when
```

`tests/unit/skills.test.ts` fails if a skill names a tool or capability that
does not exist, points to a skill that does not exist, misses a required
section, asks for unnecessary broad write access, omits a required tool permission or uses an em dash. Changing an MCP tool's name therefore means
updating the skills that use it in the same change.

## Adding one

1. Make `src/skills/<name>/SKILL.md` in the format above.
2. Map it to an area in `src/domain/product/map.ts`. The catalog includes new skills from disk.
3. Link the file in this table with the tool capabilities it uses. Run `npx vitest run tests/unit/skills.test.ts`.

Skills are read from disk at request time. `next.config.ts` traces
`src/skills` into the routes that read it (`/api/mcp`, `/api/runs/[runId]`,
`/settings/agents`); a new route that reads skills needs adding there.
