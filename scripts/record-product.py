"""Rebuild the Fabric1 engineering map with a reviewed Product Pro checkout.

From the repository root run PRODUCT_PRO=/path/to/product-pro python3
scripts/record-product.py [--write]. The input is a reviewed Git revision.
Never use this to infer production identity, owner approval or field success.
"""
import copy
import hashlib
import json
import os
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/product"
BASE = "88f079db8059844064a5842f092f9744f1389d0e"
REV = "719e241a35f63f5de08db504258879f45419f6ed"
DATE = "2026-12-28"
OWNER = "mosnin/Pipes"


def git(*args, root=ROOT):
    return subprocess.check_output(["git", "-C", str(root), *args])


def at(commit, path):
    return git("show", f"{commit}:{path}")


def read(path):
    return json.loads(at(BASE, "docs/product/" + path + ".json"))


def rendered(value):
    return json.dumps(value, indent=2, ensure_ascii=False) + "\n"


def catalog():
    # platformIndex is the same executable contract as map discovery and export.
    source = at(REV, "src/domain/product/map.ts")
    body = source + b"\nconsole.log(JSON.stringify(platformIndex()));\n"
    return json.loads(subprocess.check_output(["node", "--input-type=module-typescript"], input=body))


def check(condition, message):
    if not condition:
        raise ValueError(message)


def repo_link(path):
    check(path in TRACKED, "Unresolved source at " + REV + " " + path)
    return f"https://github.com/{OWNER}/blob/{REV}/{path}"


def revise(critique, source, change, recheck):
    global book, board
    book = bp.revise(book, research)
    board = book["current"]
    board["response"] = dict(critique=critique, reference=source, change=change, recheck=recheck)


def fact(key, path, finding, *, test=None, challenged=None, consequence=None):
    entry = {"kind": "source", "pass": "first", "revision": REV,
             "reference": repo_link(path), "finding": finding}
    if challenged:
        entry.update({"pass": "deep", "challenges": challenged, "test": test, "consequence": consequence})
    research["facts"][key] = entry


def part(key, name, area, placement, job, acceptance, failure, path, needs, owner="Fabric1"):
    marker = "impl_" + key
    fact(marker, path, job)
    n = board["nodes"].setdefault(key, {"facts": []})
    n.update(name=name, area=area, job=job, requirement=job, owner=owner, needs=needs.split(),
             acceptance=acceptance, failure=failure, placement=placement, basis="source", horizon="Now")
    n["facts"].append(marker)
    if key not in research["required_nodes"]:
        research["required_nodes"].append(key)


def area(slug, path, needs, acceptance, failure, key=None, where="context", owner="Fabric1"):
    row = AREAS[slug]
    node = key or slug.replace("-", "_")
    check(slug not in LINKS, "Duplicate area " + slug)
    LINKS[slug] = node
    part(node, row["title"], row["group"], where, row["description"], acceptance, failure, path, needs, owner)
    board["nodes"][node]["boundary"] = row["boundary"]


def journey(key, role, trigger, goal, path, proof, stop, resume, question, yes, advance, no, hold,
            transfers=()):
    flow = dict(role=role, trigger=trigger, goal=goal, steps=path.split(), proof=proof, interruption=no,
                stop=stop, resume=resume, choice=question, branches={
                    "Yes": dict(evidence=yes, action=advance), "No": dict(evidence=no, action=hold)})
    flow["transfers"] = [dict(step=k, owner=board["nodes"][k]["owner"], carry=data,
                              return_to=target, fallback=fallback) for k, data, target, fallback in transfers]
    board["flows"][key] = flow
    if key not in research["required_flows"]:
        research["required_flows"].append(key)


def support(key, role, owner, start, finish, failure, resume, reason, flows, nodes, operations):
    board["support"][key] = dict(role=role, owner=owner, start=start, finish=finish, failure=failure,
                                 resume=resume, reason=reason, flows=flows.split(), nodes=nodes.split(),
                                 operations=[o[0] for o in operations])
    for name, surface, path, operation, state in operations:
        research["operations"][name] = dict(surface=surface, reference=repo_link(path), revision=REV,
                                             operation=operation, state=state)


def platform():
    revise("The first map treats the system planner, queue, graph and evaluator as future work.",
           "Pipes " + REV + " and the compiled product map",
           "Trace designs into a versioned project, test-only grants, observed outcomes and reviewable changes.",
           "Compare original workflow editing with nested composition, including hold and recovery paths.")
    board.update(question="How can people and agents model a system, test a change and reuse a reviewed result?",
                 control="Start with an isolated model or a single procedure. Keep the original result as a reference.",
                 risk="An attractive simulation can hide broken evidence, an overloaded fleet or an unauthorized effect.")
    for key, node in board["nodes"].items():
        node.update(horizon="Now", area="Operations", requirement=node["job"])
    area("workflows", "src/components/editor/EditorCanvas.tsx", "library",
         "Graph and table agree on the saved steps.", "Invalid edges or stale saves need correction.", "editor", "direct")
    area("templates", "src/domain/templates/catalog.ts", "account",
         "A template creates a separately editable draft.", "Missing bindings prevent a safe run.", "library", "direct")
    area("systems", "src/domain/cloud/catalog.ts", "library",
         "Published references pin the reviewed plan and workflow versions.", "An untested or conflicting version is held.", "system", "direct")
    area("routing", "src/domain/cloud/paths.ts", "system",
         "Every reachable path has unambiguous inputs.", "Competing inputs or an unguarded action block drafting.")
    area("rules", "src/domain/cloud/rule.ts", "routing",
         "Typed values take their declared branch without a worker.", "A missing or mistyped value stops the rule.")
    area("exchange", "src/domain/cloud/exchange.ts", "system",
         "The receiving workspace reviews a fresh draft.", "Unsupported effects and unbound references require repair.")
    area("procedures", "src/domain/cloud/procedures.ts", "exchange",
         "Human checkpoints survive the translation.", "Incompatible procedure semantics block import.")
    area("builder", "src/domain/cloud/synthesis.ts", "system",
         "A bounded candidate has named roles and testable acceptance conditions.", "Unreviewed proposals cannot run.", "plan", "direct")
    area("models", "src/domain/services/system_graph.ts", "account",
         "A version resolves its component references.", "Invalid structure prevents publication.", "models", "specialist")
    area("memory", "src/domain/memory/service.ts", "editor",
         "Reusable context follows workspace permissions.", "Review stale context and sensitive strings before reuse.")
    area("composition", "src/domain/cloud/hierarchy.ts", "system routing",
         "Instance measurements retain local task identity and pinned sources.", "References, limits or boundary ports conflict.", where="direct")
    area("projects", "src/domain/cloud/projects.ts", "system",
         "One launch key identifies one project and one immutable version.", "Stale revisions and exhausted budgets block work.", where="direct")
    area("runs", "src/domain/runs/service.ts", "editor",
         "A run replays the selected graph version.", "An invalid receipt cannot advance the run.", "run", "direct")
    area("reviews", "src/domain/cloud/runtime.ts", "run projects",
         "Only a permitted person can authorize or reconcile the task.", "A rejection stops downstream work.", "approval", "direct")
    area("loops", "src/domain/loops/service.ts", "run",
         "The objective advances within its limits.", "A stopped or exhausted objective remains on hold.")
    area("limits", "src/domain/cloud/envelope.ts", "composition",
         "Shared prerequisites are counted once on each reachable route.", "A shortfall lists the limiting resources.")
    area("simulations", "src/domain/cloud/evaluation.ts", "plan",
         "The held-out comparison retains counterexamples and uncertainty.", "The control or a reachable route misses the target.", "evals", "direct")
    area("answers", "src/domain/cloud/benchmark.ts", "evals",
         "Trials retain separate baseline and candidate scores.", "Retuned or reused evidence cannot count as fresh.")
    area("replay", "src/domain/observed/replay.ts", "run",
         "A recorded decision can be compared without replaying effects.", "Unobserved paths stay unknown.", "replay")
    area("priorities", "src/domain/cloud/learning.ts", "projects",
         "Fresh evidence justifies a scheduling proposal.", "Changed timings invalidate an earlier suggestion.")
    area("outcomes", "src/domain/cloud/evidence.ts", "projects",
         "The observed review is separate from a simulation.", "Missing participation records cannot demonstrate independence.")
    area("schedules", "src/domain/triggers/authority.ts", "editor",
         "A scheduled start rechecks authority.", "Withdrawal or expiry blocks future work.")
    area("fleet", "src/domain/cloud/transaction.ts", "projects",
         "Claims respect role, remaining budget and parallelism.", "A lost external receipt stays uncertain.", "fleet", "direct")
    part("reconcile", "Reconcile interrupted work", "Execution", "context",
         "Match a receipt to its attempt without repeating an effect.", "One reconciliation is recorded.",
         "Unconfirmed external work stays on hold.", "src/domain/cloud/runtime.ts", "fleet")
    part("capacity", "Fleet sizing", "Evidence", "specialist",
         "Estimate shared role capacity under arrival bursts and retries.", "Record the proposed pool sizes and failed deadlines.",
         "A modeled forecast cannot guarantee throughput.", "src/domain/cloud/capacity.ts", "fleet evals")
    part("tests", "Bounded test access", "Execution", "context",
         "Allow only the reviewed test window and project count.", "A consumed or expired allowance stops new trials.",
         "A test-only grant cannot start an ordinary project.", "src/domain/cloud/testing.ts", "answers")
    part("forecast", "Evaluate rule changes", "Evidence", "context",
         "Compare recent routing choices with a proposed field rule.", "Show differences, errors and uncovered cases.",
         "Data reused for tuning requires new evidence.", "src/domain/cloud/shadow.ts", "rules answers")
    part("votes", "Repeated decisions", "Evidence", "context",
         "Compare one or several samples under the same budget.", "The vote policy retains a strict majority threshold.",
         "Repeated mistakes can be correlated.", "src/domain/cloud/vote-study.ts", "answers")

    journey("handoffs", "System designer", "Two services depend on the same reviewed result.",
            "Reuse a published component and control which result crosses its boundary.",
            "system composition routing limits projects approval",
            "Pinned versions, exact ports and per-instance costs.", "Do not substitute the most recent draft.",
            "Resolve the port or budget conflict and evaluate a new composition.",
            "Can both instances finish inside the limit?", "All active paths have compatible ports and budget.",
            "Submit the composed version for review.", "An exit is ambiguous or exceeds a cap.", "Keep the old release in use.")
    journey("routing_review", "Service lead", "A classification agent disagrees with reviewed outcomes.",
            "Choose between an agent, a majority and a typed rule.",
            "system routing rules answers tests votes forecast outcomes evals",
            "Held-back score and a separate fresh-case result.", "Stop when a grant expires.",
            "Get a new test decision and use independent cases.", "Does the change improve the service?",
            "Fresh gains cover regressions and added cost.", "Request a release decision.",
            "A policy changed while testing or an important group regressed.", "Retain the control and isolate the affected cases.")
    journey("load_review", "Fleet operator", "A team has a queue of repeated objectives.",
            "Check that a schedule fits role limits.", "memory schedules loops projects fleet capacity priorities outcomes",
            "A repeatable workload, pool settings, limitations and observed outcomes.", "Pause future dispatch.",
            "Check stale leases, reproduce the workloads and confirm the new timing evidence.",
            "Can the team meet its deadline?", "The modeled pool fits the target and cost ceiling.",
            "Pilot a limited release and measure it.", "A burst lacks enough reviewers.", "Reduce concurrency or reschedule the work.")
    journey("interchange", "Procedure owner", "A procedure exists in another tool.",
            "Rebuild a reviewed draft in the receiving workspace.", "procedures exchange handoff system evals approval",
            "A validated plan, mapped bindings and human review.", "Never execute an imported claim of approval.",
            "Check references and re-evaluate in the receiving workspace.", "Did the translation preserve the intended controls?",
            "The task owner verifies all gates and inputs.", "Publish only after evaluation.",
            "A step has no supported equivalent.", "Map it to a manual step or leave it outside the system.")
    support("delivery", "System operator", "Fabric1", "A source or schedule changes",
            "A replacement remains traceable to its prior version.", "An estimate is stale or a receipt is missing.",
            "Compare the original version and recover the current lease.", "A running service has ongoing capacity and change decisions.",
            "handoffs routing_review load_review interchange", "tests votes forecast capacity composition",
            [("pin_component", "Systems", "src/domain/cloud/hierarchy.ts", "Pin component versions and ports", "versioned"),
             ("trigger_policy", "Schedules", "src/domain/triggers/authority.ts", "Check the trigger principal", "conditional"),
             ("test_grant", "Evaluations", "src/domain/cloud/testing.ts", "Limit trial authority", "reviewed"),
             ("capacity_check", "Agents", "src/domain/cloud/capacity-calendar.ts", "Recheck burst capacity", "modeled")])


def models():
    revise("A procedure map omits nested physical systems and the difference between simulation and measurement.",
           "System Studio, the decision engine and the measurement project checks at " + REV,
           "Map model assembly, numerical and discrete checks, alternative designs, and the return of a reviewed finding.",
           "Confirm the calibration hold, explain two conflicting observations and trace the result across two boundaries.")
    area("studio", "src/domain/studio/assemble.ts", "account",
         "The same component can be reused with an independent instance path.", "Unresolved symbols or invalid units prevent execution.", where="direct")
    area("states", "src/domain/studio/states.ts", "studio",
         "The check returns a bounded result or a trace of the violation.", "A truncated search is inconclusive.")
    area("scenarios", "src/domain/studio/scenario.ts", "states",
         "An event trace and the continuous response share a clock.", "Unresolved event order requires a finer run.")
    area("reliability", "src/domain/studio/failure/network.ts", "studio",
         "Repeated references to one cause are counted together.", "Check common causes and independence assumptions.")
    area("architecture", "src/domain/studio/architecture/analysis.ts", "reliability",
         "The selected architecture is challenged under reserved conditions.", "A failing holdout leaves the design on hold.")
    area("calibration", "src/domain/studio/calibration/profile.ts", "studio",
         "Retain admitted parameters and separate validation records.", "An ambiguous fit cannot establish one true parameter set.")
    area("experiments", "src/domain/studio/study.ts", "studio",
         "A study can be replayed against the stored version.", "A failed refinement or drift check remains visible.")
    area("decisions", "src/domain/studio/decision/policy.ts", "studio",
         "Choose a common action or identify the worst-case cost of more information.", "If the budget or model set fails, hold.")
    area("measurement-projects", "src/domain/cloud/measurement-plan.ts", "decisions projects",
         "One verified review exits each funded path.", "Unexplained readings stop the project.", where="context")
    area("study-history", "src/domain/studio/service.ts", "experiments",
         "The study links to the exact source and any derived copy.", "A replay mismatch prevents reuse.")
    area("study-review", "src/domain/cloud/study-review.ts", "study_history projects",
         "An unconfirmed test retains its qualification in the review.", "Review alone cannot clear a failed holdout.")
    part("resource_proof", "Resource proof", "Evidence", "specialist",
         "Check additive resource obligations against the reference kernel.", "The calculation matches the declared demands.",
         "The proof excludes physical accuracy and authorization.", "kernels/resource/README.md", "limits")
    part("experiment_export", "MLflow study export", "Evidence", "elsewhere",
         "Import reviewed numerical records into a selected tracking store.", "Local identifiers connect accepted rows to a study.",
         "An untrusted endpoint or unreliable record must be rejected.", "connectors/mlflow/README.md", "experiments", "Tracking operator")
    part("trial_reader", "Private trial reader", "Execution", "elsewhere",
         "Match the assigned conditions to a tenant-specific R2 object.", "The reading carries an object version.",
         "A missing, malformed or mismatched object supplies no reading.", "workers/observations/index.ts", "measurement_projects", "Workspace evidence owner")
    part("merge", "Result merge", "Execution", "automatic",
         "Pass one mutually exclusive result to a consuming system.", "Record the selected source with zero extra leases.",
         "Competing inputs cannot be merged.", "src/domain/cloud/runtime.ts", "routing")
    fact("nested_check", "tests/unit/measurement-project.test.ts",
         "A result link passes a note. A wait-only link withholds it. Neither grants permission for an external action.",
         challenged="impl_merge", test="Mount twice and reject before the result is joined.",
         consequence="Keep independent approvals for effects.")
    board["nodes"]["merge"]["facts"].append("nested_check")
    fact("lease_race", "tests/unit/cloud-load.test.ts",
         "Eight competing readers receive one eligible lease and three duplicate reports produce one charge.",
         challenged="impl_fleet", test="Use disposable local Convex and separate tenants.",
         consequence="Separate observation offers in both queue selection and claim handling.")
    board["nodes"]["fleet"]["facts"].append("lease_race")
    fact("model_limit", "docs/product/review/measurement-projects.json",
         "All eight example paths were reached. A discrepancy stops the project even with retry budget.",
         challenged="impl_decisions", test="Check closed boundaries, gaps and analytical rack traces.",
         consequence="Treat numerical consistency as evidence within the declared model only.")
    board["nodes"]["decisions"]["facts"].append("model_limit")

    journey("modeling", "System engineer", "A coupled process has unexplained transitions.",
            "Follow a component through continuous and discrete changes.", "studio states scenarios experiments study_history study_review",
            "Versions, units, traces, reserved cases and the original failed assertions.", "Keep the last validated design.",
            "Replay both steps, isolate the first divergence and commission review.", "Can the proposed change be defended?",
            "The reserved conditions and both step sizes agree.", "Derive a candidate for review.",
            "The design fails a reserved condition.", "Retain the event and its counterexample.")
    journey("design_trade", "Architect", "Several installations share a capacity limit.",
            "Choose an architecture and price shared obligations.", "studio reliability architecture experiments composition limits resource_proof",
            "Named shared causes, selected design, reserve totals and risk assumptions.", "Do not substitute an unvalidated design.",
            "Recheck the fixed selection against reserved demand.", "Does the proposal fit?",
            "Reliability and resource checks both clear their declared limits.", "Record a candidate and its operating assumptions.",
            "One cause or coupled obligation exceeds its limit.", "Find the limiting route or rework the design.")
    journey("measure", "Trial reviewer", "Several explanations fit the same observations.",
            "Identify one action every remaining model can support.", "studio calibration decisions measurement_projects fleet trial_reader approval merge composition",
            "Digest, conditions, original trial references and a separately reviewed note.", "Keep conflicting evidence in the ledger.",
            "Validate resets and units before considering a new project.", "Is the reading explained and verified?",
            "An admissible action remains and a person accepts the original records.", "Return the note to the parent.",
            "No model explains a reading or a trial cannot be verified.", "Stop without changing equipment.",
            [("trial_reader", "Assigned request, project slot and conditions", "project observation receipt", "Report missing evidence or use a separately authorized manual record.")])
    journey("tracking", "Experiment owner", "An independent reviewer needs study measurements.",
            "Transfer a chosen run without exporting the whole project.", "experiments study_history experiment_export study_review",
            "One source version, reviewed numerical export and import receipt.", "Withhold unapproved fields.",
            "Check the source, destination and row counts before another import.", "May this evidence leave the workspace?",
            "An authorized recipient and permitted data are identified.", "Use the selected local connector.",
            "The destination or data classification is unclear.", "Keep the original record local.",
            [("experiment_export", "Reviewed evidence file and local manifest", "experiment comparison", "Use the original study and review the recipient.")])
    support("assurance", "Reviewer", "Workspace evidence owner", "A new trial or study arrives",
            "The recipient can explain the source and uncertainty.", "A record cannot be independently confirmed.",
            "Reopen the original evidence and keep the hold.", "Calibration, planning and observation require distinct checks.",
            "modeling measure tracking design_trade", "studio calibration trial_reader measurement_projects resource_proof",
            [("pin_source", "Studio", "src/domain/studio/release.ts", "Freeze assembly content", "versioned"),
             ("match_record", "Private worker", "workers/observations/index.ts", "Check a trial against the assigned conditions", "optional"),
             ("check_measurement", "Project", "src/domain/cloud/measurement.ts", "Compute compatible models", "local decision"),
             ("compare_steps", "Experiment", "src/domain/studio/pairs.ts", "Repeat at a second resolution", "diagnostic"),
             ("verify_reserve", "Route limits", "src/domain/cloud/envelope.ts", "Combine active resource obligations", "per route")])


def connected():
    revise("A public example can be mistaken for proof that an organization is connected.",
           "Pipes operator checks, account handoffs, grant lifecycle and delivery receipts at " + REV,
           "Distinguish the workspace, shared references, private projections and operator checks.",
           "Hold the rollout on differences. Exercise a changed grant, an unavailable projection and a rejected receipt.")
    part("gateway", "MCP gateway", "Operations", "elsewhere",
         "Delegate an authorized call through the installed application identity.",
         "The grant covers the organization, operation and effect.", "Missing authority stops the call.",
         "public/.well-known/admetos-app.json", "account", "Admetos")
    part("agents", "Agent builder", "Design", "context",
         "Plan edits and review proposals before applying them.", "The operator can compare the change.",
         "A conflict leaves the source intact.", "src/domain/services/agent_builder.ts", "editor")
    part("handoff", "Reviewed handoff", "Design", "context",
         "Transfer a reviewed design for implementation.", "The recipient sees the reviewed revision.",
         "Missing bindings must be resolved by the recipient.", "src/domain/services/handoff_export.ts", "editor")
    part("controls", "Workflow controls", "Design", "context",
         "Check workflow policy, limits and stops.", "The current policy is checked before dispatch.",
         "A stop switch prevents the next action.", "src/domain/rails/gate.ts", "editor")
    area("access", "src/lib/admetos/flow.ts", "", "Issuer, session and selected organization agree.",
         "A revoked membership requires a new sign-in.", "account", "elsewhere", "Admetos Accounts")
    area("workspace", "src/components/shell/workspace-menu.tsx", "account",
         "The active organization and its settings are visible.", "Account selection is incomplete.", "settings", "direct")
    area("governance", "src/domain/permissions/grants.ts", "account",
         "Each grant has bounded authority and can be withdrawn.", "Expired or paused grants stop future work.", where="direct")
    area("protocol", "src/lib/mcp/cloud-tools.ts", "account",
         "A scoped request returns one authorized result.", "A role or a discovered tool alone conveys no authority.", "skills", "agent")
    area("operator", "src/app/api/admin/release/route.ts", "settings governance",
         "The release review reports configured, unavailable or withheld evidence.", "Missing evidence keeps the integration unverified.", where="specialist")
    area("graph", "src/domain/cloud/topology.ts", "run",
         "A selected version resolves to its scoped dependencies.", "Recent history can be incomplete.", "map", "direct")
    area("monitoring", "src/domain/cloud/metrics.ts", "run",
         "The trace and delivery history can be correlated.", "A local event is not a remote receipt.", "telemetry", "direct")
    part("updates", "Live updates and notifications", "Operations", "direct",
         "Surface the selected workspace activity using the operator preferences.",
         "A quiet preference suppresses sound.", "Refresh on connection loss.", "src/components/shell/activity.tsx", "settings")
    part("projection", "Private graph projection", "Operations", "specialist",
         "Project scoped opaque links for optional Neo4j traversal.", "Only authorized topology is synchronized.",
         "Use the authoritative workspace graph during an outage.", "src/lib/admetos/graph.ts", "map")
    part("sharing", "Admetos work sharing", "Operations", "context",
         "Grant and withdraw external references to project tasks.", "The shared reference is scoped to the current generation.",
         "A withdrawn reference must no longer identify the task.", "src/domain/cloud/sharing.ts", "map projects")
    part("delivery", "Admetos event delivery", "Operations", "automatic",
         "Track published metadata through outbox and acknowledgment.", "A delivered event has a destination receipt.",
         "The consumer is offline or the record remains pending.", "src/lib/admetos/outbox.ts", "telemetry")
    part("audit", "Audit export", "Administration", "specialist",
         "Verify a signed, filtered activity record with the pinned key.", "The reviewer can independently check the export.",
         "An absent signing key cannot establish authenticity.", "src/lib/audit/signing.ts", "governance")
    part("edge", "Dedicated fleet worker", "Execution", "agent",
         "Claim read-only tasks through the assigned workspace identity.", "The receipt acknowledges the leased attempt.",
         "Ambiguous receipts require reconciliation.", "workers/fleet/index.ts", "fleet skills")
    board["nodes"]["skills"]["needs"] = ["gateway"]
    fact("public_check", "scripts/check-deployment.mjs",
         "Anonymous discovery and a matching registration do not establish a configured session provider or event delivery.",
         challenged="impl_operator", test="Compare public contracts with the installation report.",
         consequence="Keep preview and organization rollout evidence separate.")
    board["nodes"]["operator"]["facts"].append("public_check")
    journey("rollout", "Organization administrator", "A workspace asks to enable dispatch.",
            "Confirm the identity boundary and operational evidence.", "account settings governance audit operator delivery",
            "Organization selection, grant limits, operator report and delivery receipt.", "Keep new dispatch disabled on a mismatch.",
            "Repeat the operator review on the intended deployment.", "Can this workspace safely enable service?",
            "Accounts, grants, storage and delivery are verified.", "Record the owner decision for the exact deployment.",
            "The public or authenticated evidence is incomplete.", "Retain the last known working configuration.",
            [("account", "Organization choice and validated sign-in response", "selected workspace release review", "End the session and restart at Accounts.")])
    journey("share", "Workspace owner", "A partner needs to inspect a task.",
            "Check a shared task and withdraw the reference.", "projects sharing map delivery telemetry projection",
            "Allowed metadata, destination acknowledgment and withdrawal state.", "Suspend publication on a scope difference.",
            "Reconcile the original task and the latest generation.", "Does a current grant allow this relationship?",
            "The target and source agree on the allowed reference.", "Use the scoped link.",
            "The reference was withdrawn or delivery is incomplete.", "Return to the authoritative project.")
    journey("dispatch", "Fleet lead", "An external agent needs one assignment.",
            "Limit the agent context and honor a revoked grant.", "gateway skills governance fleet edge reconcile",
            "The assignment, current lease and one receipt.", "Stop on a failed authorization.",
            "Check the grant, original key and ledger before retrying.", "Can the caller claim the task?",
            "The worker is authorized and the lease is current.", "Return the current packet only.",
            "No lease is available or the grant expired.", "Back off or ask the operator to review access.",
            [("gateway", "Installed application, exact tool and mandate when required", "claim response in the assigned project", "Return an authorization or capacity hold.")])
    support("trust", "Administrator", "Admetos and Fabric1", "An operator checks a production rollout",
            "Access and delivery are independently verified.", "A valid manifest coexists with an unconfigured service.",
            "Review identity, deployment flags, storage, grants and event receipts separately.",
            "A public sample cannot carry workspace authority.", "rollout share dispatch", "audit delivery operator sharing edge",
            [("access_check", "Release", "scripts/check-deployment.mjs", "Compare deployed capabilities", "operator check"),
             ("check_grant", "Settings", "src/domain/permissions/grants.ts", "Recheck the current membership", "workspace scoped"),
             ("share_reference", "Graph", "src/domain/cloud/sharing.ts", "Publish or withdraw a task reference", "opt in"),
             ("sign_history", "Audit", "src/lib/audit/signing.ts", "Sign redacted activity", "key required")])


def challenges():
    revise("A design that clears named cases can still amplify an unexpected combination of changes.",
           "Nested response studies and the production package review at " + REV,
           "Trace a new failure through design selection, a separate confirmation and an exact regression check.",
           "Reproduce the failing shock, verify minimality and compare isolated skill files to the source package.")
    area("transients", "src/domain/studio/response/run.ts", "studio",
         "Test both signs of a disturbance in physical units.", "A small observed response can conceal a large internal excursion.")
    area("resilience", "src/domain/studio/resilience/run.ts", "transients experiments",
         "Repeat selection on the same expanded cases for every design.", "Keep a failure on a reserved case separate from tuning.")
    part("regression", "Regression proof", "Evidence", "specialist",
         "Reproduce all known rejections with the fewest tested cases.", "The kernel checks the selected cover and all smaller subsets.",
         "A screen cannot replace independent tests or prove a physical model.", "src/domain/studio/resilience/proof.ts", "resilience")
    fact("adverse_case", "docs/product/review/resilience.json",
         "A joint shock takes the chosen design past its distance limit. A new choice passes the reported reserved cases.",
         challenged="impl_resilience", test="Verify the rejected set, fresh cases and physical trajectories independently.",
         consequence="Return an inconclusive result if a disturbance was already used to select a design.")
    board["nodes"]["resilience"]["facts"].append("adverse_case")
    fact("trace_scope", "tests/unit/server-package.test.ts",
         "A development server can serve local files missing from a production trace.",
         challenged="impl_skills", test="Compare the traced package against the complete skill catalog and permitted asset list.",
         consequence="Hold distribution on an omitted skill, a private file or an unexpected bulk asset.")
    board["nodes"]["skills"]["facts"].append("trace_scope")
    journey("challenge", "Reliability engineer", "One disturbance changes many internal states.",
            "Find the smallest acceptable change among the ranked designs.", "studio transients resilience regression study_history study_review",
            "Version, targets, test signs, rejected set, confirmation results and the exact finite proof.", "Keep newly discovered failures.",
            "Reopen the pinned study, run every candidate on the same cases and reserve a fresh combination.", "Does the final choice survive confirmation?",
            "Independent combinations and numerical step checks agree.", "Submit the evidence for separate review.",
            "The choice fails on a new case or the check is incomplete.", "Hold the design and preserve the failed case.")
    support("repeat", "Reviewer", "Fabric1", "A second operator reproduces a claim",
            "The recorded cases, release and skill package can be identified.", "An omitted test or asset changes the review.",
            "Rebuild from the named version and compare before repeating the test.",
            "Reviewers need the exact inputs and the right instructions.", "challenge dispatch rollout", "resilience regression skills",
            [("cover_case", "Studies", "src/domain/studio/resilience/screen.ts", "Select the smallest rejection screen", "finite cases"),
             ("trace_package", "Release", "scripts/server-package.ts", "Check every server file trace and bundled skill", "local build")])


def revision_control():
    revise("A passing headline can conceal an unobserved failure, a suppressed obligation or a change in who receives a result.",
           "Version impact, loop activation, hidden-state and timed-response evidence at " + REV,
           "Separate sensing from response and a proposed change from the outcomes actually observed after release.",
           "Compare two occurrences, reproduce a missed obligation, verify the recipient set and recover an interrupted cohort.")
    area("upgrades", "src/domain/cloud/upgrade.ts", "composition limits",
         "The reviewer can identify the changed occurrence and the parent that would be drafted.",
         "A stale review, changed pin or missing port blocks the change.")
    area("adoption", "src/domain/loops/follow-up.ts", "loops replay",
         "Before and after cohorts follow the recorded activation at a common trigger mix.",
         "Incomplete admissions or unresolved outcomes limit the comparison.")
    area("placement", "src/domain/studio/placement/search.ts", "studio transients",
         "Compare a certified graph assignment with the local numerical test and channel outages.",
         "A hidden mode or untested loss precludes a robustness claim.")
    area("timing", "src/domain/studio/temporal/monitor.ts", "studio scenarios",
         "Trace one response to its triggering occurrence, deadline and deciding samples.",
         "Keep an unfinished deadline open. A silent condition cannot count as tested.")
    part("review_channels", "Channel review team", "Evidence", "context",
         "Delegate model, placement, numerical and operating checks against the pinned source.",
         "Each specialist can find the original instance and identify the scope of the result.",
         "A proposed channel is not permission to install it.", "src/domain/cloud/placement-plan.ts", "placement projects")
    for key, node, path, finding, test, consequence in [
        ("mutable_parent", "upgrades", "docs/product/review/upgrades.json",
         "Across 81 replacements, the modeled result pairs agreed with the simulated deliveries.",
         "Separate wait edges, result edges, branch exclusions and automatic merges.",
         "Inspect the root context and publish one parent at a time."),
        ("mixed_runs", "adoption", "tests/unit/loop-adoption.test.ts",
         "A correction after review can change an admission journal.",
         "Correct a reviewed run before approval and check that the activation is refused.",
         "Repeat the paired rehearsal with current evidence."),
        ("hidden_mode", "placement", "docs/product/review/placement.json",
         "Checking reachability alone can miss a cancelling pair of tank levels.",
         "Compare structural price, exact rank and replay of a hidden displacement.",
         "Keep graph and local physical conclusions separate."),
        ("trigger_loss", "timing", "tests/unit/system-studio-timing.test.ts",
         "Meeting every displayed deadline can coincide with fewer triggering samples.",
         "Compare a revised drive with its source at both sampling resolutions.",
         "Hold confirmation when exposure falls and retain the original counterexample.")
    ]:
        fact(key, path, finding, challenged="impl_" + node, test=test, consequence=consequence)
        board["nodes"][node]["facts"].append(key)

    journey("instrument", "Instrumentation lead", "Several nested stocks share a single reading.",
            "Identify a hidden change and commission a channel review.", "studio transients placement review_channels projects approval",
            "State order, channel costs, matching, local rank, replay, outages and model revision.",
            "Retain the hidden direction and its conditions.", "Reopen the same model and repeat the affected channel tests.",
            "Does the proposed panel justify further review?",
            "The required graph, numerical and outage checks support a proposal.", "Commission an independent review.",
            "An invisible direction remains or the search is incomplete.", "Keep the witness and revise the allowed locations.")
    journey("deadline", "Test engineer", "Aggregate limits pass despite a late recovery.",
            "Propose a change without hiding the original timing failure.", "studio scenarios timing experiments study_history study_review",
            "Per-instance signals, clock, trace origin, deciding samples and exposure in both designs.",
            "Keep inconclusive prefixes separate from violations.", "Extend the trace or rerun the same trial and clock.",
            "Can the reviewer repeat the timing improvement?",
            "Independent cases and clock checks agree without lost activation.", "Request review of the candidate.",
            "A response fails, a trigger disappears or the clock changes the decision.", "Retain the counterexample and hold the design.")
    journey("replace", "System owner", "A released child changes which teams can receive a finding.",
            "Upgrade just one occurrence while protecting sibling projects.", "composition upgrades limits evals answers approval projects",
            "Old and new pin, root projections, result routes, limits and parent evaluations.",
            "Keep the existing parent and active projects pinned.", "Rerun impact on current versions and recheck the selected ports.",
            "Does this parent qualify for publication?",
            "Responsibilities, permitted results, answers and limits have been reviewed.", "Submit the immediate parent for a human decision.",
            "A recipient, test, resource limit or revision is unresolved.", "Hold the change at this boundary.")
    journey("verify_loop", "Operations owner", "A standing procedure has a proposed replacement.",
            "Compare matched starts and follow the admitted work.", "loops replay adoption run outcomes telemetry",
            "Rehearsal pair, approval, immutable activation, trigger mix, costs and recorded outcomes.",
            "Keep the activated cohort separate from later runs.", "Resume with the activation identifier and check missing outcomes.",
            "Is the observed comparison interpretable?",
            "Both windows are complete with comparable triggers.", "Review the observed difference with its limitations.",
            "The cohort is incomplete or the trigger mix has no support.", "Withhold a performance conclusion.")
    support("revision", "Release reviewer", "Workspace owner", "An operator proposes a correction",
            "The reviewer can reproduce the baseline, change and limits of a claim.",
            "The replacement alters exposure, ownership or evidence.", "Return to the pinned source and request a fresh comparison.",
            "Proposals and operational evidence need distinct controls.", "instrument deadline replace verify_loop",
            "placement timing upgrades adoption review_channels",
            [("rank_panel", "Studio", "src/domain/studio/placement/rank.ts", "Test local channel rank", "operating point"),
             ("trace_deadline", "Study", "src/domain/studio/temporal/case.ts", "Recompute one stored case", "one clock"),
             ("scope_change", "Library", "src/domain/cloud/upgrade.ts", "Project a replacement to the root", "one path"),
             ("compare_cohorts", "Loop", "src/domain/evals/delivery.ts", "Compare delivery at common weights", "observational")])


def coordination():
    revise("A local success can conceal starvation, missed commands or a lost answer in another system.",
           "Two-site service traces, finite-game checks, team feedback and paired cutoff evidence at " + REV,
           "Distinguish recurring service from one good trace and a favorable replay from fresh evidence.",
           "Compose two reviewed labs, break the command schedule and take an apparent delivery improvement to new cases.")
    area("feedback", "src/domain/cloud/feedback.ts", "composition rules limits",
         "Trace a revision across frozen author and reviewer systems to the selected result.",
         "Hold a missing or exhausted answer. Do not publish a corrected result without checking its source.")
    area("cutoffs", "src/domain/cloud/cutoff-study.ts", "feedback answers",
         "Report unknown cases and compare the draft to its parent on new inputs.",
         "A stopped history cannot supply a later round. A fresh regression leaves the parent in place.")
    area("progress", "src/domain/studio/progress.ts", "states scenarios",
         "Verify a recurring checkpoint, all forced transitions and a separately replayed schedule.",
         "Retain an adverse path, a conflict or a partial search. None supports replacing the controller.")
    area("cycles", "src/domain/studio/service-cycle.ts", "progress",
         "Inspect every wait bound and the observable decisions at the shared resource.",
         "A sibling can keep a team waiting. Recheck individual obligations in the full system.")
    part("observer", "Local service register", "Evidence", "context",
         "Track the due condition for each occurrence and all synchronized events that move it.",
         "Forgetting the new memory restores the old transition relation and every inner register.",
         "A frozen child can retain a complete indicator while a condition is false.",
         "src/domain/studio/rotation.ts", "states")
    board["nodes"]["cycles"]["needs"].append("observer")
    for key, node, path, finding, test, consequence in [
        ("bad_review", "feedback", "docs/product/feedback.md",
         "A reviewer can replace a correct answer even if the replacement meets the deadline.",
         "Trace the price and recorded route on the fourth shipment from first choice to decision.",
         "Keep the independent baseline and the intermediate answer."),
        ("cutoff_loss", "cutoffs", "tests/unit/cutoff-study.test.ts",
         "Earlier acceptance can improve the recorded cases while losing on new shipments.",
         "Check a relaxed review, a stricter rule with missing rounds and an independent comparison.",
         "Preserve the unknown interval. Hold a candidate that loses on the new inputs."),
        ("unfair_path", "progress", "tests/unit/system-studio-progress.test.ts",
         "A safe state can be visited indefinitely without handing off a finished pair.",
         "Recheck both press controls with a required gauge measurement.",
         "Report elapsed time separately from event count and retain the missed gauge request."),
        ("starvation", "cycles", "tests/unit/system-studio-cycle.test.ts",
         "Two locally reviewed labs can starve one another. Both tested parent orders meet the state rules.",
         "Compare first and maximum waits, overlapping device reservations and all command expectations.",
         "Reject the grouped order under the handover scenario. Retain both event bounds and timed evidence."),
        ("frozen_child", "observer", "kernels/progress/Cycles.lean",
         "Completed rounds imply recurring visits under unbounded local progress.",
         "Freeze a child after its final visit and test every individual condition.",
         "Keep the individual predicates even with a reviewed round indicator.")
    ]:
        fact(key, path, finding, challenged="impl_" + node, test=test, consequence=consequence)
        board["nodes"][node]["facts"].append(key)

    journey("coordinate", "Systems engineer", "A shared device returns to the same physical state after service.",
            "Bound the longest gap for every team in a nested system.", "studio states observer progress cycles scenarios timing",
            "Source, occurrence order, controls, wait witnesses, command expectations and capacity.",
            "Preserve the original team contracts.", "Return to the original and compare another order against the same schedule.",
            "Can the revised order be applied to a draft?",
            "The exact transitions, individual conditions and requested handover pass.", "Keep a separate version for review.",
            "A goal starves, an external action changes or a command misses.", "Keep the first failing path and its trace.")
    journey("challenge_cutoff", "Fleet evaluator", "An earlier acceptance rule appears to improve a reviewed team.",
            "Separate a change in review cost from its effect on delivered answers.",
            "composition feedback limits answers cutoffs evals approval",
            "Parent and draft pins, decisions by round, unobserved cases, cost and fresh paired grades.",
            "Leave the released threshold unchanged.", "Resume at the original trial or authorize a fresh test for the exact draft.",
            "Should a person consider the change for release?",
            "The independent comparison supports the stated objective and the operating limits hold.", "Send the evidence for human review.",
            "An answer regresses, a needed round is absent or the test boundary changed.", "Keep the case and withhold the change.")
    support("service", "System reviewer", "Workspace owner", "A team proposes to change who gets service or review",
            "A reviewer can follow the setting to its effects at the enclosing system.",
            "A favorable local result hides a different recipient or a missed obligation.",
            "Reopen the original with the same input IDs, schedule and authority.",
            "Persistent obligations and finite observations need different evidence.", "coordinate challenge_cutoff",
            "feedback cutoffs progress cycles observer",
            [("service_proof", "Studio", "scripts/check-progress.mjs", "Check the saved proof and source", "one proposal"),
             ("visit_gap", "Studio", "src/domain/studio/service-cycle.ts", "Trace one longest wait", "one goal"),
             ("review_log", "Project", "src/domain/cloud/feedback-log.ts", "Inspect the decisive review", "one ticket"),
             ("paired_grades", "Evaluation", "src/domain/cloud/cutoff-study.ts", "Bound missing outcomes", "one threshold")])


def round_trips():
    revise("An accepted controller can miss another shift. A correct order can still be reported by the wrong team.",
           "Two-site counters, exhaustive turn permissions and replay of nested projects at " + REV,
           "Keep repeated visits, tested orders, authorized turns and signed-in decisions distinct.",
           "Repeat a shift, reserve two press turns and reject the last order in a four-cell project.")
    area("requirements", "src/domain/studio/requirements.ts", "cycles scenarios",
         "Replay every required command, check its response and report any cost in waits.",
         "Keep the first opposing pair. A silent or unfinished requirement cannot justify reuse.")
    area("event-memory", "src/domain/studio/counter.ts", "requirements observer",
         "Count actual firings per occurrence. Remove only the proposed memory and recover the original transitions.",
         "A counter that passes the selected shifts can still miss the next burst. Preserve the missed visit.")
    area("schedule-tests", "src/domain/studio/schedules/run.ts", "scenarios timing event_memory",
         "Run every declared order on the same designs at both resolutions and reopen the first failure.",
         "Hold an undecided result. Reusing a missed case in design ends its use as independent evidence.")
    area("turn-policies", "src/domain/studio/schedules/dispatch.ts", "schedule_tests",
         "Recover every viable order with the stated authority. Explain a forced loss by following external choices.",
         "A reachable unresolved outcome can leave feasibility unknown. Never remove an outside choice to improve the result.")
    area("turn-projects", "src/domain/cloud/turns.ts", "turn_policies projects composition approval",
         "Pin the study, replay the prefix after each receipt and pass only the selected reviewed transcript to its parent.",
         "Stop on a stale choice, mismatched evidence or refusal. Keep siblings and the source at their original versions.")
    part("policy_component", "Reusable dispatch machine", "Evidence", "context",
         "Fold prefixes with identical remaining choices into a reusable state machine.",
         "Replay retained and excluded orders against the exact folded machine.",
         "An instance can finish locally while another occurrence waits forever.",
         "src/domain/studio/schedules/component.ts", "turn_policies states")
    part("turn_transcript", "Order reconstruction", "Execution", "context",
         "Recover each local turn from the pinned policy and the accepted task results.",
         "Match reviewer, evidence, order and selected result to a specific occurrence.",
         "A planned slot or a worker receipt alone cannot establish a physical observation.",
         "src/domain/cloud/turn-log.ts", "turn_projects")
    for key, node, path, finding, test, consequence in [
        ("shift_conflict", "requirements", "tests/unit/system-studio-requirements.test.ts",
         "Identical observations can carry incompatible commands.",
         "Compare opposing decisions and an otherwise consistent request that prevents progress.",
         "Separate a contradiction at one visit from a path that starves a team."),
        ("memory_limit", "event_memory", "docs/product/review/event-memory.json",
         "All 288 tested sizes fit their selected requirements. None passed the longer twelve or mirrored shift.",
         "Repeat the probes under both service orders and compare independent counters.",
         "Report exactly which repeated demands a counter separates."),
        ("reserved_order", "schedule_tests", "docs/product/review/schedule-tests.json",
         "Eight of sixteen orders satisfy the press limit. Repeated testing of the same orders informs design.",
         "Reconstruct both resolutions and the pulse solution from the order alone.",
         "Keep later diagnostic rounds separate from initial exposure."),
        ("least_authority", "turn_policies", "scripts/verify-dispatch.mjs",
         "Permission to control the same number of turns can yield different viable orders.",
         "Compare every small choice table with an independent enumeration of permitted orders.",
         "Preserve all winning alternatives, unknowns and the named turns under external control."),
        ("dispatch_reuse", "policy_component", "tests/unit/studio-dispatch.test.ts",
         "A prefix can share a policy state only if the available continuations agree.",
         "Recompile the reduced machine and replay every order against the original table.",
         "Recheck service in the enclosing system before accepting a component."),
        ("worker_role", "turn_projects", "tests/unit/turn-worker.test.ts",
         "Intake and dispatch have different choices even when both can see a queue.",
         "Give a worker the wrong turn and retry a reported turn.",
         "Reject an unrelated report and preserve a single result for a repeated attempt."),
        ("local_order", "turn_transcript", "scripts/verify-turn-projects.mjs",
         "Four instances of one definition can produce different orders in the same project.",
         "Enumerate the four-cell outcomes and decline a review at each position.",
         "Keep a declined transcript unavailable to its parent.")
    ]:
        fact(key, path, finding, challenged="impl_" + node, test=test, consequence=consequence)
        board["nodes"][node]["facts"].append(key)

    journey("distinguish_visits", "Control designer", "One shift needs the same decision to change on a later visit.",
            "Determine which past events a reused subsystem needs to remember.",
            "studio cycles requirements event_memory scenarios schedule_tests",
            "Fixed service order, conflict witnesses, memory lower bound, observed events and all held-out results.",
            "Keep the unmodified machine and its histories.", "Reopen the missed visit and compare a local count with a shared count.",
            "Does the revised controller cover the selected demands?",
            "Every required exposure and response passes, and the service check holds.", "Keep the evidence and reserve a fresh order.",
            "Two demands remain indistinguishable or a fresh burst misses.", "Retain the failure and revise a separate draft.")
    journey("reserve_turns", "Scheduling engineer", "The operator can intervene at only two points in a shift.",
            "Keep the widest choice of tested orders within the agreed permissions.",
            "schedule_tests turn_policies policy_component states progress study_history",
            "Tested orders, reserved turns, rejected branches, folded states and the nested replay.",
            "Leave external turns unchanged.", "Replay the earliest uncontrollable branch or seek approval for different turns.",
            "Can another team reuse the machine under this agreement?",
            "All outside choices remain possible and the enclosing system meets its obligations.", "Save a pinned proposal for review.",
            "A forced loss, uncertain outcome or missing child obligation remains.", "Keep the branch and defer transfer.")
    journey("run_cells", "Cell supervisor", "Two plants use the same press policy twice each.",
            "Record and independently review four orders without mixing their evidence.",
            "study_history turn_projects fleet projects turn_transcript approval composition",
            "Study identity, policy, task receipt, occurrence, role, prefix and reviewer decision for each order.",
            "Keep failed and pending receipts local.", "Reopen the named occurrence at its last accepted turn and reconcile pending work.",
            "May the enclosing system use the order?",
            "Each selected receipt replays and a separate review accepts the transcript.", "Release only the declared output.",
            "A receipt is missing, a choice does not replay or a reviewer declines.", "Hold that output and show the exact stopping point.")
    support("turn_review", "Project reviewer", "Workspace owner", "An order is proposed for a shared process",
            "A reviewer can trace a proposed result back to the tested orders and each authorized choice.",
            "A change of actor, order or source invalidates the reconstruction.",
            "Recover the original study, inspect the affected prefix and resume under the recorded owner.",
            "Simulated timing and reported decisions provide different kinds of evidence.",
            "distinguish_visits reserve_turns run_cells",
            "requirements event_memory schedule_tests turn_policies policy_component turn_projects turn_transcript",
            [("required_walk", "Studio", "scripts/verify-requirements.mjs", "Compare a constrained policy", "one requirement set"),
             ("local_memory", "Studio", "scripts/verify-memory.mjs", "Compare repeated visits", "one occurrence"),
             ("explain_order", "Study", "src/domain/studio/schedules/rehearse.ts", "Reconstruct a schedule", "one order"),
             ("outside_choices", "Study", "src/domain/studio/schedules/strategy.ts", "Recover remaining alternatives", "one prefix"),
             ("turn_receipt", "Project", "src/domain/cloud/turn-decision.ts", "Validate a choice", "one assigned turn"),
             ("cell_review", "Project", "tests/unit/turn-projects.test.ts", "Replay a local order", "one transcript")])


def distributed_work():
    revise("A reusable controller can still overload a shared machine, lose an observation or run outside the agent's grant.",
           "Shared turn studies, grant restrictions and the bounded study client at " + REV,
           "Carry operating assumptions, permission scope, remaining calls and retained evidence across each boundary.",
           "Replay a joint commitment, change one observed request, exhaust a batch budget and repeat the import.")
    area("shared-pools", "src/domain/cloud/reservations/solve.ts", "turn_projects policy_component",
         "Align each installation to a common clock and recover its allowed orders and shared peak.",
         "An unmeasured load, undeclared overlap or incompatible order needs a new review.")
    area("coordination", "src/domain/cloud/coordinated/game.ts", "shared_pools",
         "Replay the same decision for equal histories and preserve every allowed future request.",
         "Keep a counterexample if a planner needs a request that the workers cannot yet observe.")
    area("operating-range", "src/domain/cloud/stress/assess.ts", "priorities evals",
         "Find the first missed path under a stated change of demand and compare both policies under that mix.",
         "Report a path without adequate evidence as unresolved. Keep the original limits for a retest.")
    area("grants", "src/domain/permissions/grants.ts", "account skills governance",
         "Compare the proposed tool list with effective permissions, then verify the issued identity.",
         "A smaller discovery response cannot authorize an action. Reject a revoked or unrelated grant.")
    area("agent-studies", "integrations/fabric1/study.mjs", "grants operating_range plan",
         "Retain the plan, completed calls, first shortfall and the remaining budget across a restart.",
         "Stop before unsupported writes or an unaffordable comparison. Resolve uncertain effects before retry.")
    area("study-batches", "integrations/fabric1/batch.mjs", "agent_studies composition",
         "Keep each study on its pinned target and honor the shared call, concurrency and error budgets.",
         "Show unstarted work separately. A passing parent cannot clear a failed child.")
    area("study-tracking", "integrations/fabric1/metrics.mjs", "study_batches telemetry",
         "Recompute the numeric record and distinguish measured client time from simulated performance.",
         "Quarantine mismatched totals and keep recording time separate from execution time.")
    part("study_import", "MLflow study history", "Evidence", "elsewhere",
         "Send validated numeric studies to a selected MLflow experiment with explicit operator action.",
         "Load the resulting measurements, phases and cases twice and compare counts.",
         "Block the import on invalid input and reopen the local evidence.",
         "connectors/mlflow/import_studies.py", "study_tracking", "MLflow operator")
    for key, node, path, finding, test, consequence in [
        ("equal_histories", "coordination", "scripts/verify-coordination.mjs",
         "A schedule picked after all requests are known can exaggerate the available choices.",
         "Vary the hidden suffix and compare the action available at each common prefix.",
         "Keep only decisions available from observed requests."),
        ("design_grant", "grants", "tests/unit/access-plan.test.ts",
         "A design assignment needs a different scope from a project worker.",
         "Invoke a tool omitted from the named grant even when its capability is present.",
         "Fail closed at discovery, invocation and persistence."),
        ("incomplete_batch", "study_batches", "tests/unit/study-batch.test.ts",
         "A fleet can spend its budget before starting the final installation.",
         "Interrupt a batch, inspect the checkpoint and resume from the remaining calls.",
         "Keep the untested installation outside the conclusion."),
        ("time_axes", "study_tracking", "connectors/mlflow/test_studies.py",
         "Concurrent tool calls and model time cannot be added to estimate user latency.",
         "Reconstruct the numeric evidence and import it twice into an isolated tracking store.",
         "Keep measured tool durations and modeled service durations in separate series.")
    ]:
        fact(key, path, finding, challenged="impl_" + node, test=test, consequence=consequence)
        board["nodes"][node]["facts"].append(key)

    journey("share_machine", "Plant scheduler", "Several cells need the same limited equipment.",
            "Authorize only a plan the cells can follow as requests arrive.",
            "policy_component shared_pools coordination turn_projects turn_transcript approval",
            "Proposed offsets, peak, observable history, winning responses and each accepted report.",
            "Pause at the first conflict.", "Reopen the affected prefix with the same observed requests and limits.",
            "Can the cells share equipment under every declared request?",
            "Each branch meets its target and the review accepts the reported order.", "Return the approved local result.",
            "The peak is excessive or an outside request makes the plan impossible.", "Keep that request and redesign the commitment.")
    journey("test_fleet", "Study coordinator", "A proposed policy has to serve a parent and several pinned components.",
            "Locate the limiting component without exceeding the agreed allowance.",
            "grants operating_range agent_studies study_batches study_tracking",
            "Identity, permitted operations, pinned versions, call receipts, case counts and first shortfall.",
            "Record a checkpoint and pending scope.", "Recheck versions and remaining calls before resuming outstanding studies.",
            "Does every required component meet the service target under the agreed assumptions?",
            "Every assessment is complete and its margin meets the target.", "Submit the bounded comparison for review.",
            "A target failed or the allowance expired.", "Return the failed path or the missing comparison.")
    journey("repeat_study", "Evidence reviewer", "Another team wants to reproduce a scheduling result.",
            "Find the original and repeated measurement without exporting workspace text.",
            "study_batches study_tracking study_import telemetry",
            "Numeric record, recomputed totals, selected experiment, run identity and repeat import counts.",
            "Keep the local record.", "Compare the received metrics to the record and retry the same import only after review.",
            "Do the measures refer to the same cases?",
            "All case totals match and each acknowledged record appears once.", "Retain the tracking reference.",
            "A case is absent, a timing basis differs or the store is unavailable.", "Keep the original evidence and investigate.",
            [("study_import", "Approved numerical evidence and the target experiment.", "study_tracking",
              "Review the verified local file while the external store is unavailable.")])
    support("fleet_studies", "Reviewer", "Workspace owner", "A scheduling proposal covers multiple services.",
            "Each scoped component has a result or an explicit outstanding decision.",
            "A worker loses its grant, its receipt, its budget or the observed request.",
            "Use the last verified study record and reconcile remaining scope before making more calls.",
            "Fleet completion requires both operational coverage and attributable observations.",
            "share_machine test_fleet repeat_study",
            "shared_pools coordination operating_range grants agent_studies study_batches study_tracking study_import",
            [("align_pool", "Project", "scripts/verify-pools.mjs", "Recheck a pooled commitment", "one installation group"),
             ("coordinated_play", "Project", "src/domain/cloud/coordinated/play.ts", "Replay observed actions", "one request history"),
             ("stress_path", "Study", "src/domain/cloud/stress/retest.ts", "Repeat a stress test", "one demand envelope"),
             ("restricted_run", "Agent", "tests/unit/cloud-mcp.test.ts", "Recheck permitted operations", "one identity"),
             ("continue_studies", "Agent", "scripts/verify-study-batches.mjs", "Resume unstarted work", "one batch"),
             ("check_import", "Evidence", "connectors/mlflow/test_studies.py", "Check received measurements", "one import")])


def engineered_systems():
    revise("A parent can accept a cheaper part and still miss a local limit or double count a shared store.",
           "Conservation checks, attribution bounds, joint design and rank reconstruction at " + REV,
           "Trace each physical quantity and compare the whole assembly before carrying a result across a boundary.",
           "Unshare a stock, replay both source extremes, undo a joint change and retest a rejected design under fresh loads.")
    area("sharing", "src/domain/studio/sharing/partition.ts", "studio architecture",
         "Count each physical store once and preserve the selected grouping through materialization.",
         "Reject incompatible units or initial values. Ask the owner which stores really are the same.")
    area("balance", "src/domain/studio/boundary/audit.ts", "studio sharing",
         "Explain the change in each inventory using external transfers, delay contents and changes of state.",
         "Keep a discrepancy visible. Missing observations or an untracked transfer block the claim.")
    area("origins", "src/domain/studio/origins/solve.ts", "balance",
         "Realize both bounds with consistent allocations and verify the cut at each extreme.",
         "Keep a range when the ledger cannot identify a unique source. Do not substitute an assumed mixing law.")
    area("codesign", "src/domain/studio/architecture/joint.ts", "architecture experiments",
         "Test equipment and control settings together and reconstruct each reversal on the same cases.",
         "Treat an incomplete reversal as unresolved. Interaction effects depend on the model and the specified comparison.")
    area("sweep", "src/domain/studio/sweep/service.ts", "codesign grants",
         "Reassemble ranked groups without duplicates, freeze the shortlist and reproduce the chosen cases on the pinned source.",
         "Pause on a lost lease or changed release. A failed replay or missing group keeps confirmation unavailable.")
    area("sizing", "src/domain/studio/sizing/solve.ts", "architecture experiments",
         "Count labelled assignments under local and shared limits, materialize a witness and retest it on independent cases.",
         "Reject unbounded work. A static count cannot establish behavior or safety.")
    part("search_lease", "Search group receipt", "Execution", "context",
         "Let a restricted identity claim one group and commit its server-calculated result once.",
         "Repeat after a lost reply and verify the stored receipt and aggregate counts.",
         "A stale worker may still have a result. Reject its commit after a pause, expiry or replacement.",
         "src/domain/studio/sweep/reduce.ts", "sweep")
    part("sizing_witness", "Ranked installation", "Evidence", "context",
         "Recover each installed definition, contribution and exported value for a chosen decimal rank.",
         "Rebuild the pinned assembly, compute its demand and inspect every local rule.",
         "An ancestor setting can change the value of a reused component. Require the original release and policy.",
         "src/domain/studio/sizing/inspect.ts", "sizing")
    for key, node, path, finding, test, consequence in [
        ("stock_partition", "sharing", "scripts/verify-storage.mjs",
         "Sharing a store changes the model, even when its total capacity is unchanged.",
         "Enumerate small partitions and compare their independent and combined behavior.",
         "Retain the physical grouping and the initial amounts with the result."),
        ("delay_inventory", "balance", "scripts/verify-balances.mjs",
         "Material in transit can explain an apparent deficit at a component boundary.",
         "Reconcile the same interval including and excluding the transport stages.",
         "Preserve delay contents when comparing parent and child ledgers."),
        ("source_bounds", "origins", "scripts/verify-origins.mjs",
         "The same transfers can support more than one origin history.",
         "Check the two feasible allocations independently against the limiting cuts.",
         "Report a range unless both extremes coincide."),
        ("coupled_gain", "codesign", "scripts/verify-crane.py",
         "Equipment, feedback and gain can change one another's effects.",
         "Replay the overhead crane with each subset of changes reversed on the design loads.",
         "Report the joint result and its single-change counterfactuals together."),
        ("expired_work", "search_lease", "tests/unit/studio-sweep-service.test.ts",
         "A worker can finish after its group has been reassigned.",
         "Expire or pause a claim and attempt to complete the old and replacement work.",
         "Use the committed receipt and guard the final comparison against duplicate submission."),
        ("nested_spare", "sizing", "scripts/verify-sizing.py",
         "A design inside the global power budget can fail several regional rate requirements.",
         "Enumerate all four local libraries and convolve their counts under the common ceiling.",
         "Check each regional rate as well as the total power before running the selected comparison."),
        ("mounted_setting", "sizing_witness", "tests/unit/studio-sizing.test.ts",
         "The same definition can inherit different values through several installed ancestors.",
         "Change a top-level setting in a seven-level system and recover the lowest component value.",
         "Read the mounted release before classifying a replacement.")
    ]:
        fact(key, path, finding, challenged="impl_" + node, test=test, consequence=consequence)
        board["nodes"][node]["facts"].append(key)

    journey("account_material", "Process engineer", "Two subsystems claim the same inventory.",
            "Track a quantity across nested storage and bound what could have reached a selected exit.",
            "studio sharing balance origins study_review",
            "Storage groups, opening and closing inventories, transfer intervals, feasible allocations and limiting cuts.",
            "Hold an incomplete claim.", "Return to the first unreconciled interval and inspect each physical store.",
            "Is the claimed origin supported by all feasible histories?",
            "The lower bound covers the claim and the two witnesses replay.", "Retain the bounded statement.",
            "A feasible history violates the claim or the ledger fails to reconcile.", "Retain both extremes or correct the missing flow.")
    journey("search_designs", "Design lead", "The team needs to compare coupled equipment and settings.",
            "Spread a fixed search across workers while preserving an independent test.",
            "architecture codesign grants sweep search_lease experiments study_review",
            "Pinned design and case order, ranks, committed groups, frozen decision, paired results and held cases.",
            "Pause claims and preserve outstanding groups.", "Recover receipts, reassign expired claims and replay the named rank.",
            "Did the frozen choice reproduce on the agreed cases?",
            "Every group is complete and the retained comparison passes independent review.", "Prepare a separate draft and its assumptions.",
            "Coverage is incomplete or a replay or reserved case fails.", "Keep the failed case and do not promote the result.")
    journey("size_network", "Capacity planner", "A regional design failed even though its total power was below the ceiling.",
            "Price a feasible installation and test the weakest subsystem against fresh demand.",
            "architecture sizing sizing_witness experiments study_history study_review",
            "Integer field definitions, counts, limits, price and reserve, exact rank, recompiled assignment and test outcomes.",
            "Record the first blocking boundary or computational limit.", "Reopen the same release and compare an explicit change of one bound.",
            "Does the selected installation satisfy every constraint and the independent cases?",
            "The rank is reproducible and confirmed by the paired study.", "Record the evidence for a separate engineering decision.",
            "No design satisfies all rules, work is incomplete or the simulation fails.", "Keep the negative result and review the assumptions.")
    support("engineering_review", "Verification lead", "Model owner", "A proposal changes a nested physical system.",
            "A reviewer can reproduce the claim, its scope and a condition that would invalidate it.",
            "The grouping, bound, counterfactual, receipt or pinned source is missing.",
            "Recover the original release and the last complete record. Recheck affected parent and child results.",
            "A feasible allocation can still fail after installation.",
            "account_material search_designs size_network",
            "sharing balance origins codesign sweep search_lease sizing sizing_witness",
            [("group_stock", "Studio", "src/domain/studio/sharing/compare.ts", "Compare physical groupings", "one store partition"),
             ("balance_interval", "Studio", "src/domain/studio/boundary/record.ts", "Recover the opening ledger", "one interval"),
             ("bound_source", "Studio", "src/domain/studio/origins/evidence.ts", "Check the feasible extremes", "one selected exit"),
             ("reverse_design", "Study", "src/domain/studio/architecture/effects.ts", "Reverse a set of changes", "one comparison"),
             ("review_group", "Agent", "workers/sweep/index.ts", "Request the next bounded search group", "one restricted grant"),
             ("price_limit", "Study", "src/domain/studio/sizing/tree.ts", "Recompile shared limits", "one installation tree"),
             ("verify_rank", "Study", "scripts/verify-sizing.mjs", "Replay the selected design", "one pinned assignment")])


def product(name, rec, *, baseline=False):
    """Create a comparison view, marked retrospective for the older record."""
    c = rec["current"]
    reg = first_inventory if baseline else research
    version = BASE if baseline else REV
    view = {k: copy.deepcopy(v) for k, v in c["nodes"].items()}
    for item in view.values():
        item.setdefault("area", "Original scope")
        item.setdefault("horizon", "Next" if item["basis"] == "proposed" else "Now")
        item.setdefault("requirement", item["job"])
    brand = dict(future="People and agents can carry a verified component between systems.",
                 stakes=c["risk"], tension="Common execution and local control have to coexist.",
                 choice="Make each transfer and decision visible.", responsibility="The workspace owner controls live authority.",
                 family_behavior="Use the same organization, role and source identity across Admetos.",
                 betrayal="A simulation grants permission for an external effect.", outcome=c["question"])
    concepts = dict(
        direct=dict(mechanism="A person edits one workflow and inspects its run.",
                    moment="The run stops at its first human gate.", sacrifice="Cross-team handoffs are manual.",
                    kill="The same component has to be rebuilt in another project."),
        composed=dict(mechanism="Pin components with explicit data and wait edges, then evaluate the assembly.",
                      moment="A reviewed result travels across a boundary.", sacrifice="The team must define owners and limits.",
                      kill="Ownership or result sharing is lost after composition."),
        evidence=dict(mechanism="Test a model first and create work only for unresolved evidence.",
                      moment="The next request depends on the observed result.", sacrifice="Trustworthy observations require preparation.",
                      kill="The system cannot explain when it needs to stop."))
    d = dict(schema="product.discovery.v1", brand=brand, sources={}, outcomes={},
             tradeoffs={k: dict(gain=o["moment"], learn=o["kill"]) for k, o in concepts.items()})
    m = dict(id="fabric1", record=name, revision=version, promise=c["question"],
             audience="System designers, people on review duty, operators and delegated agents.",
             workaround=c["control"], insight="A receipt and an independently verified outcome answer different questions.",
             outcome="Reproduce a result and determine exactly what can pass to the next component.",
             boundary="No authority transfers through an exported plan, simulation or worker role.",
             distribution="Signed Admetos workspace, delegated MCP clients and a separate public sample.",
             scale="Start with one component. Measure queues before adding parallelism.",
             harm=c["risk"], concepts=concepts, direction="composed",
             rationale="Pinned versions let a reviewer reconstruct both normal execution and interrupted work.",
             experiment="Compare a single workflow with a two-level system and reject one review on each.",
             map=view, journeys={k: row["steps"] for k, row in c["flows"].items()}, evidence={}, discovery=d)
    for k, f in reg["facts"].items():
        reference = f["reference"]
        rows = [i for i, node in view.items() if k in node["facts"]]
        src = dict(source=reference, revision=f["revision"], finding=f["finding"],
                   stage={"customer": "intent", "observation": "isolated",
                          "simulation": "isolated"}.get(f["kind"], "source"), supports=rows)
        if k in c["deferred"]:
            src["defer"] = c["deferred"][k]
        d["sources"][k] = src
    for k, f in c["flows"].items():
        steps = f["steps"]
        placement = {i: view[i]["placement"] for i in steps}
        outcome = dict(role=f["role"], gain=f["goal"], journey=k, subject=view[steps[-1]]["job"],
                       test=f["proof"], falsifier=f["interruption"], stop=f["stop"], resume=f["resume"],
                       method="interaction", placement=placement)
        if "elsewhere" in placement.values():
            outcome["decision"] = {"owner": f["role"], "reason": f["transfers"][0]["carry"],
                                   "reopen": f["transfers"][0]["fallback"]}
        d["outcomes"][k] = outcome
    for k, v in view.items():
        if v["basis"] == "proposed" or baseline:
            continue
        # Presence in source is distinct from verification and deployment.
        if "impl_" + k not in reg["facts"]:
            continue
        m["evidence"][k] = dict(spec=pro.fingerprint(m, k), commit=version)
    pro.validate(m)
    return m


def records():
    previous = product("Retrospective index of the third map. No verification claimed.", first_book, baseline=True)
    # A comparison-only view adds the three Product Pro fields absent from
    # revision 3. The original document and its history remain in Git.
    annotated = copy.deepcopy(first_book)
    annotated["current"]["nodes"] = previous["map"]
    platform()
    models()
    connected()
    challenges()
    revision_control()
    coordination()
    round_trips()
    distributed_work()
    engineered_systems()
    check(set(AREAS) == set(LINKS), "Unmapped areas " + str(set(AREAS) ^ set(LINKS)))
    now = product("Engineering review for " + DATE, book)
    verify_features(now)
    audit = bp.audit(book, research)
    paired = bp.review(book, research, product=now)
    release_only = [{"code": "owner_decision_pending", "subject": "blueprint"}]
    check(paired["issues"] == release_only, "Product and blueprint disagree " + rendered(paired))
    check(audit["misses"] == [], "Uncovered obligations " + str(audit["misses"]))
    changed = impact.read_diff(git("diff", "--no-renames", "--name-only", "-z", BASE, REV, "--"))
    report = impact.inspect_range((annotated, first_inventory, previous), (book, research, now),
                                  OWNER, changed)
    check(all(v["issues"] == release_only for v in report["gates"].values()),
          "Source review found a discrepancy")
    return now, audit, report



# Each rule covers an independently reviewable portion of the no-renames
# diff. More than one rule may call for a regression check. These are review
# assignments, never substitutes for direct citations or passed tests.
CHECKS = {
    "observations": ("share_machine test_fleet repeat_study", "verify shared reservations, observed decisions, case budgets, grant separation and study import",
                     r"(shared-pool|coordinat|reservations|operating-range|operating-mix|regime-mix|operating-bounds|/stress/|study-cases|/stud(y|ies)|study-batch|study-session|agent-stud|limited-grant|access-plan|study-tracking|metrics\.mjs|/mlflow/|/grants|design-access|/permissions|verify-pools|scheduling-examples)"),
    "quantities": ("account_material", "test shared model partitions, delayed transfers, conservation and feasible origin bounds",
                   r"(sharing|shared-stock|balance|storage|origin|studio-boundary|/boundary/|kernels/storage|Storage\.lean)"),
    "configuration": ("size_network search_designs", "compare coupled changes, partition ranks, reclaim stale leases and retest a materialized allocation",
                      r"(sizing|sweep|codesign|joint-design|crane|region|/architecture/|studio-ranks|Sizing\.lean)"),
    "orders": ("distinguish_visits reserve_turns run_cells", "verify required visits, event memory, order coverage, turn authority and local approvals",
               r"(requirements|from-scenarios|memory|counter|schedule-test|schedule-workspace|/schedules/|studio-schedule|turn-|/turns|[tT]urn[A-Z]|verify-schedules|studio-dispatch|dispatch-worker|verify-dispatch|Orders\.lean)"),
    "service": ("coordinate challenge_cutoff", "compare adverse waits, missing reviews, repeated grants and independent paired grades",
                r"(feedback|cycles?|cutoff|progress|service-order|rotation|state-agent|scripts/verify-states|coordinate-service)"),
    "entry": ("first_run rollout", "login, membership, organization changes and empty state",
              r"((^|/)(auth|onboarding|swr|admin|security|accounts|access|workspace|installation|marketing)|\(marketing\)|/admetos/(cookies|config|flow|legacy|core|person|oidc|store|server)|/workspaces/|connected-accounts|admetos-members|check-deployment|/admetos\.test)"),
    "client": ("delegate dispatch govern", "tool discovery, permissions, limited context and grant withdrawal",
               r"(/(protocol|mcp|skills|connections)(/|-|\.)|agent-token|agent-grants|agent-kit|rate-limits|well-known/|/permissions/|/integrations/|^integrations/|agent-policy|person-grader|/tokens/|admetos-app)"),
    "editor": ("first_run compose govern", "edit, validate, save, undo, share and approve",
               r"(/(editor|dashboard|decisions|memory|validation|systemgraph|agent_builder|simulation|systems)([./-]|$)|/services/(agent|sandbox|handoff|system_graph|bounded)|/ai/|/composition/|/workflow|/agent/|/agent-|/graph/|flow-wrap|/api/workflow|/paths\.|/agentRecords|/architecture\.)"),
    "standing": ("load_review recover", "repeat work under triggers and stop authority",
                 r"(/(loops|triggers|cron|hooks|schedules|trigger-grants)([/.-]|$)|loop-|/rails/)"),
    "operations": ("recover observe respond share", "trace a receipt, retry a delivery, withdraw a link and recover",
                   r"(/(cloud|observed|runs|observability|observations|monitor|shell|project-|notify|live|traces|admetos[/\.])|directory|sharing|audit|service-health|trace|metrics|monitoring|/api/search|/map/|/product/map|/admetos|/lib/api/|/request-issue|/feedback|/product-map|/(api-failures|verify-audit)|delivery)"),
    "dispatch": ("dispatch load_review handoffs", "reserve capacity, contend on claims, recover receipts and release boundaries",
                 r"(^convex/|workers/fleet|/lib/(convex|repositories)|/projects/|/agents/|capacity|fleet-|/dispatch|/work-|project|cloud-(load|convex|hierarchy|envelope)|/convex-world|/limits|hierarchy|/answer|/combine|/system-levels|/composition|/envelope|/agency)"),
    "change": ("routing_review interchange", "verify routes, approvals, score and fresh cases on a reviewed change",
               r"((rule|replay|route|routing|vote|score|voting|benchmark|evaluat|test-access|threshold|answer|exchange|procedur|/tests|/testing|/handoff|poggle|/system-files|schedule-replay|system-limits|/shadow|/priorit|/learning|/import|/paired-study))"),
    "review": ("instrument deadline replace verify_loop", "verify hidden changes, timing, activation records and nested replacements",
               r"(practice|verify-paired|upgrade|impact|activation|adoption|rehears|timing|temporal|placement|delivery|follow-up|where-used|usage|place-channels|review-channels|loop-|/loops/|/observed/)"),
    "model": ("modeling design_trade challenge", "reproduce alternative designs, state interlocks and resource limits",
              r"(^kernels/|studio|state(s|-)|dynamics|regenerative|standby|architectur|scenario|reliability|reserve-|resolution|obligation|simulation|nested-|failure-|/model|/route-limits|/diagnostic|design-validation|system-hierarchy)"),
    "evidence": ("measure tracking challenge", "replay studies and inspect withheld or rejected evidence",
                 r"(resilience|response|placement|place-channels|measure-transients|measurement|observation|experiment|study|calibration|evidence|/decision|verify-decisions|mlflow|/review-origin|/trial|/paired-|/commission|/fit-a-model|/verify-a-design)"),
    "settings": ("govern rollout", "preferences, account policy, usage and administrative readiness",
                 r"(/settings|/billing|/usage|rbac|/operator|/configuration|/cutover|/local_development|/audit|install|\.env\.example|app/api/admin|diagnostic|/feedback|/person-|/swr|/admin/|/governance|trust)"),
    "delivery": ("first_run dispatch rollout", "isolated sample, client packaging, shell, build data and publication",
                 r"(^\.|^README|^package|server-package|check-package|release-map|record-product|docs/product/|^next\.config|^jiggicons|^lint/|^public/|/interface-paths|/preview|/sample-workspace|/guest-cloud|/sync-jiggicons|/export-preview|/fabric\.css|/globals\.css|/systems\.css|/layout\.|/components/(AppShell|Providers|ui/)|/sounds\.|/framework|/agent-|/README|/docs/)")
}


def change_index(companion):
    import re
    delta = git("diff", "--no-renames", "--name-status", "-z", BASE, REV, "--").decode().split("\0")[:-1]
    status = dict(zip(delta[1::2], delta[::2], strict=True))
    check(len(status) == companion["files"], "Incomplete range")
    direct = companion["by_file"]
    unclassified = []
    entries = {}
    for path, kind in sorted(status.items()):
        tags = [k for k, (_, _, regex) in CHECKS.items() if re.search(regex, path)]
        if not tags and path not in direct:
            unclassified.append(path)
        entries[path] = [kind, *tags]
    check(not unclassified, "Needs an explicit reviewer path " + repr(unclassified))
    controls = {}
    for k, (flows, job, _) in CHECKS.items():
        check(set(flows.split()) <= set(board["flows"]), "Unknown journey in " + k)
        controls[k] = {"review": job, "journeys": flows.split(),
                       "files": sum(k in v[1:] for v in entries.values())}
    return {"base": BASE, "head": REV, "repository": OWNER, "status": companion["status"],
            "method": "Exact Product Pro source matches plus supplemental regression assignments. A match is not verification.",
            "files": len(entries), "direct": len(direct), "supplemental": len(companion["unassigned"]),
            "withoutOutcome": companion["without_outcome"], "retest": companion["retest"],
            "controls": controls, "directCitations": {k: v["links"] for k, v in direct.items()},
            "columns": ["git status", "review groups"], "paths": entries}


# Explicit release checks, bound to one source identity. These are focused
# checks of a user action or boundary, not production service guarantees.
TESTS = {
    "grants": "access-plan agent-grants cloud-mcp", "agent-studies": "study-session agent-kit",
    "study-batches": "study-batch", "study-tracking": "study-tracking",
    "shared-pools": "shared-pools turn-projects", "coordination": "coordination",
    "operating-range": "operating-mix schedule-replay", "sharing": "studio-sharing",
    "balance": "studio-boundary", "origins": "studio-origins", "codesign": "studio-codesign",
    "sweep": "studio-sweep studio-sweep-service studio-ranks sweep-worker cloud-convex",
    "sizing": "studio-sizing studio-ranks cloud-mcp",
    "requirements": "system-studio-requirements", "event-memory": "system-studio-counter",
    "schedule-tests": "system-studio-schedules", "turn-policies": "studio-dispatch",
    "turn-projects": "turn-projects turn-worker cloud-mcp cloud-convex",
    "workflows": "preview-workflow pipe-semantics",
    "templates": "template-comparison-detail template-usecase-navigation",
    "systems": "cloud-projects cloud-routes",
    "routing": "routing route-votes", "rules": "field-rule threshold-study",
    "exchange": "system-exchange", "procedures": "procedures",
    "builder": "agent-builder cloud-projects", "studio": "system-studio",
    "feedback": "cloud-feedback feedback-route feedback-service", "cutoffs": "cutoff-study",
    "progress": "system-studio-progress", "cycles": "system-studio-cycle",
    "placement": "placement", "timing": "system-studio-timing",
    "upgrades": "cloud-upgrades", "adoption": "loop-adoption delivery-windows",
    "transients": "system-studio-response", "resilience": "system-studio-resilience",
    "states": "system-studio-states", "scenarios": "system-studio-hybrid",
    "reliability": "system-studio-reliability", "architecture": "system-studio-architecture",
    "decisions": "system-studio-decision", "measurement-projects": "measurement-project observation-worker cloud-load cloud-mcp",
    "calibration": "system-studio-calibration", "experiments": "system-studio-study system-studio-pairs",
    "models": "systemgraph-version systemgraph-ports", "memory": "memory recall",
    "projects": "cloud-projects cloud-convex", "composition": "cloud-hierarchy",
    "fleet": "cloud-dispatch fleet-worker fleet-capacity", "runs": "run-engine run-version",
    "reviews": "run-corrections cloud-projects", "loops": "loops",
    "limits": "cloud-envelope", "simulations": "simulation cloud-projects",
    "answers": "answer-benchmark route-votes", "replay": "observed",
    "priorities": "schedule-replay", "outcomes": "cloud-projects answer-benchmark",
    "graph": "project-directory cloud-mcp", "study-history": "system-studio-service",
    "study-review": "study-review", "monitoring": "monitoring observability-trace",
    "schedules": "trigger-grants cron", "protocol": "mcp-check cloud-mcp agent-kit server-package rate-limits",
    "access": "connected-accounts admetos-members workspace-identity",
    "governance": "agent-grants audit-evidence governance-rules",
    "workspace": "workspace-identity governance-auth-settings",
    "operator": "installation-review release-review"
}


def capture_evidence(results, stage, public, contracts):
    """Summarize local output without storing private paths, stdout, URLs or tokens."""
    import re
    from collections import Counter
    doc = json.loads(results.read_text())
    check(doc["success"] and doc["numFailedTests"] == doc["numPendingTests"] == 0, "Incomplete connected run")
    checks = {}
    for suite in doc["testResults"]:
        path = pathlib.Path(suite["name"]).relative_to(ROOT).as_posix()
        cases = suite["assertionResults"]
        check(suite["status"] == "passed" and cases and all(r["status"] == "passed" for r in cases),
              "Unverified tests in " + path)
        check(path not in checks, "Repeated test source")
        checks[path] = len(cases)
    expected = [f for f in TRACKED if re.fullmatch(r"tests/unit/.+\.test\.tsx?", f)]
    check(sorted(checks) == sorted(expected) and sum(checks.values()) == doc["numPassedTests"] == doc["numTotalTests"],
          "The report does not contain exactly one result for every unit suite.")
    def browser(log):
        body = log.read_text()
        files = Counter(re.findall(r"✓\s+\d+\s+(tests/e2e/[A-Za-z0-9_./-]+\.spec\.ts):\d+:", body))
        check(files and set(files) <= TRACKED and re.search(rf"\b{sum(files.values())} passed \([^\n]+\)\s*$", body)
              and not re.search(r"\d+ (failed|skipped|interrupted|flaky|did not run)", body),
              "Incomplete browser run")
        return dict(sorted(files.items()))
    previews = browser(stage)
    check(previews == browser(public), "Staged and public tests differ")
    probes = json.loads(contracts.read_text())
    check(probes["target"] == "public" and not probes["ok"], "Review the new deployment before changing this record")
    status = {probe["key"]: probe["status"] for probe in probes["rows"]}
    check(status == {"issuer": "matched", "registration": "matched", "auth": "different", "events": "different",
                     "tools": "different"}, "Reassess launch state")
    return {"source": REV, "date": DATE, "organizationAuthorized": False,
            "scope": "Internal engineering record. Counts describe the tested release. No end-user records or raw logs.",
            "connected": {"scope": "Local tests including isolated Convex, load cases and repository contracts. No production traffic.",
                          "passed": sum(checks.values()), "files": dict(sorted(checks.items()))},
            "browsers": {"scope": "Chromium on the staged and public sample with tab-local state.",
                         "targets": ["staged", "public"], "passedPerTarget": sum(previews.values()), "files": previews},
            "contracts": {"scope": "Anonymous HTTP contract comparison on the organization host.", "public": status}}


def reviewed_files(area):
    return ["tests/unit/" + key + ".test.ts" for key in TESTS[area].split()]


def verify_features(model):
    files = observed["connected"]["files"]
    check(observed["source"] == REV and observed["date"] == DATE and not observed["organizationAuthorized"],
          "Verification belongs to a different release")
    for area, node in LINKS.items():
        paths = reviewed_files(area)
        check(paths and all(f in files and files[f] > 0 for f in paths), "No focused checks for " + area)
        total = sum(files[f] for f in paths)
        model["evidence"][node]["verified"] = dict(
            report="review/verification.json", commit=REV,
            observation=f"{total} passing checks in {', '.join(paths)}. Limited to local tests, including shared cases.")
    pro.validate(model)


def publication():
    return {"source": REV, "review": DATE, "preview": "1afe53d28a2a258d154b1e6b6840d27b47b70951",
            "docs": "1bffeeb28698b2bd862a5abca73565d5cad22fb0",
            "public": "https://docs.admetos.si/pipes/lab",
            "publicScope": "Isolated browser example. Changes remain in the current tab.",
            "organization": {"status": "hold", "decision": "Owner decision pending",
                             "matched": ["Accounts discovery", "client registration"],
                             "different": ["sign-in mode", "event contract", "tool inventory"],
                             "unverified": ["production workspace", "live event delivery", "Cloudflare deployment", "ongoing Neo4j projection"],
                             "recheck": "npm run -s check:deployment -- --public"},
            "blueprint": {"review": "Product Pro", "revision": 1+len(book["history"]),
                          "engine": "ff9daea449bf6222bc8fed14958ffe89ae942582",
                          "nodes": len(board["nodes"]), "journeys": len(board["flows"]),
                          "operations": len(research["operations"]), "facts": len(research["facts"])},
            "areas": len(LINKS), "tools": INDEX["tools"], "skills": INDEX["skills"]}


def trace():
    check(TESTS.keys() == AREAS.keys(), "Every area needs a review assignment")
    rows = []
    for key, feature in AREAS.items():
        k = LINKS[key]
        node = board["nodes"][k]
        tests = reviewed_files(key)
        owners = [name for name, path in board["flows"].items() if k in path["steps"]]
        check(owners, "No owning flow for " + key)
        rows.append({**feature, "component": k, "owner": node["owner"], "journeys": owners,
                     "acceptance": node["acceptance"], "stop": node["failure"],
                     "implementation": research["facts"]["impl_" + k]["reference"],
                     "checks": [repo_link(path) for path in tests],
                     "checksPassed": sum(observed["connected"]["files"][path] for path in tests)})
    return {**publication(), "catalog": rows}


def outputs():
    records = trace()
    check(not changes["withoutOutcome"], "Unmapped changed files")
    rendered_flows = "\n\n".join(bp.draw(book)) + "\n"
    rendered_flows = rendered_flows.replace("# fabric1 · blueprint", "# Fabric1 · blueprint", 1)
    rendered_flows = rendered_flows.replace("flowchart TD\n", 'flowchart TD\n  scope["Engineering review · Organization rollout pending"]\n  scope -.-> n0\n', 1)
    controls = {"product": "Fabric1", "service": "pipes", **publication(),
                "previous": {"source": BASE, **read("blueprint-audit")["blueprint"]},
                "artifacts": {"blueprint": "blueprint.json", "research": "inventory.json",
                              "product": "product.json", "current": "current.json",
                              "changes": "review/change-scope.json", "mermaid": "journeys.md",
                              "evidence": "review/verification.json",
                              "decisions": "review/" + DATE + "/decisions.md", "guide": "ACTIVE.md"}}
    files = {"blueprint.json": book, "inventory.json": research, "product.json": candidate,
             "blueprint-audit.json": audit, "current.json": records, "review/change-scope.json": changes,
             "review/verification.json": observed}
    payload = {name: rendered(document) for name, document in files.items()}
    payload["journeys.md"] = rendered_flows
    for name in ["guide", "decisions"]:
        path = controls["artifacts"][name]
        payload[path] = (OUT / path).read_text(encoding="utf8")
    summary = controls["blueprint"]
    guide = payload[controls["artifacts"]["guide"]]
    for number, label in [(len(LINKS), "areas"), (INDEX["tools"], "tool names"), (INDEX["skills"], "skills"),
                          (summary["nodes"], "components"), (summary["journeys"], "paths. Read"), (summary["journeys"], "journeys]"),
                          (summary["facts"], "facts"), (summary["operations"], "support operations"),
                          (changes["files"], "paths from"), (changes["direct"], "with direct citations"),
                          (sum(audit["attempts"].values()), "deliberate map defects"),
                          (observed["connected"]["passed"], "checks across"), (len(observed["connected"]["files"]), "files with"),
                          (observed["browsers"]["passedPerTarget"], "browser cases")]:
        check(f"{number:,} {label}" in guide, "Update the engineering guide for " + label)
    for reference in [REV, controls["docs"], controls["preview"], summary["engine"]]:
        check(reference in guide, "Missing pinned reference in guide " + reference)
    controls["digests"] = {p: hashlib.sha256(content.encode()).hexdigest() for p, content in payload.items()}
    payload["review/" + DATE + "/release.json"] = rendered(controls)
    return payload

if __name__ == "__main__":
    check("PRODUCT_PRO" in os.environ, "Set PRODUCT_PRO to a reviewed Product Pro checkout.")
    tool = pathlib.Path(os.environ["PRODUCT_PRO"]).resolve()
    check(git("rev-parse", "HEAD", root=tool).decode().strip().startswith("ff9daea449bf6222bc8fed14958ffe89ae942582"), "Expected Product Pro ff9daea")
    sys.path.insert(0, str(tool))
    import blueprint as bp
    import blueprint_change as impact
    import pro
    TRACKED = set(git("ls-tree", "-r", "--name-only", REV).decode().splitlines())
    first_book, first_inventory = read("blueprint"), read("inventory")
    book = copy.deepcopy(first_book)
    research = copy.deepcopy(first_inventory)
    LINKS = {}
    INDEX = catalog()
    AREAS = {x["id"]: x for x in INDEX["capabilities"]}
    args = sys.argv[1:]
    if args[:2] == ["--write", "--capture"] and len(args) == 6:
        check(git("rev-parse", "HEAD").decode().strip() == REV, "Capture at the pinned application revision")
        observed = capture_evidence(*map(pathlib.Path, args[2:]))
    else:
        check(args in ([], ["--write"]), "Expected [--write [--capture VITEST_JSON STAGED_LOG PUBLIC_LOG CHECK_JSON]]")
        observed = json.loads((OUT / "review/verification.json").read_text())
    candidate, audit, report = records()
    changes = change_index(report)
    print(rendered(audit))
    print("Areas", len(LINKS), "change set", changes["files"], "direct citations", changes["direct"],
          "supplemental review", changes["supplemental"])

    files = outputs()
    for name, body in files.items():
        path = OUT / name
        if "--write" in sys.argv:
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_text(body, encoding="utf8")
        else:
            check(path.read_text(encoding="utf8") == body, "Record drift in " + name)
    print("Projected areas and paths agree with the reviewed checkout.")
