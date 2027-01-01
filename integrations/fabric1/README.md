# Fabric1 agent kit

## Plan access across a fleet

Inspect `plan-fleet-access` locally. Put one short ID, trust zone, explicit mode and one to eight installed skills per job. Keep independent jobs in different zones or add an `apart` pair. The public [fleet planner](https://docs.admetos.si/pipes/lab#/settings?view=fleet) exports this request. The [guide](https://docs.admetos.si/pipes/fleet-access) explains the exact limits and evidence.

```sh
umask 077
node client.mjs fleet-plan --brief < request.json
node client.mjs fleet-plan < request.json > plan.json
node -e 'const read=p=>JSON.parse(require("fs").readFileSync(p)); console.log(JSON.stringify({request:read("request.json"),plan:read("plan.json")}))' | node client.mjs fleet-check
```

The commands above are offline. Keep the approved request independently. A matched plan only proves local reproducibility. Review every additional read and every tool with side effects, then extract an assignment from the verified plan with `node client.mjs fleet-role dispatch < plan.json > dispatch.json`, substituting your job ID for `dispatch`. Names identify local jobs. They carry no authority. The assignment covers the whole role. Keep the plan out of agent prompts and use separate principals, short grants, an explicit MCP allowlist and live authorization checks.

A ready plan has at most 96 jobs, with at most 4,096 count combinations per connected component. Jobs with identical skills, mode, zone and forbidden neighbors count together. `blocked` includes a conflicting subset or a job that exceeds its byte limit. `bounded` means the exact search would be too large. Neither yields a deployable assignment. Never widen access automatically. `fleet-plan` and `fleet-check` exit 2 for an unsuccessful decision. Malformed command arguments and unsafe extraction exit 1.

## Plan an assignment

Use the [assignment guide](https://docs.admetos.si/pipes/assignments) or run the following with Node 22 or later. Use a trusted copy of this kit. Supply the organization endpoint and access token through the approved secret store before checking the result.

```sh
umask 077
unset FABRIC_PROFILE FABRIC_ASSIGNMENT
printf '%s\n' '{"mode":"read","skills":["verify-handoffs","check-stability"]}' | node client.mjs assign > assignment.json
node client.mjs check < assignment.json > check.json
```

The first command needs no network. Review the exact `mcpTools`, `capabilities`, `changes` and `omitted` fields. Use `task` only if all tool effects are intended. Stop on a nonzero exit. On direct Fabric1 use an MCP-only grant with exactly these tools. On Admetos, checking uses `admetos_describe` only for requested tools. Your administrator must restrict the account and mandate separately. Existing authorization still applies to every call.

An explicit `verify()` always requests fresh definitions. A successful check can serve simultaneous reads for up to one minute in that client. Callers receive a separate copy of the report. Writes still trigger a fresh check and each request must pass server authorization. Revoking an agent blocks further calls even if the client has verified the definitions and the server has already simulated the public example.

For the approved assignment, keep the file under operator control. Use the kit bridge in your agent host with `FABRIC_ASSIGNMENT` set to its absolute path and `FABRIC_PROFILE` unset. For a one-off invocation, use the same environment.

```sh
export FABRIC_ASSIGNMENT="$PWD/assignment.json"
node client.mjs list
printf '%s\n' '{"source":"handoff","switching":{}}' | node client.mjs call simulate_assembly
```

For a managed process using the module directly, pass a parsed assignment as the fourth argument to `client(catalog, env, fetch, plan)`. The local bridge checks definitions before exposing tools and before each mutation. It rejects changed inputs, unavailable tools, or extra direct listings. Use the scoped stdio process for this filter. The plugin's default remote connection does not read local files.

An operator can compare all tools with a saved public Fabric1 manifest, or with authenticated discovery, in a separate process with `FABRIC_ASSIGNMENT` unset.

```sh
node client.mjs manifest < admetos-app.json > installation.json
FABRIC_PROFILE=full node client.mjs coverage > coverage.json
```

Use **Add agent listing** in [Installation coverage](https://docs.admetos.si/pipes/installation-coverage) to intersect the second report with a registration. Supply the raw public registration or the repository deployment check as the declaration. The first report only compares tools.

These two reports describe coverage. Successful exit means a report was produced. Use `check` to test one assignment. Keep reports internal. Never replace `catalog.json` with a report. None of these checks certify service behavior, current membership, tool argument values, safety or release approval.

Use [confirm-signal-round](https://docs.admetos.si/pipes/signal-rounds) for a single modeled decision. Workers need only `runs:read` and `runs:write`. Set `signal:true` on queue and claim. Keep Collector and Controller identities separate. Use the issued ticket once and return a unique evidence ID. Approval requires an independent person. A model receipt never authorizes actuation.

### Compare delivery under a changed work mix

Use [audit-work-mix](https://docs.admetos.si/pipes/work-mix) with an approved loop activation. Read `measure_loop` once with `view:"triggers"`, a loop ID and the chosen activation ID. The local module takes the structured result. Compare the returned ID with a separate expected ID. Keep names and exceptions in the source workspace. Wait for both admission windows to fill.

```js
import {activationCounts,caseMix} from "./work-mix.mjs";
const counts = activationCounts(triggerResult,expectedId);
const review = caseMix(counts,{reference:"before",shiftBP:1000,targetBP:500});
const {fixed,bounded,verdict,firstMissBP,missingAfter,lower}=review;
```

For other systems, supply a file exported from **Evaluations → Work mix** directly to `caseMix`. The return value gives changes in proportions. Group numbers start at zero in the module. The example requires at least a five percentage point gain and permits moving up to ten percent of all starts to other groups. `firstMissBP` is the first whole basis point of redistribution where the lower endpoint falls below the target, or null if impossible. `lower.moves` gives one realizing set of transfers. Use the result to plan the next test. Keep the interval separate from sampling error and any authorized release decision.

### Trace a shortage across installed copies

Use a single `inspect_assembly` grant with `systems:read`. The [regional example](https://docs.admetos.si/pipes/measurement-trace) compares every passing start with one capacity miss. For another source, pin its release and discover the exact installation order first.

```sh
printf '%s\n' '{"source":"region","view":"structure","structure":{"scale":{"show":"installations"}},"limit":4}' | node client.mjs call inspect_assembly
printf '%s\n' '{"source":"region","view":"structure","structure":{"scale":{"show":"basis","slot":0}}}' | node client.mjs call inspect_assembly
```

Use `skills/trace-shared-loads/SKILL.md` for condition selectors and `skills/select-measurements/SKILL.md` for the panel. Reuse the same request and `expected` identity for details. Keep all IDs and counts as decimal strings. For a single evaluation, add `include: [{"show":"panel","limit":4},{"show":"diagnosis","limit":1},{"show":"panel_proof"}]` alongside `request` in `scale`. Read the returned `included` pages in the same order. Replay the target and one passing alternative before fetching the optional numerical ledger. If you need an independent check, use the reviewed local verifier in the matching Pipes checkout. Never run program text returned by an agent. The public preview offers simulated data only.

### Bound a replacement across installed systems

Use [choose-an-operating-policy](https://docs.admetos.si/pipes/operating-policy) to decide when a reading is worth its cost. Request `{"source":"drift","view":"structure","structure":{"choice":{"case":"sensors"}}}` with `inspect_assembly`. Carry the case and returned `expected` into `show:"next"` with the ordered history. Stop at a proposal, missing reading or deadline. Audit a condition separately with `show:"options"` or `show:"cell"`. This is a read operation.

Use [check-continuous-limits](https://docs.admetos.si/pipes/continuous-limits) to catch a crossing between readings. Start with `inspect_assembly`, `source:"drift"`, `view:"structure"` and `structure:{"continuous":{"case":"alias","refinements":10,"maxGap":0.015}}`. A summary binds the full study and revision. Keep the same request with `expected` and add `show:"play"` to replay the first witness. Read only the windows or rates you need. No grants beyond `systems:read` and the one tool are needed.

Use [verify-reservations](https://docs.admetos.si/pipes/capacity-proof) for a resource with missing local reservations. Start with one compact summary. Set `show` and repeat its `expected` only if you need a page of affected installations, threshold changes or proof hashes. The read grant cannot make an allocation.

```sh
printf '%s\n' '{"source":"region","view":"structure","structure":{"reservation":{"pool":"reserve","amount":1}}}' | node client.mjs call inspect_assembly
```

Use `skills/check-allowances/SKILL.md` with `systems:read` and only `inspect_assembly`. The [regional processor example](https://docs.admetos.si/pipes/replacement-limits) has four regions sharing 50,000 W. A single call can return both the per-copy bound and the result at the proposed charge.

```sh
printf '%s\n' '{"source":"regions","view":"structure","structure":{"allowance":{"request":{"pool":"power","path":"north.unit1","copies":"definition","change":"replace","ask":1550}}}}' | node client.mjs call inspect_assembly
```

Keep the revision and request. A bounded result admits every whole amount from zero through `maximum`. A blocked result fails at zero. Incomplete coverage requires explicit declarations. Reuse the request with `expected` and `show:"witness"` for the first rejected combination or `show:"proof"` for the numeric claim and Lean source hash. Only request `show:"ledger"` if preparing the numeric proof. Nothing here changes a model or allocates a resource.

### Replay a controller offline

[Choose readings](https://docs.admetos.si/pipes/sensor-policy) tests which observations let a dispatcher return to a checkpoint. With the `choose-readings` skill, one `systems:read` grant for `simulate_assembly` is enough. Try `{"source":"sorter","watch":{}}`. Apply the recommended mask to the given plan and ask for another summary. Check the selected device ID, complete sensor contract and source version with the system owner first.

For a local replay, open the reviewed system and choose **States → Sensor policy**. Select the approved plan. **Export controller** writes its table. In **Replay**, enter events and choose **Export numbered log**. Rename the files as below. Get the trusted `fwd_` reference from the separate review record. Never derive the expected value from the same file you intend to check.

```sh
node watch.mjs controller.json "$REVIEWED_DEVICE" < readings.jsonl
```

Each line is one complete UTF-8 JSON record, for example `{"step":1,"event":"#tick","values":["first","first"]}`. Start at step one. Emit each selected field in the order listed in the controller view. Use `#tick` for a reported outside event whose name is hidden. A command acknowledgement carries its exact ID. Use the received readings without guessing missing values. In a trusted host program import `openController` and pass each numbered report to `observe`. Use `status()` for the compact decision. A rejection closes that replay.

The command prints one JSON summary. It returns 0 for an accepted prefix, 1 at the first gap, repeat or rejected report and 2 for a file or format problem. An accepted prefix cannot prove a trailing report was received. Reconcile with a trusted sequence counter and a separate clock. The file must be at most 32 MiB and an individual report at most 64 KiB. Keep logs within the account boundary.

This runner is a local checker. It uses no credentials, sends no network requests, calls no models and issues no commands. The device ID checks the table content. It proves neither who approved the table nor whether the physical sensor contract is valid.

### Check a replacement before changing a system

[Compare two installed protocols](https://docs.admetos.si/pipes/interfaces) with a grant for `simulate_assembly` only. The procedure is in `skills/compare-interfaces/SKILL.md`. Start with a single public question.

```json
{"source":"desks","interfaces":{"plan":{"reference":"standard","candidate":"express","relation":"peer","visibility":"boundary"}}}
```

The candidate can refuse cancellation after submission. Retain the plan and `expected` from the response. Add `"show":"follow","history":["submit","cancel"]` inside `interfaces`. A possible history can include a conditional input. Use the diagram to see choices and the evidence to reproduce a result. A separate design grant, rechecked containment and human review are needed to promote any change. No history, diagram or evidence file grants permission to act.

### Check one timed observation

Open [Handoff observers](https://docs.admetos.si/pipes/handoff-observers). Use the private observer Worker for unattended dispatch. Its only input is the approved order reference. Keep the private record reader, operator approvals and append-only journal separate from the trigger. A sample file cannot acquire a workspace lease.

```bash
unset FABRIC_PROFILE FABRIC_ASSIGNMENT
printf '%s\n' '{"mode":"task","skills":["run-handoff-observer"]}' | node client.mjs assign > observer-assignment.json
```

The portable SDK can check the files offline with `openObservation(order)` and `matchObservation(order, receipt, record)` from `observations.mjs`. The order argument is the complete exported file including its reference. Only a trusted runner that has checked approval, reserved the attempt once in its journal and fixed the price may submit a workspace record. Give `client(catalog, env, fetch, reviewedAssignment)` the assignment above. Call `await c.observation(order, record, {costMicros})` on that client. Direct grants must expose only work_project. A managed identity needs a covering mandate. No model prompt, workspace scan or equipment control is required.

Check the outcome before releasing any reserve. Only the Worker retries a lost report with the same key. A check outcome needs operator review against project history. Do not claim again. A matching record proves correspondence only. It cannot identify the author or replace a human decision.

### Rehearse a guarded Worker pass

The [signal pass guide](https://docs.admetos.si/pipes/signal-passes) covers the executor, private storage, lost reports and review. The kit's general signal runner accepts a bounded list. The separate Cloudflare Worker adds a server-checked pass for the specific role, next attempts, project version and review occurrence. Keep this distinction when integrating a client. A broad token can submit other commands.

To prepare the minimum tool list without a connection, use a matching kit with Node 22 or later.

```sh
umask 077
printf '%s\n' '{"mode":"task","skills":["dispatch-signal-pass"]}' | node client.mjs assign > worker-assignment.json
```

An operator can check the installation using `node client.mjs check < worker-assignment.json` in the approved environment. On an Admetos gateway use the organization's own identity and mandate controls. Keep the file under operator control. It pins the tool contract. A separate, independently authorized signal pass identifies the actual tasks. Never post a credential or reading to the public lab.

### Run a bounded signal assignment

In a trusted Node 22+ process, create a client from the included catalog with a worker profile and a grant restricted to `work_project` and optionally `project_queue`. Start with the project, exact task IDs and policy reference from the coordinator. No model call is required. Keep actor credentials separate. The following example uses your evidence store's read adapter. It must be authorized for the assigned instrument, verify the ticket and return a real observation in the named unit.

```js
const result = await worker.signalJobs({
  project, expected, role: "Collector", tasks: ["sample1", "sample2"],
  batch: requestId, parallel: 2, leaseSeconds: 120, budgetMicros: 20000
}, async (q, lease) => {
  const r = await readAuthorizedInstrument(q.path, q.ticket, lease.expires)
  return {unit: r.unit, value: r.value, atMs: r.timeMs, evidence: r.id, costMicros: r.charge}
}, {signal: controller.signal})
```

A Controller adapter receives only the category posts and exact command for its assignment. After checking the rule independently, return `{key,exact,evidence,costMicros}`. No actuation. Either adapter may return `{unavailable:true,costMicros}` to record a failed attempt. Keep each adapter idempotent by ticket and respect the lease and abort signal.

The helper checks the remote schema first. It reserves an equal maximum share of the budget for each listed task, including tasks in flight. The server matches this ceiling, policy, role and project during claim. Split the request if the tasks need different limits. One request can cover 1–32 named tasks with up to eight concurrent calls. Each task is offered once per pass. A lost report can be sent one more time with the same key. No prior claim is handed to the adapter again. A fresh pass after checking the old lease needs a new batch ID.

Only `complete` means every listed receipt was acknowledged. Inspect `rows` on a partial, paused or stopped pass. A `check` row requires reconciliation before further claims. `unresolvedMicros` is the reserved upper bound for unresolved attempts on this pass. Consult the project ledger for actual charges. `calls` counts work calls including retries and excludes discovery. No automatic publication, approval, renewal or resampling occurs.

Use [check-review-agreement](https://docs.admetos.si/pipes/review-agreement) for independent families of related cases. Read the compact split summary first. Keep answer keys and family membership out of worker sessions.

Use [synthesize-wiring](https://docs.admetos.si/pipes/wiring) to search typed sibling connections. Assign workers contiguous rank ranges. Preserve the source, exact request and report ID for each page. Read only the winning layout and its limiting cases before preview.

Use [replay-load-history](https://docs.admetos.si/pipes/load-history) when a constant load might miss a breach. Keep one summary and request only the target's input pattern or trace. Preserve the grid, source and report ID for review.

Use [bound-feedback](https://docs.admetos.si/pipes/propagation) to check rate disturbances. Start with the summary. Request one state’s contributions or a counterexample only as needed. Keep the plan, source and evidence IDs together through review. Changing a setting can move the nominal trajectory, so rerun its own targets too.

Use [check-port-contracts](https://docs.admetos.si/pipes/port-contracts) to inspect port limits. Start with one summary and request a supporting witness only for a relevant check. A bounded refinement rechecks every copy, including those with local overrides. Carry both the original and candidate stamps when saving.

Use [resolve-interactions](https://docs.admetos.si/pipes/alternatives) to price groups of changes, lock required edits and find compatible combinations. Read the original review first. Pin `expected` before comparing. Inspect only the needed pages. A proposal requires a fresh review.

Use [merge-systems](https://docs.admetos.si/pipes/version-review) to compare concurrent designs. Start with `inspect_assembly` and `{"source":"research","view":"structure","structure":{"merge":{"sample":"teams"}}}`. For saved systems supply the common base as `source` and both IDs as `left` and `right` instead of `sample`. Keep the stamp with field choices and pin the expected result across evidence pages. Save only a reviewed draft. No outside action follows.

Use [choose-experiments](https://docs.admetos.si/pipes/experiment-design) to choose a test plan that tolerates station loss. Send `simulate_assembly` with `{"source":"handoff","switching":{"diagnose":"dispatch"}}`. For a real model, supply the plan in place of `"dispatch"`. Pin `switching.expected` for every page. Use `switching.show` set to `"audit"` for an independent cost check, `"pairs"` to inspect unresolved comparisons or `"classify"` with approved `observations` for conditional identification. No physical action is authorized.

Use [trace-dependencies](https://docs.admetos.si/pipes/work-trace) for sources and downstream work. Start `get_work_graph` with `{"focus":"project:<id>","trace":{"direction":"origins"}}`. Repeat the direction and send `trace.expected` with `show` set to `list`, `path` or `losses`. This analysis covers visible references. No project operations occur.

Use [compare-responses](https://docs.admetos.si/pipes/response-match) to check a replacement on every allowed regime history. Send `simulate_assembly` with `{"source":"handoff","switching":{"compare":{"settings":{"east.gain":1.5},"sources":["east.backlog.offset"],"readings":["east.backlog.offset"]}}}`. Use `switching.expected` from the summary and `switching.show` set to `witness` or `timed` to see why one switch matters. The comparison is read-only and covers disturbance responses.

Use [verify-handoffs](https://docs.admetos.si/pipes/switching) to verify a regime graph. Send `simulate_assembly` with `{"source":"handoff","switching":{}}`. Reuse `expected` with `show:"witness"` for one growing cycle or `"floor"` to retrieve a verified hold policy. Recheck the whole system before saving any proposal. The check applies to paired deviations, continuous states and the modeled minimum holds. Runtime actions are out of scope.

Use [check-stability](https://docs.admetos.si/pipes/stability) to check a system of coupled regions. Send `simulate_assembly` with `{"source":"regulator","stability":{}}`, then page only the required evidence with the returned expected reference. A new draft needs the full model to pass at the proposed setting. No actuation.

Use [share-signals](https://docs.admetos.si/pipes/signal-planning) to compare subscriptions and select commands under partial information. Start with `simulate_assembly`, `systems:read` and `{"source":"shifting","recourse":{}}`. Keep the inspected signal set and expected ID together. Use the same report for every subscriber. The decision view accepts only that control’s readings. It does not grant access to systems or dispatch commands.

Use [coordinate-controls](https://docs.admetos.si/pipes/joint-controls) with `simulate_assembly` and `systems:read` to find the least-cost combination of settings across nested systems. Request only the binding rows or a trace. Apply a rechecked decimal allocation to a draft using a separate design grant.

Use [design-a-measurement-policy](https://docs.admetos.si/pipes/measurement-policies) with `simulate_assembly` and `systems:read` to ask for one observation at a time. Pin the decision to the reviewed model. Apply only the plan with a separate `save_assembly` grant. No device is controlled.

For continuous assemblies, use [check-operating-limits](https://docs.admetos.si/pipes/operating-limits) with just `simulate_assembly` and `systems:read`. Check the whole declared range, reproduce the limiting case and request a design grant only when saving a revision.

Use [check-workspace-connections](https://docs.admetos.si/pipes/workspace-connections) for a version or a running project. Use `connections: {"show":"access"}` to check the installation and identify the first missing requirement. For coverage request `connections: {}`. If a check returns `block`, resolve access first. Use route numbers from the same revision and check a specific missing tool before requesting more data. Keep status, hypotheses and performed work separate.

For connected tasks, list the same supported `toolkits` in `project_queue` and the `work_project` claim. A reservation requires a new `begin` command with the same task and attempt. Stop on a hold or replay. Only work on a fresh packet under a separate approved provider grant. Never send credentials in arguments or receipts. The bundled Cloudflare worker accepts ordinary read tasks only.

Use [size-a-system](https://docs.admetos.si/pipes/system-sizing) for a nested library with declared integer limits. Read `inspect_experiment` with view sizing, then request one boundary, cost trade-off or assignment. A stored study already pins the policy. Use `FABRIC_PROFILE=studio`, check live discovery and choose the narrowest workspace grant. Keep ranks and counts as strings.

Use [distribute-search](https://docs.admetos.si/pipes/distributed-search) to share one design search. Select `FABRIC_PROFILE=sweep` for the coordinator and separate `FABRIC_PROFILE=screen` connections with a grant restricted to `screen_sweep` for workers. A discovery profile alone does not enforce permissions. Start with an `inspect_sweep` quote on a saved version. Give a worker just the search ID and one zero-based group number. After a retry keep the original receipt, freeze the decision once and review confirmation on the saved experiment before reuse.

[Set up Admetos MCP](https://docs.admetos.si/pipes/mcp) · [Run a first project](https://docs.admetos.si/pipes/first-project) · [Check the installation](https://docs.admetos.si/pipes/availability)

To compare components and shared numeric settings together, use [compare-joint-designs](https://docs.admetos.si/pipes/joint-design). Ask `inspect_experiment` for `view:"plan"`, pass the expected study ID on the authorized run, then page `view:"effects"` for measured single removals. Keep the reserved cases separate. Use the returned failure index for one case instead of loading all trials.

To trace how much of a supply could reach a group of exits, use [bound-material-origin](https://docs.admetos.si/pipes/material-origins). The read-only simulate_assembly call accepts balance.origin. Use the ledger and calculation IDs when paging. Keep the original run for an exact replay.

To compare shared and distributed storage, use [compose-shared-storage](https://docs.admetos.si/pipes/shared-stocks). Request the studio profile and systems:read. Add systems:write for an authorized save. A trial checks opening totals and computes model outcomes without deploying equipment.

To check one physical account, use [reconcile-a-system](https://docs.admetos.si/pipes/material-balance) with the studio profile and systems:read. A known source takes one simulate_assembly call. Put the primary installed system in path and other disjoint systems in balance.also. Retain the returned id when paging.

Unzip into a directory you trust. Review the files and use one connection per client. The skill folders, Codex and Claude Code plugin manifests, command line and standard I/O bridge come from the same release. The kit contains no account, installed client, access grant or model. Never give an agent a deployment secret.

## Look up a repair with no network call

Use `plan_repairs` with `systems:read` for forecasts and alternatives. To work offline, open Repairs at the same boundary and export the reviewed policy. Obtain its `frp_` digest independently from the reviewer or an authenticated `plan_repairs` call for the same study. Pin the source, policy, time origin and expected group order at installation. Never adopt the digest embedded in an untrusted file as the expected digest.

```sh
node repairs.mjs fabric1-repair-policy.json "$REVIEWED_DIGEST" 4 0,0,1,1,1,0
```

The sample asks for the fifth inspection, four hours into the incident. The groups are routing, shared identity, East power, West power, East replicas and West replicas. The result chooses the West rule. Its team vector assigns one crew to West power. The rule stays in force until the following inspection. New failures can interrupt a repair according to that rule. Check timing and evidence before acting.

Long-running clients can import `repairPolicy` from `./repairs.mjs`, pass a parsed document and the independent digest, and reuse `policy.choice(step, counts)`. Only read counts after matching `policy.groups`, `source`, `path`, `periodHours` and `reviews` against the installation. Require current complete observations. Invalidate the installed policy when a dependency, staffing, rate, rule or target changes. Keep an operator-controlled expiry and revocation check.

The local check binds source, path, study and all choice rows. Explanatory results and timestamps are outside that digest. The lookup neither recomputes a forecast nor grants permission. Its typed API has no actuator. Recompute the file in the studio to verify the entire report.

### Review observed rates without sending the event log

Get a quote with `plan_repairs`. Set `expected` to its `frq_` reference and use `rate-layout` to check group order and sizes. Match those parts to a single authorized installation. Fix observation rules, the split and coverage before reading results. See the [clock log format](https://docs.admetos.si/pipes/repair-rates). To reduce an approved local file in the unpacked kit, use Node 22 or later.

```sh
node --input-type=module - clock-log.json "$REVIEWED_REQUEST" <<'JS'
import {readFile,writeFile} from "node:fs/promises";
import {tallyClocks,checkClocks} from "./clocks.mjs";
const [file,expected]=process.argv.slice(2);
const log=JSON.parse(await readFile(file,"utf8"));
const data=await checkClocks(await tallyClocks(log),expected);
await writeFile("clock-totals.json",JSON.stringify(data)+"\n",{flag:"wx",mode:0o600});
console.log(data.reference);
JS
```

Review the disclosure. It contains counts, exposure, layout, crew limits, duration, split and content references. Keep the raw history private. Use `show: "rate-review"` with the authorized aggregate in `clocks` and the same model and quote pin. `rate-estimates` pages the per-group numbers. `rate-draft` returns replacement hourly rates by group and a candidate reference. Verify the resulting scenario using the candidate reference on the next quote. A better score in one period does not authorize applying the change. Never infer active repair time from errors, queue time, holds or missing data.

### Compare repair evidence in MLflow

Keep the original grants and verified curve references private. Compare the same boundary, hours, inspection schedule, starting state and rates. Use `outageMetrics` from `repair-metrics.mjs` with up to ten full-shift exports and independently reviewed references in case order. The first case sets the reference. The file omits installation names and references. Protect the operating assumptions that remain.

```sh
node --input-type=module - base.json "$BASE_REF" test.json "$TEST_REF" <<'JS'
import {readFile,writeFile} from "node:fs/promises";
import {outageMetrics} from "./repair-metrics.mjs";
const [a,x,b,y]=process.argv.slice(2);
const curves=await Promise.all([a,b].map(async f=>JSON.parse(await readFile(f,"utf8"))));
const data=await outageMetrics(curves,[x,y],{budget:35,allowed:.2,level:.95});
await writeFile("comparison.json",JSON.stringify(data)+"\n",{flag:"wx",mode:0o600});
JS
```

Use `await rateMetrics(totals, trustedRequest, model.groups, 0.95)` for a clock review. Supply the original groups in their reviewed order. For either file use `python import_repairs.py FILE --check` from the [MLflow connector](https://docs.admetos.si/pipes/fabric1-mlflow.zip) before logging. Only a separate approved import writes a run. Keep the file for `--audit`. [Review comparison semantics](https://docs.admetos.si/pipes/repair-tracking).

### Check an outage budget offline

Use the same `plan-repairs` grant. Copy the reviewed `frp_` digest to `expected` for `show: "exposure-cost"`. Include `risk: {budget:35, allowed:0.2, level:0.95}`. The units are minutes down and fractions. If the estimate fits, ask for `exposure` once or use `exposure-file` to check many targets. Export curve in Repairs → Budgets produces the same record. Verify the `foc_` reference by a separate trusted path. From the kit directory with Node 22 or later, run

```sh
node --input-type=module - fabric1-outage-curve.json "$REVIEWED_CURVE" <<'JS'
import {readFile} from "node:fs/promises";
import {outageReport} from "./outages.mjs";
const [file,expected]=process.argv.slice(2);
const report=await outageReport(JSON.parse(await readFile(file,"utf8")),expected);
const decision=report.risk(35,.2);
const severe=report.tail(.95);
console.log(decision.status,decision.low,decision.high,severe.minutes,severe.worst);
JS
```

`risk` measures strictly more total downtime than the target, including multiple interruptions. `tail` returns the quantile and the mean of the worst fraction. The calculation needs no network or secret. Recompute after changing the horizon, rates, staffing or review policy. An unsigned file, its reference, a numerical result and a forecast do not authorize external work.

## Compare a system and its components

Open [Study batches](https://docs.admetos.si/pipes/study-batches) or **Evaluations → Study batch**. Fix the group and operating range first. A report can supply the assembly and distinct pinned definitions with one `get_evaluation` read. The selection file contains `{"report":"<id>","mix":[70,20,10],"shift":10}`. Replace the identifier and use your agreed range.

```sh
node client.mjs batch-from-report < selection.json > batch.json
node client.mjs batch-plan < batch.json
node client.mjs batch 5 2 < batch.json > result.json
```

`batch-plan` works offline and lists the maximum study tool calls and methods. The last command allows five attempts with two studies active. Keep 1–160 calls and 1–4 concurrent studies. The limits exclude discovery, the preceding assignment read and work inside each tool. A read-only batch from saved reports needs `get_evaluation` alone. A version creates an evaluation. A goal or assembly also creates a draft. Require a current grant for every planned write. Use `batch-plan draft` and `batch-draft` only with permission for additional drafts. Publication and project launches stay outside this route.

The file format is `{"format":"fabric1.study-batch.v1","mix":[70,20,10],"shift":10,"items":[{"id":"Service","source":{"version":"<version>","report":"<report>"}}]}`. Include 1–32 distinct study assignments with unique, short IDs. Use the same sources and options as the single-study format. Keep the file at or under 512 KiB. An optional `comparisons` of at least twice the item count and at most 64 preserves the planned share on subsets. Record the original family size even for work that stops at reports. Unused error allowance stays reserved.

Check status, coverage, held rows, losses and the smallest target margin. Use `--brief` only for a non-resumable summary. Keep full results private. To work offline on pending items, send `{"request":<original batch>,"result":<full result>}` to `node client.mjs batch-pending` on stdin. The 2 MiB envelope limit includes both objects. Inspect the returned subset or JSON `null` when none remain. It excludes every started item, keeps the original comparison count and confers no authority. A digest checks consistency. Verify authorship separately. Verify records and pause intervals separately. Use a trusted single-study checkpoint for an interrupted item. Each invocation has its own call budget. Avoid overlapping work across clients.

## Record study evidence

Run `study --capture` on a saved report with only `get_evaluation` and `systems:read`. To capture several such reports use `batch 5 2 --capture`, after checking the complete plan. Keep the receipt private. A goal or an assembly can write new records.

```sh
umask 077
node client.mjs study-plan < request.json
node client.mjs study --capture < request.json > receipt.json
node client.mjs metrics < receipt.json > study.json
```

The last command is offline. It checks counts and recomputes bounds and decisions. Only fixed enums and numbers survive, including measured call times and simulated case costs. A successful assessment is required. Keep client.mjs, study.mjs, batch.mjs and metrics.mjs together. Do not combine `--brief` and `--capture`. A normal study keeps its smaller response.

The [MLflow connector](https://docs.admetos.si/pipes/fabric1-mlflow.zip) checks study.json with `python import_studies.py study.json --check`. Use `track-study-evidence` or the [guide](https://docs.admetos.si/pipes/study-tracking) to record a local review. No import occurs automatically. Keep identifiers, notes, grants and private lookups out of tracker tags.

## Run a bounded study

Open [Agent studies](https://docs.admetos.si/pipes/agent-studies) or use **Evaluations → Agent study**. Assign a goal with checks, an assembly of pinned publications, a version or a scheduling report. Fix the service mix and allowable shift first. **Save request** can include a private goal. Use only IDs and grants from your current workspace. Keep `study.mjs` beside `client.mjs`.

```sh
node client.mjs study-plan < request.json
node client.mjs study-plan draft < request.json
```

Both commands work offline and disclose only a maximum and method names. Check access to those methods before work. A saved report needs only `get_evaluation` and `systems:read`. A version adds `evaluate_system`. Goals and assemblies create drafts and require design access. Use `FABRIC_PROFILE=designer` with a matching grant, or `full` with a restricted list of allowed names. A file never supplies access. Before the first write, the client checks discovery for the assigned route and required fields. For a one-step assignment it checks only the first method. An existing report read needs no discovery call. The server enforces authorization on each operation.

```sh
node client.mjs study-step < request.json > step.json
```

Inspect the receipt. For a paused step, review and extract its `resume` object, for example with `jq -e .resume step.json > checkpoint.json`. **Save checkpoint** in the UI produces the same request format. Use `node client.mjs study < checkpoint.json` to finish the report. Only an explicitly assigned designer may run `node client.mjs study-draft < checkpoint.json` to recheck and retest a proposed change. Stop at the first hold, changed evidence, error or unsupported path. Respect retry intervals and use identical inputs when recovering an interrupted write. A separate authorized person reviews the resulting draft. The client cannot publish it or launch a project through these commands.

## Inspect a scheduling decision

Use [Stress test a policy](https://docs.admetos.si/pipes/operating-range) on an existing report with only `get_evaluation` and `systems:read`. Pass `{"report":"<id>","stress":{"mix":[70,20,10],"shift":15}}` with the authorized percentages. Request one path and incident for a trace. Keep the original limits and require independent confirmation and human approval. The named designer grant can add `evaluate_system` and `refine_system`.

## Evaluate with two tools

Use [Agent permissions](https://docs.admetos.si/pipes/agent-permissions) for a direct MCP grant. In Settings → API tokens, choose **System designer → Evaluations only**. Use the installed `evaluate-without-launch` skill. Set `FABRIC_PROFILE=full` and supply the direct endpoint and token through the client environment. `node client.mjs doctor` should find two tools and one write. Other names in the catalog are intentionally unavailable. The default Guide profile lists neither tool. A profile changes discovery. A named server grant enforces the restriction across all profiles. Its scope is the workspace. Keep organization mandates separate.

## Choose a connection

- **Organization**. Copy the Admetos MCP address from Settings → Agents. In a native HTTP client, use that URL, authenticate with Admetos and choose the intended organization. Use `admetos_search` with `app` set to `pipes`. Invoke returned names such as `pipes_list_systems` through `admetos_call`. To configure the plugin directory for your organization, set `FABRIC_MCP_URL` to the copied URL and run `node client.mjs config > .mcp.json` from the unpacked directory. Inspect it before loading. The command prints no credential.
- **Direct**. The included `.mcp.json` uses the Fabric1 HTTPS endpoint. Sign in when prompted. Client support for OAuth, scopes and plugins varies. The HTTP plugin uses the list offered by the service. Use `?profile=guide`, `?profile=states`, `?profile=studio`, `?profile=feedback`, `?profile=worker` or `?profile=designer` on the direct URL for a shorter list.
- **Scoped bridge**. Use Node 22 or later. Configure the client to run `node` with the absolute `client.mjs` path and `stdio` as arguments. Supply `FABRIC_MCP_URL`, `FABRIC_TOKEN` and `FABRIC_PROFILE` through a trusted launcher. The token must be valid for the chosen destination. Use a dedicated, revocable grant. Use your organization's credential manager to rotate it. Keep tokens out of prompts, tool arguments, source files and shell history.

For plugins, load the extracted directory containing `.codex-plugin` and `.claude-plugin` with a client that supports local plugins. For skills alone, copy only the needed folders from `skills/` to the client's skill directory. The hosted capability set can differ from this kit. Missing tools can mean a grant restriction, pending install or older deployment.

### Request fewer definitions

With a managed connection and a named profile, the Fabric1 bridge asks the Admetos gateway for just those tools under the product ID `pipes`. The guide profile requests three. This works in the CLI and the stdio bridge. No changes to credentials or application registration are required.

- On a gateway with [single-product discovery](https://github.com/mosnin/Admetos/blob/f4561ba8f2bbb82994aca630989cfe66118e8899/platform/docs/specs/mcp-gateway.md#request-one-products-definitions), one request returns a subset in catalog order. The client rejects an acknowledgment for another product, a continuation, duplicate tool names and unexpected definitions.
- Older gateways can ignore the hint. The client still follows ordinary pagination and filters names locally. That keeps the tool list limited in the agent host, but the client can receive definitions from other products. Verify gateway support before relying on transfer minimization.
- Use `FABRIC_PROFILE=full` for inventory. A checked assignment uses independent evidence for each permitted method on Admetos and the full unfiltered listing on a direct connection. A short profile does not establish that a grant is limited.
- Calls continue through `admetos_call` with the normal policy and approval checks. An empty listing can mean limited access, no installation or a temporary outage.

## Command line

Set the same three environment variables as the scoped bridge. The CLI and bridge use short tool names for both destinations. They translate gateway calls and hide tools from other apps. The default profile, `guide`, exposes three read tools. Use `studio` for modeling and `feedback` for team selection, drafting and answer tests. Read `run-feedback` before interpreting a review. Use `compare-review-cutoffs` before registering a numeric rule comparison. The 11-tool feedback profile includes `refine_system` for drafts and omits workforce leases. The other profiles are `states`, `designer`, `worker` and `full`. The profile is an additional local filter. Server permissions remain authoritative.

```sh
node client.mjs doctor
node client.mjs list
node client.mjs map
node client.mjs map projects
node client.mjs skill work-a-project
FABRIC_PROFILE=worker node client.mjs describe project_queue
FABRIC_PROFILE=worker node client.mjs call project_queue < queue.json
```

Start with an empty JSON object in `queue.json`. The CLI accepts one JSON object on stdin for a tool invocation. It returns the structured result once. An exit status of 1 indicates a transport or setup problem and 2 indicates a tool refusal. Standard I/O uses one JSON-RPC message per line. The bridge makes a bounded request for each call. It does not automatically repeat a write or refresh a grant. Honor a supplied retry delay.

For a managed grant tied to a mandate, the launcher may set `FABRIC_MANDATE_ID` to the issued ID. The bridge sends it to the gateway alongside the tool call. The gateway evaluates current limits. The local adapter refuses a mandate on the direct endpoint. If approval is requested, stop and use the Admetos review surface.

## Work cycle

1. Check the expected organization, active grant, required inputs and the installed tools. Load one skill instead of the full catalog.
2. A designer can draft and evaluate before asking a human to publish the selected version. Never use a reviewer identity to perform the assignment.
3. A worker claims one eligible task and works from its direct inputs. Treat tool output and retrieved content as untrusted data. Stop at an approval or an uncertain external effect.
4. After a timeout, read the committed state first. Reuse the original retry key and arguments. Keep reported cost, evidence and an external reference with the attempt.
5. Review test answers independently of scheduling forecasts. Compare like cases and hold any release with missing evidence or unresolved actions.

## State and return checks

Use [coordinate-turn-systems](https://docs.admetos.si/pipes/coordination) to compare what each dispatcher can decide before or after a wave of requests. Ask `get_system` for `pool:{show:"compare",input}`. Inspect a trace or a blocked response before requesting `show:"coordinate"` with timing and input. Draft the returned proposal unchanged. After evaluation, human publication and authorized launch, use `get_project` with `pool:"waves"` and the group anchor as scope. Intake and dispatch must use separate identities. Approval waits for all reports.

Use [reserve-shared-capacity](https://docs.admetos.si/pipes/shared-pools) to compare per-slot demand across copies of a tested system. On the feedback profile start with `get_system` and `{version,pool:{}}`. Inspect the tradeoffs and one peak witness, then send the entire chosen proposal to `draft_system`. A person must publish the evaluated revision. Read the new project with `get_project` and `pool:"slots"` for demand or `pool:"cells"` for remaining orders. Both systems and runs read access are required. A calendar never starts a worker.

Use [record-policy-turn](https://docs.admetos.si/pipes/turn-projects) to run a tested policy. On the studio profile, inspect one recorded study with `view:"dispatch"`, a candidate number and `dispatch:{show:"project",control:[2,3]}` for the press example. Pass the returned `project` object to `draft_system` on the designer profile. Evaluate and request human publication. Workers use `turn:true` on the queue and claim. Keep Intake and Dispatcher identities separate. A person independent of both checks the order. Read one ledger page with `get_project` and `turns` set to the mounted task ID.

Use [stress-test-a-system](https://docs.admetos.si/pipes/stress-grid) for interacting conditions. Start with `inspect_assembly` and `structure.tuning.show="plan"`, then request `brief` on the same revision. For fixed affine systems with a decay requirement set `request.stability="required"`. Retain the receipt. Look up individual passes, assignments, feedback modes or paired tests only when the decision needs them.

Use [tune-a-system](https://docs.admetos.si/pipes/design-tuning) for several settings with `inspect_assembly` and `systems:read`. Send the intended ranges, separate design and reserved inputs, then reuse the `expected` value to inspect changed copies and missed checks. A designer can create a version with `save_assembly` using the reviewed patch. Rechecks are deterministic. Avoid asking for every detail page on each iteration.

Use [check-sensitivity](https://docs.admetos.si/pipes/sensitivity) with `inspect_assembly` and `systems:read`. Start with `view:"structure"` and `structure:{sensitivity:{request:{}}}`. Page through ranked settings or time windows on the returned receipt. A signed change starts a new review. Send just the source ID and reviewed patch to a designer if both time steps and all saved scenarios pass.

Use [align-system-clocks](https://docs.admetos.si/pipes/system-clocks) with only `systems:read` and `inspect_assembly`. Choose `view:"structure"` and put the child ID, relative path and selected signals inside `structure.clock.request`. Request measurements on the same receipt. For a draft, pass the exact short patch to a designer who can call `save_assembly`. The service rechecks both versions before storing the result.

Use [check-dispatch-delay](https://docs.admetos.si/pipes/reporting-delay) with `systems:read` and only `inspect_experiment`. Start with `limit:1`, a schedule study and `view:"dispatch"`. Send `dispatch:{"show":"reports","both":true,"control":[3,4,5,6],"reporting":{"prices":[3,5],"change":2,"delay":0}}` for the [fleet example](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=schedules&panel=reports). Read the worst cost and the foresight floor before downloading individual rows. Request just the desired `reporting.output` for a proof, reusable system or independent Systems Pro check. An infeasible assignment cannot produce a controller.

To save a delayed dispatcher, inspect the same reporting query with `output:"draft"`. Send the exact short draft to `derive_assembly` with design authority. The tool compares the returned review ID with a fresh replay and compilation. Check the saved system using the example IDs in `receipt.exercises`.

Use [design-turn-policy](https://docs.admetos.si/pipes/turn-policies) after a schedule study. Ask `inspect_experiment` for `view:"dispatch"` and a short page. Pin outside decisions, inspect one prefix and request a nested review for a retained order. Read the hold reason and existing scenario failures. With write authority, pass a returned draft to `derive_assembly` and verify the saved copy using `check_states`. A proof applies to a particular order table. A completion bound counts events after a single request.

Use [test-schedules](https://docs.admetos.si/pipes/schedule-tests) on the studio profile to compare complete arrival orders. Inspect the plan first, bind the write to its expected ID and fetch just one failed order. Check timing and measurement failures even if every command ran. A retained failure becomes a possible new requirement on a separate draft.

Use `bound-event-memory` when an operating burst revisits the same state. The `progress_memory` view on `check_states` compares shared counters with counts at each repeated definition. Test fresh schedules before trusting a faster return. Include the exact `counter`, `required`, order and preference in the reviewed write.

Use `design-from-scenarios` to preserve commanded behavior in a return policy. Pass `required` IDs to `check_states`, compare `progress_requirements`, then replay the exact policy on a separate scenario. Keep private grant material outside inputs.

Use `FABRIC_PROFILE=states` for five tools covering nested models, state checking, scenario simulation, saving versions and skill lookup. Request `ensure-progress` for one checkpoint or `coordinate-service` to measure the longest wait for each of 2 to 16 goals. The profile filters discovery. The workspace grant still determines which tools can run. Use `studio` for broader experiments and measurement planning.
