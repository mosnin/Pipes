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
BASE = "4df27983a0b52682e249e49325cee4db46fc9cad"
REV = "0a3287a8675677a6cc4a5425619b8f3280b4b5e5"
DATE = "2026-12-29"
REVIEW = DATE + "-systems"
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
    revise("Two visible paths can depend on the same hidden quantity, service or supply.",
           repo_link("docs/product/protection.md"),
           "Record installation identity, direction, joint losses, control costs and separate obligations.",
           "Test the full graph against a shared failure and recheck the feasible price after excluding one change.")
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
        reviewed = {"next"} | ({"description"} if key == "operator" else set())
        check(set(fields) <= reviewed, f"Reassess {key} changes in {fields}")
        current = board["nodes"][node]
        finding = research["facts"]["impl_" + node]
        check(finding["reference"].startswith(f"https://github.com/{OWNER}/blob/{REV}/"),
              "Stale implementation reference for " + node)
        if key == "operator":
            finding["finding"] = feature["description"]
            current.update(job=finding["finding"], requirement=finding["finding"],
                           acceptance="Inspect deployment readiness, scoped support activity, retry allowances and document timeouts.",
                           failure="Limit instance-local counters to authorized operators and keep uncertain writes unresolved.")
    research["facts"]["public_check"].update(
        finding="Public issuer discovery alone cannot prove that the client has the required connection scope or event and tool declarations.",
        test="Compare client scopes, sign-in mode, event contract and typed operations separately.")
    check(book["history"][:-1] == first_book["history"] and book["history"][-1]["map"] == first_book["current"],
          "A past Product Pro revision changed")


def installed():
    area("map-levels", "src/domain/studio/levels/choose.ts", "studio",
         "Expand selected parts under one point limit and account for hidden wiring.",
         "Keep pinned occurrences visible or explain which limit prevents it.")
    area("structure", "src/domain/studio/structure/tree.ts", "studio map_levels",
         "Compare occurrences in layers and rings and account for every folded crossing in each direction.",
         "Hold interpretations that conflate installed identity, definition and direction.")
    area("separation", "src/domain/studio/separation/study.ts", "structure",
         "Resolve a path inside the boundary and check one separating set and its disjoint routes.",
         "Show the internal break when a folded drawing appears connected.")
    area("causes", "src/domain/studio/separation/causes.ts", "separation",
         "Compare installed failures with shared events and verify lost and surviving routes independently.",
         "Retain both bounds and any excluded events on an unfinished search.")
    area("protection", "src/domain/studio/separation/protect.ts", "causes",
         "Check every route tolerance after joint changes and preserve the tested selection and price bounds.",
         "Keep an unresolved price distinct from an unavoidable loss and from a verified least cost.")
    part("protection_witness", "Control price evidence", "Evidence", "specialist",
         "Verify why each affordable crossing forces intervention and when its price certifies the minimum.",
         "Compare total charges with control costs and the feasible plan under the same assumptions.",
         "Reject a route guarantee based only on the displayed loss columns.",
         "kernels/structure/Protection.lean", "protection")
    fact("shared_meter", "tests/unit/protection.test.ts",
         "A change can address multiple failures, and touching a loss can still leave a route disconnected.",
         challenged="impl_protection", test="Compare every subset of changes and losses on small independent graphs.",
         consequence="Keep the complete path check separate from the pricing argument.")
    board["nodes"]["protection"]["facts"].append("shared_meter")
    fact("folded_gap", "tests/unit/separation.test.ts",
         "Two links meeting a folded component can terminate on unrelated quantities.",
         challenged="impl_separation", test="Expand the apparent crossing and check the original directed graph.",
         consequence="Report a break inside the component even when a compact drawing suggests a route.")
    board["nodes"]["separation"]["facts"].append("folded_gap")
    journey("reach_service", "Design engineer", "An installation has repeated drives with a common failure mode.",
            "Protect the required measurements with the least verified spend under the stated losses.",
            "studio map_levels structure separation causes protection protection_witness",
            "System revision, boundary, direction, tolerances, failure assignments, selected controls and witnesses.",
            "Hold any physical change. Preserve the first unavoidable loss or unfinished price range.",
            "Load the original revision, check the study and reconsider one cost or shared dependency.",
            "Does a feasible selection meet every tolerance and match the lower bound?",
            "The checked route results and least cost agree.", "Submit the option for an independent engineering review.",
            "One service fails or the price is unresolved.", "Keep the evidence and challenge the assumptions.")
    support("service_path", "Service designer", "Systems engineer", "A drawing conceals a missing route or common fault.",
            "The owner can replay the crossing, a cheaper alternative and the remaining gap.",
            "A rank changed or a cut cannot be reproduced.", "Recover the exact revision, boundary and cause assignments.",
            "Visual redundancy can mask dependence on the same underlying source.",
            "reach_service", "map_levels structure separation causes protection protection_witness",
            [("open_layers", "Studio", "src/components/studio/structure/diagram.tsx", "Follow installed links at a chosen depth", "one hierarchy"),
             ("inspect_cut", "Studio", "src/domain/studio/separation/flow.ts", "Check disjoint paths and a separating set", "one directed service"),
             ("review_events", "Studio", "src/domain/studio/separation/minimize.ts", "Bound the least simultaneous loss", "one event model"),
             ("check_plan", "Studio", "src/domain/studio/separation/protection-report.ts", "Recalculate a saved plan", "one revision and study")])


def reliability_review():
    revise("A connected route does not determine how long a service is usable when a repair crew is shared.",
           repo_link("docs/product/outage-risk.md"),
           "Record rate evidence, competing repairs and the distribution of time outside service.",
           "Repeat the same incident with a different crew rule and expose sensitivity to the supplied rates.")
    area("repairs", "src/domain/studio/repairs/forecast.ts", "reliability",
         "Allocate shared repair capacity under one incident and compare priority with periodic review.",
         "Reject infeasible effort, unsupported dependencies and uncontrolled state growth.")
    area("repair-rates", "src/domain/studio/repairs/rates/review.ts", "repairs",
         "Keep time at risk and actual repair exposure separate and check rates against observation intervals.",
         "Keep sparse observations, censored periods and missing exposure visible.")
    area("outage-risk", "src/domain/studio/repairs/outage/distribution.ts", "repairs",
         "Report the probability of exceeding the downtime budget and the severe-loss tail under one model.",
         "Retain numerical bounds at the budget and reject an unresolved comparison.")
    area("repair-tracking", "integrations/fabric1/repair-metrics.mjs", "repairs repair_rates outage_risk",
         "Keep candidate and reference measures, unit scales and opaque IDs together in the exported comparison.",
         "Hold a mismatched policy, reference, snapshot or unavailable tracking destination.")
    fact("duplicate_incident", "tests/unit/repair-tracking.test.ts",
         "Numerical comparisons are only meaningful on compatible incidents and consistent reference plans.",
         challenged="impl_repair_tracking", test="Change the reference, replay the export and inspect rejected inputs.",
         consequence="Keep exports manual and verify the parent experiment before recording any child run.")
    board["nodes"]["repair_tracking"]["facts"].append("duplicate_incident")
    journey("staff_repairs", "Reliability lead", "A service exceeds its downtime allowance despite adequate average availability.",
            "Compare repair schedules against a common incident, observation window and loss budget.",
            "studio reliability repairs repair_rates outage_risk repair_tracking",
            "Failure tree, rates and exposure, staffing limits, reference plan, tail bounds and numeric comparison.",
            "Withhold a policy change or external upload when the assumptions or destination differ.",
            "Rebuild the comparison against the pinned incident and inspect the open tail interval.",
            "Do rate assumptions and downtime risk support the proposed priority rule?",
            "The recorded comparison is consistent and the budget result is decisive.", "Forward the comparison to the service owner.",
            "The clocks are uninformative or the loss interval crosses the target.", "Request more observations or review a different rule.")
    support("rate_history", "Reliability analyst", "Service owner", "Two repairs report the same mean with different risk.",
            "Inspect compatible time windows, crew exposure and a checked export.",
            "Comparison inputs diverge or the rate interval remains open.", "Recover the original log and baseline plan.",
            "An outage budget concerns the distribution over the horizon.", "staff_repairs",
            "repairs repair_rates outage_risk repair_tracking",
            [("replay_rates", "Agent kit", "integrations/fabric1/clocks.mjs", "Recount failure and service exposure", "one observation history"),
             ("check_tail", "Studio", "src/domain/studio/repairs/outage/report.ts", "Review loss limits", "one fixed policy"),
             ("compare_repairs", "Agent kit", "integrations/fabric1/repair-metrics.mjs", "Inspect numerical tracking rows", "one reference and its alternatives")])


def observe_change():
    revise("A component that accepts the same inputs can refuse a later command after a private step.",
           repo_link("docs/product/interfaces.md"),
           "Check the behavior available to the local owner before releasing a substitution.",
           "Require a reproducible public history, a decision from allowed readings and a separate root check.")
    area("interfaces", "src/domain/studio/interfaces/compare.ts", "states",
         "Reproduce a refusal, mismatch or hidden cycle after the same public history.",
         "Preserve unknown comparisons when the finite review reaches its limit.")
    area("watch", "src/domain/studio/watch/solve.ts", "states",
         "Check recurring progress from the permitted readings and known commands at each reachable state.",
         "Return the conflicting possibilities when a choice requires hidden information.")
    area("contributions", "src/domain/studio/contributions/values.ts", "studio experiments",
         "Reconcile signed contributions with a fixed comparison and inspect sibling interactions.",
         "Keep the unexplained remainder or incompatible experiment visible.")
    area("transitions", "src/domain/studio/transitions/solver.ts", "studio scenarios",
         "Check every allowed partial installation against required margins before proposing a wave.",
         "Preserve a failing intermediate configuration even when the final design passes.")
    area("arrival", "src/domain/studio/arrival/game.ts", "transitions",
         "Carry the current state through uncertain completion times and constrain each decision by known history.",
         "Keep an unsafe arrival sequence or a decision needing future knowledge.")
    area("timed-handoffs", "src/domain/cloud/timed/compile.ts", "transitions projects",
         "Map a reviewed schedule to observer and reviewer tasks for each occurrence, preserving the time reference.",
         "Reject a stale plan or an observation for another instance.")
    area("observers", "src/domain/cloud/timed/order.ts", "timed_handoffs",
         "Issue one scoped observation order and compare its receipt with the project journal.",
         "Hold a lost reply until the original record and exposure are reconciled.")
    fact("unobservable_choice", "tests/unit/watch.test.ts",
         "Different private situations can require opposite responses after identical sensor reports.",
         challenged="impl_watch", test="Vary the paid readings and search for an ambiguous decision or missed checkpoint.",
         consequence="Price observations before accepting a controller that relies on that distinction.")
    board["nodes"]["watch"]["facts"].append("unobservable_choice")
    fact("unsettled_order", "tests/unit/observation-order-convex.test.ts",
         "A missing reply can coexist with a recorded observation and a consumed allowance.",
         challenged="impl_observers", test="Replay a committed order and inspect its record in a second transaction.",
         consequence="Reconcile the journal before issuing further work.")
    board["nodes"]["observers"]["facts"].append("unsettled_order")
    journey("replace_component", "Component maintainer", "Two versions share an interface but operators see different choices.",
            "Check the substitution and the readings a local controller needs.",
            "studio states interfaces watch upgrades",
            "Versions, visible history, differing commands, hidden transitions, selected readings and root review.",
            "Hold the replacement while the local decision or a root obligation is unresolved.",
            "Load the original versions and replay the shortest conflicting history before the next review.",
            "Can every affected installation still respond with the permitted observations?",
            "The required behavior, local policy and root checks agree.", "Request approval for the checked instances only.",
            "A refusal, hidden cycle or missing reading remains.", "Retain the old implementation and report the first conflicting observation.")
    journey("install_waves", "Change manager", "A coordinated deployment has a safe endpoint but uncertain arrival times.",
            "Select a change order whose partial states and delayed responses meet the conditions.",
            "studio experiments contributions transitions arrival",
            "Baseline, change contributions, wave schedule, reserve, admissible delays and observed decisions.",
            "Preserve a failing prefix and hold any change dependent on future observations.",
            "Replay that branch from the original state and check a smaller first wave.",
            "Does a fixed or responsive plan satisfy the bounded delay cases?",
            "All modeled branches pass using only visible history.", "Submit the timetable to a separate project review.",
            "A branch fails or falls outside the modeled horizon.", "Keep the current installation and revise the proposal.")
    journey("confirm_handoff", "Field observer", "A versioned handoff needs an independent record from each copy.",
            "Join one measured observation to the correct order and recover an ambiguous acknowledgement.",
            "transitions timed_handoffs projects observers reconcile",
            "Occurrence, clock, real or sample environment, order, attempt, receipt, evidence and review.",
            "Withhold repeat action until the project settles any earlier attempt.",
            "Read the journal for the same order and compare its version, position and receipt.",
            "Does the accepted record identify the expected occurrence and attempt?",
            "A matching entry is confirmed once.", "Forward the evidence for independent approval.",
            "The receipt is missing, belongs elsewhere or reports a discrepancy.", "Retain the unresolved exposure and contact the project owner.")
    support("installed_change", "Change manager", "Systems owner", "A replacement or timed change cannot be repeated.",
            "Rebuild the observable choice, affected configuration and original evidence.",
            "A private action, arrival or lost reply changes the decision.", "Restore the version pins and inspect the earliest divergence.",
            "Matching final outputs cannot establish safe intermediate use.",
            "replace_component install_waves confirm_handoff",
            "interfaces watch contributions transitions arrival timed_handoffs observers",
            [("read_peer", "Studio", "src/domain/studio/interfaces/reduce.ts", "Compare observable histories", "one pair of interfaces"),
             ("price_sensor", "Studio", "src/domain/studio/watch/price.ts", "Review a minimum sensor set", "one checkpoint and price list"),
             ("test_delay", "Studio", "src/domain/studio/arrival/simulation.ts", "Replay a completion sequence", "one initial state"),
             ("find_order", "Project", "src/domain/cloud/timed/ledger.ts", "Locate time and occurrence evidence", "one handoff attempt")])


def operate_review():
    revise("A catalog entry can be missing on a live host or require more access than a worker should have.",
           repo_link("docs/product/installation-coverage.md"),
           "Review scoped definitions, actual assignment boundaries, unresolved replies and evaluation coverage together.",
           "Compare the least grant against the observed host, then rerun the same workload mix before increasing scale.")
    area("installation", "src/domain/product/contracts/portfolio.ts", "skills gateway",
         "Compare the reference declaration with the supplied manifest and discovery. Find the covered task bundles.",
         "Keep undeclared, absent, changed and unverified operations separate.")
    area("fleet-access", "integrations/fabric1/fleet.mjs", "skills assignments",
         "Separate incompatible role requests and price extra read access and descriptor transfer.",
         "Return the conflicting role constraints without proposing a broader live delegation.")
    area("work-mix", "integrations/fabric1/work-mix.mjs", "outcomes evals",
         "Use a common admission mix to compare every start, including unresolved work.",
         "Preserve missing groups and reversals under a shifted mix instead of picking a winner.")
    part("document_recovery", "Document timeout review", "Operations", "specialist",
         "Review local read and write timeouts, bounded retries and unconfirmed replies.",
         "Recheck the original mutation and grant under contention with the same idempotency information.",
         "Preserve a conflict or lost reply and respect the retry budget.",
         "src/lib/convex/recovery.ts", "operator")
    fact("saved_reply", "tests/unit/document-recovery-convex.test.ts",
         "The same retry path can report a current revision conflict or an already committed result.",
         challenged="impl_document_recovery", test="Race a second write against retry and separately discard a success response.",
         consequence="Inspect the actual receipt and revision before issuing a new command.")
    board["nodes"]["document_recovery"]["facts"].append("saved_reply")
    journey("assign_team", "Automation owner", "A team needs the smallest viable installation for several isolated roles.",
            "Discover the precise declarations and grants needed to perform the approved tasks.",
            "skills installation assignments fleet_access grants",
            "Requested skills, reference, host report, unavailable tools, descriptor sizes, read exposure and role plan.",
            "Issue no credentials when role separation, discovery, membership or authority is unclear.",
            "Refresh the host view and compare the exact required tasks before a new grant review.",
            "Can the proposed team operate within both the installed and delegated limits?",
            "The definitions and role boundaries agree.", "Submit only the necessary access for owner review.",
            "A declaration is missing or a role would gain excess access.", "Narrow the work and return the gap to the administrator.")
    journey("compare_intake", "Evaluation lead", "A service appears faster after the mix of incoming requests changed.",
            "Distinguish a better policy from easier work and unfinished cases.",
            "telemetry outcomes work_mix evals",
            "Admission counts, unresolved bounds, common weighting, missing groups and a reversal threshold.",
            "Withhold a ranking when open cases or a plausible shift reverse it.",
            "Collect the missing group and repeat with a documented reference population.",
            "Does the comparison hold for the stated population and open work?",
            "The interval and sensitivity test retain the direction.", "Submit a bounded trial with independent follow-up.",
            "A credible mix or missing outcome changes the direction.", "Report uncertainty and keep the original comparison.")
    journey("recover_document", "Application operator", "A project update times out during contention.",
            "Distinguish an eligible bounded retry, a competing write and an unknown result.",
            "operator document_recovery telemetry reconcile",
            "Operation type, deployment instance, counter window, original request, current revision and receipt.",
            "Suspend new commands while the original effect is uncertain.",
            "Read the current journal, reconcile the earlier attempt and refresh the revision.",
            "Can the original operation be confirmed with its original authority?",
            "An existing result or a definite conflict is recorded.", "Resume from that state under current authorization.",
            "The reply is missing or access has changed.", "Retain uncertainty and escalate for operator review.")
    support("limited_service", "Application operator", "Installation owner", "A proposed workload or retry exceeds a known boundary.",
            "Determine what is installed, who can execute it and which results are confirmed.",
            "Incomplete discovery, missing work or a conflicting write.", "Return to the pinned operations and the original receipt.",
            "Counting tools, successful jobs or retries alone can hide a blocked operation.",
            "assign_team compare_intake recover_document", "installation fleet_access work_mix document_recovery",
            [("scope_tools", "Product map", "src/domain/product/contracts/impact.ts", "Inspect missing declarations", "one catalog comparison"),
             ("split_roles", "Agent kit", "integrations/fabric1/fleet.mjs", "Inspect incompatible roles", "one assignment plan"),
             ("bound_open", "Evaluations", "integrations/fabric1/work-mix.mjs", "Include missing and unresolved starts", "one reference mix"),
             ("retry_window", "Release review", "src/components/admin/document-recovery.tsx", "Inspect instance-local retry counters", "one server process")])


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
    installed()
    reliability_review()
    observe_change()
    operate_review()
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
    "installed": ("reach_service", "compare two views of installed endpoints and replay cuts, simultaneous losses and protection budgets",
                  r"(structure|separation|causes|/levels|map-levels|verify-levels|[pP]rotect|[sS]haredCauses|[wW]ireSeparation|/twins|/arrange)"),
    "incident": ("staff_repairs", "check effort allocation, failure rates under exposure, loss distribution and reference identity",
                 r"(repair|outage|clocks|/incident|/availability|/confidence|/bernstein|/inference|/rates/)"),
    "observability": ("replace_component", "replay indistinguishable histories, refusals, reading costs and subscriber limits",
                      r"(interface|checkpoints|watch|/sorter|/carousel|/desks|[sS]ensor|/observer|subscribe)"),
    "handover": ("install_waves confirm_handoff", "reprice partial changes, local observation, delay windows and lost replies",
                 r"(timed|handoff|/order|observation|/arriv|changeover|transition|/waves|contribution|/shift-transfer|/shift-campus)"),
    "coverage": ("assign_team compare_intake recover_document", "compare installed tools, scoped roles, cohort mix and the document retry guard",
                 r"(installation|credential|assignment|product/contracts|fleet|recovery|work-mix|case-mix|mix-examples|view-recovery|/admin|/lazy|deferred|/load|/loader|/client\.|/vitals|role-|error-boundary|calculation[.-])"),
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
    "map-levels": "levels", "structure": "structure structure-model", "separation": "separation",
    "causes": "causes separation", "protection": "protection protection-evidence causes cloud-mcp",
    "watch": "watch watch-review watch-offline", "interfaces": "interfaces interface-evidence interface-observers",
    "repairs": "studio-repairs repair-offline", "repair-tracking": "repair-tracking",
    "repair-rates": "repair-rates", "outage-risk": "outage-risk",
    "contributions": "studio-contributions", "transitions": "studio-transitions", "arrival": "studio-arrival",
    "timed-handoffs": "timed-handoff timed-handoff-convex", "observers": "observation-order observation-order-convex observation-worker",
    "work-mix": "work-mix", "fleet-access": "fleet-plan assignments", "installation": "installation-coverage",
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
    "operator": "installation-review release-review document-recovery document-recovery-convex"
}


def capture_evidence(results, signed, signed_browser, operator_json, operator_browser, development, build, stage, public, contracts):
    """Never store private paths, runtime records, stdout, credentials or raw test data."""
    import re
    from collections import Counter

    def report(path, allow_pending):
        doc = json.loads(path.read_text())
        check(doc["success"] and not doc["numFailedTests"] and not doc["numTodoTests"], "Incomplete test run")
        checks, pending = {}, {}
        for suite in doc["testResults"]:
            # A clean test worktree can sit next to the reviewed checkout.
            # Match exact test bytes, including tests run against a built app.
            physical = pathlib.Path(suite["name"]).resolve(strict=True)
            # Keep nested suites (for example tests/unit/dynamics/) and
            # require the exact tests/unit boundary before checking the blob.
            _, marker, tail = physical.as_posix().rpartition("/tests/unit/")
            check(bool(marker), "Expected a unit test path")
            key = "tests/unit/" + tail
            check(key in TRACKED and re.fullmatch(r"tests/unit/.+\.test\.tsx?", key) and
                  physical.read_bytes() == at(REV, key), "Unpinned test source " + key)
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
    operator, pending = report(operator_json, False)
    check(not pending and operator == session, "Operator harness must be the pinned session test")
    checks.update(session)
    files = {key: len(cases) for key, cases in sorted(checks.items())}
    expected = {f for f in TRACKED if re.fullmatch(r"tests/unit/.+\.test\.tsx?", f)}
    check(files.keys() == expected, "Missing unit suite or unexpected suite")

    def browser(log, signed_in=False):
        body = log.read_text()
        matches = re.findall(r"✓\s+(\d+)\s+(?:[.A-Za-z0-9_/-]+/)?(tests/e2e/[A-Za-z0-9_./-]+\.spec\.ts):(\d+):(\d+) › (.*) \([^\n]+\)\s*$",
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
    operator_files = browser(operator_browser, True)[1]
    check(set(operator_files) == {"tests/e2e/installation-review.spec.ts"} and not set(private) & set(operator_files),
          "Expected a separate operator eligibility and recovery exercise")
    private.update(operator_files)
    local = browser(development)[1]
    scope = (set(previews), set(private), set(local))
    all_browser = {f for f in TRACKED if re.fullmatch(r"tests/e2e/.+\.spec\.ts", f)}
    check(set.union(*scope) == all_browser and sum(map(len, scope)) == len(all_browser),
          "Every browser suite must belong to exactly one environment")
    check(set(private) == {"tests/e2e/" + f + ".spec.ts" for f in
                           ["guard-monitor", "monitoring", "limited-grant", "agent-grants", "audit-export",
                            "role-grant", "mcp-catalog", "installation-review"]}, "Signed suite changed")
    probes = json.loads(contracts.read_text())
    check(probes["target"] == "public" and probes["ok"] is False, "Review new deployment before changing this record")
    status = {probe["key"]: probe["status"] for probe in probes["rows"]}
    check(len(probes["rows"]) == 7 and status == {
        "issuer": "matched", "registration": "different", "auth": "different", "events": "different",
        "tools": "different", "identity": "matched", "objects": "different"}, "Reassess rollout")
    return {"source": REV, "date": DATE, "organizationAuthorized": False,
            "scope": "Internal engineering record. Counts describe the tested release. No end-user records or raw logs.",
            "connected": {"scope": "Local tests with isolated Convex, load cases and repository contracts. Counts the signed session test once across two roles.",
                          "passed": sum(files.values()), "files": files, "completedSeparately": sorted(session)},
            "browsers": {"scope": "Chromium on the built, staged and public sample with tab-local state.",
                         "targets": ["build", "staged", "public"], "passedPerTarget": sum(previews.values()), "files": previews},
            "development": {"scope": "Separate disposable development store. Mock account, two browser contexts, workflow editing and shared projects.",
                            "passed": sum(local.values()), "files": local},
            "signed": {"scope": "Two connected session runs, including an operator fixture with a document timeout. Local Admetos Accounts, Convex and the application build.",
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
    return {"source": REV, "review": DATE, "preview": "ef2e794591cb53f68b168a336ca83d4d7352d15f",
            "docs": "19d631c314353627ff7f66a11290feed8f7b8b5d",
            "public": "https://docs.admetos.si/pipes/lab",
            "publicScope": "Isolated browser example. Changes remain in the current tab.",
            "reviewFolder": REVIEW,
            "organization": {"status": "hold", "decision": "Owner decision pending",
                             "matched": ["Accounts discovery", "product identity"],
                             "different": ["client registration", "sign-in mode", "event contract", "object declarations", "tool inventory"],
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
    if args[:2] == ["--write", "--capture"] and len(args) == 12:
        check(git("rev-parse", "HEAD").decode().strip() == REV, "Capture at the pinned application revision")
        observed = capture_evidence(*map(pathlib.Path, args[2:]))
    else:
        check(args in ([], ["--write"]), "Expected [--write [--capture VITEST_JSON SIGNED_JSON SESSION_LOG OPERATOR_JSON OPERATOR_LOG DEV_LOG BUILD_LOG STAGED_LOG PUBLIC_LOG CHECK_JSON]]")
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
