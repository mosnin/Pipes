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
BASE = "66818e9475057a3a8a3d2123604bc7b0b5304cb4"
REV = "0a9f54b05483feb4bd61e27afb3d6d778587eded"
DATE = "2026-12-28"
REVIEW = DATE + "-control"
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


def refresh():
    """Extend the last engineering record without rebuilding its past."""
    revise("A proposed machine can have safe components and an unsafe shared return or handoff.",
           repo_link("docs/product/operating-limits.md"),
           "Check the mounted inequalities, local dynamics and permitted transitions separately.",
           "Replay a failing boundary on the parent and compare a change of hold time with the isolated children.")
    # Preserve earlier reviews. Bind current implementation and support citations
    # to the candidate after checking each path still resolves. Historical
    # customer intent and third-party citations retain their original revision.
    prefix = f"https://github.com/{OWNER}/blob/{read('current')['source']}/"
    for row in [*research["facts"].values(), *research["operations"].values()]:
        if row["reference"].startswith(prefix):
            row.update(reference=repo_link(row["reference"].removeprefix(prefix)), revision=REV)
    for old in read("current")["catalog"]:
        key = old["id"]
        node = LINKS[key] = old["component"]
        feature = AREAS[key]
        fields = [k for k, v in feature.items() if old.get(k) != v]
        reviewed = {"next"} | ({"description", "sample"} if key == "monitoring" else set())
        check(set(fields) <= reviewed, f"Reassess {key} changes in {fields}")
        current = board["nodes"][node]
        finding = research["facts"]["impl_" + node]
        check(finding["reference"].startswith(f"https://github.com/{OWNER}/blob/{REV}/"),
              "Stale implementation reference for " + node)
        if key == "monitoring":
            finding["finding"] = feature["description"]
            current.update(job=finding["finding"], requirement=finding["finding"],
                           acceptance="Trace the affected tasks, distinguish guarded dispatch from execution and observe delivery history.",
                           failure="Preserve provider holds, uncertain effects and missing delivery receipts as separate states.")
    research["facts"]["public_check"].update(
        finding="Public issuer discovery alone cannot prove that the client has the required connection scope or event and tool declarations.",
        test="Compare client scopes, sign-in mode, event contract and typed operations separately.")
    check(book["history"][:-1] == first_book["history"] and book["history"][-1]["map"] == first_book["current"],
          "A past Product Pro revision changed")


def continuous():
    area("operating-limits", "src/domain/studio/invariance/solve.ts", "studio sharing",
         "Each mounted limit has an inward rate or allowed value for the selected setting.",
         "Open a witness with its component path, corner and units. Do not infer that a nominal trace covers the boundary.")
    area("measurement-policies", "src/domain/studio/adaptive/search.ts", "operating_limits",
         "A report partition leaves a common feasible setting for every uncertainty cell until its next reading.",
         "Withhold the setting for an ambiguous, expired or missing report.")
    area("joint-controls", "src/domain/studio/joint/study.ts", "operating_limits",
         "Reconstruct the cost, independent errors and binding inequalities at every installed occurrence.",
         "Preserve the conflicting inequalities or the computational limit. Never install a partial solution.")
    area("stability", "src/domain/studio/stability/solve.ts", "studio transients",
         "Check the full coupled dynamics and distinguish growth, marginal modes and decay.",
         "Keep the original equations and identify the scope of any unclassified result.")
    area("switching", "src/domain/studio/switching/assess.ts", "stability",
         "Recheck an allowed growing cycle or the decay certificate for every permitted transition and hold.",
         "An exhausted search must leave the conclusion open. Reject an altered clock or transition graph.")
    part("energy_bound", "Handoff proof", "Evidence", "specialist",
         "Inspect edge bounds and the common decay condition over permitted paths.",
         "All required edges are covered at the declared period and the bound contracts.",
         "Return the failed edge or unsupported model to the reviewer.",
         "src/domain/studio/switching/energy.ts", "switching")
    for key, node, src, finding, test, outcome in [
        ("return_limit", "operating_limits", "tests/unit/operating-reference.test.ts",
         "Increasing flow can relieve a rack while overloading the return.",
         "Change one shared bound and recompute all installed inequalities.",
         "Keep both sides of the common interval and the first empty intersection."),
        ("late_reading", "measurement_policies", "tests/unit/adaptive-reference.test.ts",
         "A setting selected from a fresh reading may be infeasible by the next observation.",
         "Widen the uncertainty through the proposed refresh interval.",
         "Bound the age and instrument error before reusing a policy."),
        ("shared_reserve", "joint_controls", "tests/unit/joint-reference.test.ts",
         "Separate local choices can compete for one reserve.",
         "Reprice the coupled problem and independently check the certificate.",
         "Do not add independently computed optima."),
        ("coupled_mode", "stability", "tests/unit/stability.test.ts",
         "A stable component need not stabilize the feedback loop in which it runs.",
         "Check gain below, at and above the critical point on the whole assembly.",
         "Keep the installed coupling and boundary assumptions with the result."),
        ("switch_growth", "switching", "tests/unit/switching.test.ts",
         "A repeating sequence can amplify an error even when each mode decays in isolation.",
         "Compare a short growing cycle with the proof after extending the hold.",
         "Require a transition argument before generalizing a single regime result.")]:
        fact(key, src, finding, test=test, challenged="impl_" + node, consequence=outcome)
        board["nodes"][node]["facts"].append(key)

    journey("limit_design", "Plant designer", "One pump serves multiple loads with uncertain transfer.",
            "Choose a defensible common interval or identify the information needed to adapt.",
            "studio sharing operating_limits measurement_policies joint_controls experiments",
            "Mounted bounds, affected parents, instrument age, priced settings and a replay of the limiting case.",
            "Keep an empty intersection or an uncertified corner visible.",
            "Restore the same assembly, change a declared limit or sensor and rerun the complete study.",
            "Does the setting remain inside every bound until the next observation?",
            "Every cell has a nonempty interval and the installed model passes.", "Test the proposal on reserved trajectories.",
            "A return violates a limit or one possible reading has no setting.", "Return the witness to the designer.")
    journey("regime_review", "Control engineer", "A stable service changes configuration during a shift.",
            "Decide whether the declared family permits repeated handoffs.",
            "studio transients stability switching energy_bound study_review",
            "Pinned equations, installed path, clock, edge set, exact cycle evidence or checked decay bound.",
            "Set aside a changed model, unsupported reset or inconclusive search.",
            "Reconstruct the family and recheck every edge before presenting a new hold.",
            "Is the claimed guarantee supported over the allowed handoffs?",
            "A bound covers the full graph at the proposed hold.", "Submit the model and proof to an independent reviewer.",
            "A cycle grows or a required bound remains open.", "Preserve the trace and propose a restriction for a separate test.")
    support("control_review", "Model reviewer", "Engineering lead", "A proposed controller affects nested systems.",
            "Each condition has a scope, witness and decision.", "One certificate or assumption cannot be reproduced.",
            "Recover the original model, coordinates and check. Narrow any unsupported claim.",
            "A successful fixed trajectory does not cover all disturbances or handoffs.",
            "limit_design regime_review",
            "operating_limits measurement_policies joint_controls stability switching energy_bound",
            [("replay_corner", "Studio", "src/domain/studio/invariance/replay.ts", "Replay an inward-rate failure", "one mounted boundary"),
             ("age_reading", "Studio", "src/domain/studio/adaptive/duration.ts", "Check report lifetime", "one measurement policy"),
             ("inspect_pair", "Studio", "src/domain/studio/joint/project.ts", "Project competing settings", "one control pair"),
             ("coupling", "Studio", "src/domain/studio/stability/range.ts", "Check the full gain range", "one installed loop"),
             ("edge_cycle", "Studio", "src/domain/studio/switching/cycles.ts", "Replay an allowed cycle", "one regime graph"),
             ("prove_decay", "Kernel", "kernels/switching/Handoff.lean", "Inspect decay assumptions", "one proof obligation")])


def observations():
    revise("A decision can use information that its owner has no way to observe. Two copies can share a policy while requiring incompatible actions.",
           repo_link("docs/product/signal-rounds.md"),
           "Pin decisions to local knowledge, report clocks and occurrence paths. Give collection, confirmation and approval separate owners.",
           "Rehearse lost replies and try to confirm a reading from a sibling project or outside its validity window.")
    area("signal-planning", "src/domain/studio/recourse/search.ts", "joint_controls measurement_policies",
         "Actions agree for every pair of indistinguishable observations. Price shared subscriptions once.",
         "Show the missing observation, gap or conflict and retain the failed knowledge pattern.")
    area("signal-rounds", "src/domain/cloud/signals/round.ts", "signal_planning projects approval",
         "Each required reading and confirmation belongs to this occurrence and remains fresh at independent review.",
         "Close late work and refuse a participant review, stale evidence or a substituted decision.")
    area("signal-passes", "src/domain/cloud/signals/pass.ts", "signal_rounds fleet grants",
         "The role, project, version, next attempts, validity and maximum spend match the reviewed pass.",
         "Stop on drift. Reconcile any missing reply against the journal before issuing more work.")
    part("signal_worker", "Signal Worker", "Execution", "agent",
         "Run one authorized collection or confirmation under a role-specific identity.",
         "At most four attempts run together and every receipt refers to the claimed occurrence.",
         "Record the unresolved exposure and hand it back for reconciliation.",
         "workers/signals/index.ts", "signal_passes")
    part("signal_review", "Reading review", "Execution", "direct",
         "Keep a reviewed result inside its source project until a permitted independent actor approves it.",
         "Recheck the project clock, distinct actors, command and evidence before releasing the modeled amount.",
         "Preserve declined evidence and leave the parent without a result.",
         "src/domain/cloud/signals/protocol.ts", "signal_rounds")
    for key, node, path, finding, test, outcome in [
        ("private_cut", "signal_planning", "tests/unit/recourse.test.ts",
         "A cheaper command can require a report the local owner cannot see.",
         "Compare shared, private and missing observations under the same errors.",
         "Require a common action for equal local reports."),
        ("late_review", "signal_review", "tests/unit/signal-round.test.ts",
         "The oldest relevant observation can expire before the global deadline.",
         "Check eligibility at the last valid millisecond and the first disallowed one.",
         "Approval must use the journal clock and original observation times."),
        ("parallel_pass", "signal_worker", "tests/unit/signal-pass.test.ts",
         "A missing network reply can conceal a claim or submission that was recorded.",
         "Interrupt replies and repeat an identical request at the Worker boundary.",
         "Recover the existing ledger before considering a new attempt."),
        ("other_copy", "signal_passes", "tests/unit/signal-pass-convex.test.ts",
         "A shared definition and valid role cannot prove the intended occurrence.",
         "Run two installations under restricted identities and compare the project evidence.",
         "Keep project and occurrence identities in every pass and receipt.")]:
        fact(key, path, finding, test=test, challenged="impl_" + node, consequence=outcome)
        board["nodes"][node]["facts"].append(key)
    journey("price_information", "Service designer", "One report might change several local decisions.",
            "Compare committed reserves with a policy that pays for selected observations.",
            "joint_controls signal_planning signal_rounds signal_review",
            "Installed sites, report cuts, subscription pattern, cost split, command table and review times.",
            "Save a conflicting pair, partial search or failed readiness check.",
            "Restore the installed policy and test the next information pattern at the same demand.",
            "Can every owner select a permitted command in time using only subscribed observations?",
            "Every reachable case has an allowed local decision with a review window.", "Propose the policy and keep fixed decisions explicit.",
            "The command changes across indistinguishable cases or there is no time to review.", "Revisit the subscriptions or capacity.")
    journey("run_signals", "Shift coordinator", "Several installations need the same policy at different times.",
            "Rehearse, collect and confirm one occurrence while keeping the review independent.",
            "projects signal_rounds signal_passes signal_worker signal_review approval telemetry",
            "Occurrence, role, expected attempts, original clock, remaining exposure, receipts and independent decision.",
            "Isolate late or ambiguous attempts. Do not resend them to the next available agent.",
            "Recover the affected journal entries, account for unresolved exposure and recheck the remaining time.",
            "Does each confirmation still match a fresh reading on the reviewed occurrence?",
            "The independent reviewer can reproduce the result under the original limits.", "Pass only the reviewed output to the parent.",
            "Reports are stale, participation overlaps or an attempt is uncertain.", "Preserve the hold and investigate the affected copy.")
    support("signal_recovery", "Incident reviewer", "Shift owner", "A reading, command or response was lost.",
            "Resolve the affected exposure without changing any unrelated installation.",
            "The receipt disagrees with the leased attempt or the round is closed.",
            "Read the authoritative project and make a new decision about any remaining tasks.",
            "Two identical installations may be in different states.",
            "price_information run_signals",
            "signal_planning signal_rounds signal_passes signal_worker signal_review",
            [("what_known", "Studio", "src/domain/studio/recourse/decide.ts", "Inspect the observed categories", "one local rule"),
             ("round_clock", "Project", "src/domain/cloud/signals/clock.ts", "Check remaining time", "one occurrence"),
             ("prepare_pass", "Project", "src/domain/cloud/signals/rehearse.ts", "Rehearse late replies", "one pass copy"),
             ("confirm_pass", "Agent", "src/domain/cloud/signals/execute-pass.ts", "Check a Worker result", "one role and lease group"),
             ("round_output", "Review", "src/domain/cloud/signals/file.ts", "Compare a saved report", "one project revision")])


def authority():
    revise("A correct plan can still depend on a missing connection or request too much authority.",
           repo_link("docs/product/workspace-connections.md"),
           "Connect assignment scope and live installation checks to the affected task and its dependents.",
           "Withdraw one shared connection after allocation. Compare the eligible tasks, actual hold and safe recovery.")
    area("connections", "src/domain/cloud/providers/check.ts", "projects operator",
         "Resolve each required installation and tool grant for the active organization and step.",
         "Keep the affected step and downstream dependencies held when a current server check fails.")
    area("assignments", "integrations/fabric1/assignment.mjs", "grants skills",
         "The selected procedures resolve to reviewed tool names, effects, scopes and definitions.",
         "Return missing, changed and excess authority for a new decision. Never create a grant from an export.")
    part("provider_loss", "Shared outage impact", "Execution", "context",
         "Trace a single unavailable dependency through each mounted route and count correlated losses.",
         "Direct holds and downstream waits stay separate. Count a shared dependency only once.",
         "Surface unresolved routes and missing coverage instead of inferring a repair.",
         "src/domain/cloud/providers/loss.ts", "connections")
    part("begin_effect", "External step authorization", "Execution", "automatic",
         "Require a fresh server check before beginning the guarded step and track the resulting attempt.",
         "The claim, connection, scope and actual task agree immediately before begin.",
         "Refuse a stale grant and reconcile an effect that might already have started.",
         "src/domain/cloud/runtime.ts", "connections fleet")
    for key, node, path, finding, test, outcome in [
        ("grant_diff", "assignments", "tests/unit/assignments.test.ts",
         "The union of several procedures can exceed a proposed delegation or include a changed tool definition.",
         "Compile the assignment and compare restricted, missing and broader grants.",
         "Treat the report as a comparison and require separate review."),
        ("common_loss", "provider_loss", "tests/unit/cloud-loss.test.ts",
         "A single dependency can block many steps and multiple otherwise independent routes.",
         "Remove a shared provider and compare direct holds, waiting descendants and surviving routes.",
         "Report root losses separately from waiting tasks."),
        ("grant_change", "begin_effect", "tests/unit/cloud-connections-local.test.ts",
         "A provider check can be superseded between reservation and the attempted effect.",
         "Remove a connection and recheck before begin against the journal.",
         "Keep the attempted task on hold until a fresh check succeeds."),
        ("grant_session", "connections", "tests/unit/connected-browser.test.ts",
         "A correctly formed plan alone cannot establish the active organization or effective grant.",
         "Review and revoke temporary access through signed local Accounts and the application.",
         "Preserve policy and membership checks even when a plan matches the declarations.")]:
        fact(key, path, finding, test=test, challenged="impl_" + node, consequence=outcome)
        board["nodes"][node]["facts"].append(key)
    journey("scope_agent", "Workspace administrator", "A team wants a minimal agent role for a bounded job.",
            "Compare the exact procedure union with the proposed delegation and installed contract.",
            "skills assignments grants governance audit",
            "Procedure identities, operation definitions, required rights, differences and a separate grant decision.",
            "Close the comparison without issuing credentials on any mismatch.",
            "Refresh discovery under the same organization and compare the revised delegation.",
            "Do the operation definitions and delegated capabilities match the intended job?",
            "The reviewed definitions and authority agree.", "Request a separate limited grant from the administrator.",
            "A scope is missing, broader or changed.", "Keep the differences and return them to the owner.")
    journey("restore_access", "Operations lead", "A shared connection has been withdrawn during a project.",
            "Locate blocked occurrences and determine which work can still begin.",
            "operator connections provider_loss projects fleet begin_effect telemetry reconcile",
            "Selected organization, provider scopes, affected paths, lease, begin decision and observed outcome.",
            "Keep ambiguous attempts and work behind missing grants on hold.",
            "Confirm the previous outcome and recheck the provider at the correct occurrence before another attempt.",
            "Does the server confirm current eligibility and has any earlier effect been resolved?",
            "The current record and provider checks agree.", "Continue only eligible work and follow delivery receipts.",
            "A provider is unavailable or an attempt may have begun.", "Preserve the hold and reconcile with the owner.")
    support("authority_review", "On-call operator", "Workspace owner", "A planned assignment or reserved step cannot proceed.",
            "The operator can distinguish missing authority, an unresolved attempt and a blocked dependency.",
            "Unknown identity, stale installation, failed comparison or an uncertain effect.",
            "Recheck the same workspace and lease. Reconcile uncertainty before retry.",
            "A plan, credential and permission to perform an external action have different lifetimes.",
            "scope_agent restore_access", "assignments connections provider_loss begin_effect",
            [("compare_role", "Agent", "src/lib/skills/assignments.ts", "Check an assignment", "one procedure union"),
             ("verify_provider", "Project", "src/domain/cloud/providers/access.ts", "Inspect provider requirements", "one active organization"),
             ("trace_hold", "Project", "src/domain/cloud/providers/impact.ts", "Trace a held occurrence", "one shared outage"),
             ("watch_begin", "Operations", "src/domain/cloud/providers/guard-metrics.ts", "Check guarded dispatch", "one observation window")])


def product(name, rec):
    """Build the current Product Pro discovery and component record."""
    c = rec["current"]
    reg = research
    version = REV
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
        if v["basis"] == "proposed":
            continue
        # Presence in source is distinct from verification and deployment.
        if "impl_" + k not in reg["facts"]:
            continue
        m["evidence"][k] = dict(spec=pro.fingerprint(m, k), commit=version)
    pro.validate(m)
    return m


def records():
    previous = read("product")
    pro.validate(previous)
    refresh()
    continuous()
    observations()
    authority()
    check(set(AREAS) == set(LINKS), "Unmapped areas " + str(set(AREAS) ^ set(LINKS)))
    now = product("Engineering review for " + DATE, book)
    verify_features(now)
    audit = bp.audit(book, research)
    paired = bp.review(book, research, product=now)
    release_only = [{"code": "owner_decision_pending", "subject": "blueprint"}]
    check(paired["issues"] == release_only, "Product and blueprint disagree " + rendered(paired))
    check(audit["misses"] == [], "Uncovered obligations " + str(audit["misses"]))
    changed = impact.read_diff(git("diff", "--no-renames", "--name-only", "-z", BASE, REV, "--"))
    report = impact.inspect_range((first_book, first_inventory, previous), (book, research, now),
                                  OWNER, changed)
    check(all(v["issues"] == release_only for v in report["gates"].values()),
          "Source review found a discrepancy")
    return now, audit, report



# Each rule covers an independently reviewable portion of the no-renames
# diff. More than one rule may call for a regression check. These are review
# assignments, never substitutes for direct citations or passed tests.
CHECKS = {
    "control": ("limit_design regime_review", "rebuild local and parent equations, corners, allocations, transition and gain bounds",
                r"(adaptive|operating-lim|operating-ref|invariance|stability|switching|joint[./-]|[cC]ooling|/thermal|/shifting|[rR]egional|handoff)"),
    "signals": ("price_information run_signals", "recheck local knowledge, leases, clock, costs, receipt recovery and review separation",
                r"(recourse|worker-pass|signal|edge-runtime|/shifting|workOffers|workers/fleet|/schedulers|/cloud/(runtime|projects|duti|plan|records|transaction|operat))"),
    "grants": ("scope_agent restore_access", "compare restricted grants and registration, map shared outages and recheck the actual step before begin",
               r"(connection|assignment|provider|guard-|guarded-dispatch|installation|realtime\.spec|system-create\.spec|grant-probe|dispatch-drill|cloud-(impact|loss)|/monitoring|/access|/body\.ts|/agent-kit|/lib/admetos|connected-|/check-deployment|/session|/mcp/|/fleet/)"),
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
    "operating-limits": "operating-limits operating-reference",
    "measurement-policies": "adaptive adaptive-reference",
    "joint-controls": "joint-simplex joint-reference joint-sample",
    "signal-planning": "recourse signal-scheduler",
    "signal-rounds": "signal-round signal-round-convex signal-scheduler",
    "signal-passes": "signal-pass signal-pass-convex",
    "stability": "stability", "switching": "switching",
    "connections": "connection-access connected-providers cloud-providers cloud-connections-local cloud-impact cloud-loss guard-metrics dispatch-drill",
    "assignments": "assignments agent-kit cloud-mcp",
    "grants": "access-plan agent-grants cloud-mcp connected-browser assignments", "agent-studies": "study-session agent-kit",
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
    "study-review": "study-review", "monitoring": "monitoring observability-trace guard-metrics connected-browser",
    "schedules": "trigger-grants cron", "protocol": "mcp-check cloud-mcp agent-kit server-package rate-limits",
    "access": "connected-accounts admetos-members workspace-identity connected-browser",
    "governance": "agent-grants audit-evidence governance-rules",
    "workspace": "workspace-identity governance-auth-settings",
    "operator": "installation-review release-review"
}


def capture_evidence(results, signed, signed_browser, development, build, stage, public, contracts):
    """Never store private paths, runtime records, stdout, credentials or raw test data."""
    import re
    from collections import Counter

    def report(path, allow_pending):
        doc = json.loads(path.read_text())
        check(doc["success"] and not doc["numFailedTests"] and not doc["numTodoTests"], "Incomplete test run")
        checks, pending = {}, {}
        for suite in doc["testResults"]:
            key = pathlib.Path(suite["name"]).relative_to(ROOT).as_posix()
            cases = suite["assertionResults"]
            check(suite["status"] == "passed" and cases and key not in checks and key not in pending,
                  "Incomplete or repeated suite " + key)
            target = pending if any(r["status"] != "passed" for r in cases) else checks
            if target is pending:
                check(allow_pending and all(r["status"] == "skipped" for r in cases), "Unexpected pending suite " + key)
            target[key] = [r["fullName"] for r in cases]
        passed = sum(map(len, checks.values()))
        held = sum(map(len, pending.values()))
        check(doc["numPassedTests"] == passed and doc["numPendingTests"] == held and doc["numTotalTests"] == passed + held,
              "Incomplete suite counts")
        return checks, pending

    checks, held = report(results, True)
    session, none = report(signed, False)
    check(not none and set(held) == {"tests/unit/connected-browser.test.ts"} and session == held,
          "Run the exact deferred session test separately against the compiled app")
    checks.update(session)
    files = {key: len(cases) for key, cases in sorted(checks.items())}
    expected = {f for f in TRACKED if re.fullmatch(r"tests/unit/.+\.test\.tsx?", f)}
    check(files.keys() == expected, "Missing unit suite or unexpected suite")

    def browser(log, signed_in=False):
        body = log.read_text()
        matches = re.findall(r"✓\s+(\d+)\s+(tests/e2e/[A-Za-z0-9_./-]+\.spec\.ts):(\d+):(\d+) › (.*) \([^\n]+\)\s*$",
                             body, re.MULTILINE)
        ids = [int(i) for i, *_ in matches]
        tests = [tuple(m[1:]) for m in matches]
        check(matches and sorted(ids) == list(range(1, len(ids) + 1)) and len(set(tests)) == len(tests)
              and all(m[0] in TRACKED for m in tests), "Missing or duplicated browser cases")
        ending = r"(?=\n)" if signed_in else r"\s*$"
        check(re.search(rf"(?:^|\n)\s*{len(matches)} passed \([^\n]+\)" + ending, body), "Incomplete browser run")
        check(not re.search(r"\d+ (failed|skipped|interrupted|flaky|did not run)", body), "Browser suite incomplete")
        if signed_in:
            check(body.rstrip().endswith("vitest-exit=0"), "Session did not close successfully")
        return sorted(tests), dict(sorted(Counter(m[0] for m in tests).items()))

    cases, previews = browser(build)
    check(cases == browser(stage)[0] == browser(public)[0], "Built, staged and public test identities differ")
    private = browser(signed_browser, True)[1]
    local = browser(development)[1]
    scope = (set(previews), set(private), set(local))
    all_browser = {f for f in TRACKED if re.fullmatch(r"tests/e2e/.+\.spec\.ts", f)}
    check(set.union(*scope) == all_browser and sum(map(len, scope)) == len(all_browser),
          "Every browser suite must belong to exactly one environment")
    check(set(private) == {"tests/e2e/" + f + ".spec.ts" for f in
                           ["guard-monitor", "monitoring", "limited-grant", "agent-grants", "audit-export"]}, "Signed suite changed")
    probes = json.loads(contracts.read_text())
    check(probes["target"] == "public" and probes["ok"] is False, "Review new deployment before changing this record")
    status = {probe["key"]: probe["status"] for probe in probes["rows"]}
    check(len(probes["rows"]) == 7 and status == {
        "issuer": "matched", "registration": "different", "auth": "different", "events": "different",
        "tools": "different", "identity": "matched", "objects": "different"}, "Reassess rollout")
    return {"source": REV, "date": DATE, "organizationAuthorized": False,
            "scope": "Internal engineering record. Counts describe the tested release. No end-user records or raw logs.",
            "connected": {"scope": "Local tests with isolated Convex, load cases and repository contracts. Includes the separately completed signed session test.",
                          "passed": sum(files.values()), "files": files, "completedSeparately": sorted(session)},
            "browsers": {"scope": "Chromium on the built, staged and public sample with tab-local state.",
                         "targets": ["build", "staged", "public"], "passedPerTarget": sum(previews.values()), "files": previews},
            "development": {"scope": "Separate disposable development store. Mock account, two browser contexts, workflow editing and shared projects.",
                            "passed": sum(local.values()), "files": local},
            "signed": {"scope": "Nested in the connected session test. Local Admetos Accounts, Convex and the application build.",
                       "passed": sum(private.values()), "files": private},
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
    return {"source": REV, "review": DATE, "preview": "17a902d54ec719e91436a450a885a107a71ade69",
            "docs": "25ef91624a1d01d5f505255ae33051616bc309d4",
            "public": "https://docs.admetos.si/pipes/lab",
            "publicScope": "Isolated browser example. Changes remain in the current tab.",
            "reviewFolder": REVIEW,
            "organization": {"status": "hold", "decision": "Owner decision pending",
                             "matched": ["Accounts discovery"],
                             "different": ["client registration", "sign-in mode", "event contract", "tool inventory"],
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
                              "decisions": "review/" + REVIEW + "/decisions.md", "guide": "ACTIVE.md"}}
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
    payload["review/" + REVIEW + "/release.json"] = rendered(controls)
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
    if args[:2] == ["--write", "--capture"] and len(args) == 10:
        check(git("rev-parse", "HEAD").decode().strip() == REV, "Capture at the pinned application revision")
        observed = capture_evidence(*map(pathlib.Path, args[2:]))
    else:
        check(args in ([], ["--write"]), "Expected [--write [--capture VITEST_JSON SIGNED_JSON SESSION_LOG DEV_LOG BUILD_LOG STAGED_LOG PUBLIC_LOG CHECK_JSON]]")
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
