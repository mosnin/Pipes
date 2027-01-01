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
BASE = "3af87b383d25eb8b66de5906fa584d8eaf09b52e"
REV = "8f41c3ccf717d9f2d82bcc37d9398a6722292a1c"
DATE = "2027-01-01"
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
    revise("Local checks omit shared supply, installation choices and measurements that fit several starts.",
           repo_link("docs/product/measurement-trace.md"),
           "Model the installed occurrences, their shared conditions and the cost of distinguishing an overloaded start.",
           "Repeat the whole-system case and find a passing start at a common error endpoint.")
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


def revise_installation():
    area("version-review", "src/domain/studio/merge/review.ts", "studio structure",
         "Compare a merged draft with the common ancestor and both contributors under the original tests.",
         "Keep competing values visible. Passing samples cannot settle an unfinished search.")
    area("alternatives", "src/domain/studio/merge/search.ts", "version_review",
         "Find edits that interact after composition and replay the proposed withdrawals.",
         "Keep an unfinished search separate from a checked minimum and reproduce the combined failure first.")
    area("port-contracts", "src/domain/studio/contracts/study.ts", "studio",
         "Evaluate the port guarantee across its declared domain and check a proposed relation on every copy.",
         "Record the first failed relationship. Keep affine evidence separate from a dynamic safety decision.")
    area("port-context", "src/domain/studio/ports/study.ts", "port_contracts structure",
         "Identify each directed connection through its enclosing assemblies and compare two installed copies.",
         "Withhold reuse when an interface changes or the occurrence review is incomplete.")
    area("wiring", "src/domain/studio/wiring/space.ts", "port_context",
         "Enumerate type-compatible connections at one occurrence, reproduce a failed load and retest a selected layout.",
         "Report the number of untested layouts and keep feedback and load checks distinct from type matching.")
    fact("composed_edits", "tests/unit/alternatives.test.ts",
         "Two contributions can disagree only after they share an enclosing assembly.",
         challenged="impl_version_review", test="Restore the selected edits and rerun the original joint checks.",
         consequence="Carry the base and both contributions through the review.")
    board["nodes"]["version_review"]["facts"].append("composed_edits")
    journey("combine_edits", "Integration engineer", "Two teams changed copies of the same subassembly.",
            "Choose a compatible revision that still carries the intended signals.",
            "studio structure version_review alternatives port_contracts port_context wiring",
            "A three-way comparison, a reproducible interaction and a tested installation path.",
            "Retain unresolved choices with the exact source versions and the first failed case.",
            "Reopen all three revisions. Check the selected withdrawals on the original occurrence.",
            "Can the accepted edits still meet the interface and load checks?",
            "The reviewed revision preserves the required relations under the declared tests.",
            "Send the installed candidate for independent review.",
            "A decision, layout or relationship is still in doubt.",
            "Keep the draft separate and return the failing example to its author.")
    support("integration_change", "Contributor", "Integration engineer", "A merge appears to work in isolation.",
            "Both teams can reproduce the decision in the installed context.",
            "A changed port invalidates an earlier check.", "Rebuild the revision from its three inputs and trace the original signals.",
            "An edit that succeeds on a single instance can conflict with an enclosing constraint.",
            "combine_edits", "version_review alternatives port_contracts port_context wiring",
            [("merge_inputs", "Studio", "src/domain/studio/merge/reconcile.ts", "Resolve concurrent edits", "three revisions"),
             ("find_interaction", "Studio", "src/domain/studio/merge/alternatives.ts", "Retest a group of edits", "one combined version"),
             ("follow_parent", "Studio", "src/domain/studio/ports/reach.ts", "Trace the parent signal", "one installed port"),
             ("test_layout", "Studio", "src/domain/studio/wiring/study.ts", "Exercise a connection plan", "one occurrence and load set")])


def study_installed_choices():
    area("startup", "src/domain/studio/wiring/contingency.ts", "wiring",
         "Select before startup and compare all declared loads compatible with the same reading.",
         "Preserve ties at a common interval endpoint and keep a partial fallback separate from complete coverage.")
    area("installed-modes", "src/domain/studio/modes/study.ts", "startup",
         "Install one plan at multiple occurrences and retest the enclosing system at two resolutions.",
         "Refuse a decision on incomplete coverage or a reading compatible with a failed case.")
    area("joint-capacity", "src/domain/studio/scale/study.ts", "installed_modes shared_pools",
         "Count the tested starts, local failures and pool overloads. Compare a priced change under the same budget.",
         "Keep coupled blocks together, include unclassified cases and withhold any unsupported optimum.")
    area("shared-conditions", "src/domain/studio/scale/couple.ts", "joint_capacity",
         "Count each compatible load once and replay a shortage on the original unsplit model.",
         "Stop a capacity edit that depends on conditional coverage or partial observations.")
    area("measurement-trace", "src/domain/studio/scale/panel.ts", "shared_conditions",
         "Compare one target with every pass, locate an indistinguishable alternative or verify minimum price.",
         "Hold a proposed panel when intervals touch, a case remains unchecked or the search stops early.")
    part("panel_witness", "Sensor price and overlap proof", "Evidence", "specialist",
         "Check the separation count and price argument relative to a reviewed table of possible measurements.",
         "Rebuild the table from the source, compare the proof and independently challenge one cost.",
         "Treat the result as conditional on the inputs. An exported proof grants no authority to install sensors.",
         "kernels/structure/Measurement.lean", "measurement_trace")
    fact("closed_endpoint", "tests/unit/measurement-trace.test.ts",
         "A reading exactly on two error limits can support a safe and an overloaded start under the same conditions.",
         challenged="impl_measurement_trace", test="Repeat the sensor plan at errors of 2 and 2.5. Replay a compatible passing alternative.",
         consequence="Show a remaining ambiguity and require separate approval for any physical change.")
    board["nodes"]["measurement_trace"]["facts"].append("closed_endpoint")
    fact("private_grid", "tests/unit/example-cases.test.ts",
         "A private copy of an example can have a different authority and lifetime even when the models are identical.",
         challenged="impl_joint_capacity", test="Change the observations, revisit the example and check two independent copies.",
         consequence="Limit process reuse to complete local results built from public library code.")
    board["nodes"]["joint_capacity"]["facts"].append("private_grid")
    fact("measurement_revocation", "tests/unit/agent-measurements.test.ts",
         "An agent can lose its workspace grant between two reads of the same study.",
         challenged="impl_measurement_trace", test="Exercise the signed read through the gateway, apply an agent revocation and repeat it before expiry.",
         consequence="Treat tool discovery and cached local simulations as independent from permission to read.")
    board["nodes"]["measurement_trace"]["facts"].append("measurement_revocation")
    fact("review_scopes", "tests/unit/connected-providers.test.ts",
         "A product update can add 32 tool declarations while an existing workspace keeps its original 41 and lacks catalog access.",
         challenged="impl_installation", test="Rehearse a registration, refuse stale and member approvals, then accept the tools and check the Connections audience again.",
         consequence="Review tool changes, machine scopes and individual product grants separately. A personal grant cannot open a workspace connection.")
    board["nodes"]["installation"]["facts"].append("review_scopes")
    board["nodes"]["connections"]["facts"].append("review_scopes")
    area("replacement-limits", "src/domain/studio/allowance/solve.ts", "shared_pools port_context",
         "Reconcile the highest uniform reservation with the first rejected unit across the chosen installations.",
         "Report an infeasible zero and an unspecified retained reservation separately. Never apply a change from the report.")
    part("limit_witness", "Reservation proof", "Evidence", "specialist",
         "Check a blocked replacement or a largest whole allowance independently of the browser display.",
         "Rebuild the ledger from the source, verify the source digest and replay the exported proof in Lean.",
         "Stop on a changed model, missing declaration, mismatched proof or unsupported overlap.",
         "kernels/resource/proof/Allowance.lean", "replacement_limits")
    fact("reserve_copies", "tests/unit/allowance.test.ts",
         "Changing just one processor can leave the other 31 at their installed wattage. A uniform replacement covers all 32 charges.",
         challenged="impl_replacement_limits", test="Compare 19,000 W at one location and 1,562 W at each copy. Replay the first rejected unit.",
         consequence="Carry the target set, retained load and resource identity into review before choosing a part.")
    fact("select_occurrence", "tests/e2e/component-search.spec.ts",
         "In a 165-system installation, the same spare label occurs in four regions. One selection can change the wrong review scope.",
         challenged="impl_port_context", test="Search across pages, pick a complete path by keyboard and cancel a second selection on a phone.",
         consequence="Keep the chosen installation visible. Test the port matrix independently of the outer page width.")
    fact("missing_reservation", "tests/unit/allowance.test.ts",
         "A known zero is a constraint. An undeclared load outside the change can invalidate the entire bound.",
         challenged="impl_limit_witness", test="Remove a retained declaration and contrast the missing result with zero capacity and a blocked tree.",
         consequence="Withhold the proof and ask for declarations when the physical assumptions are incomplete.")
    fact("reservation_tool", "tests/unit/cloud-mcp.test.ts",
         "The same study supports a single read without granting authority to edit any occurrence.",
         challenged="impl_replacement_limits", test="Request the limit through inspect_assembly with a read grant and attempt the protected write.",
         consequence="Report the result independently from a decision to install a replacement.")
    board["nodes"]["port_context"]["facts"].append("select_occurrence")
    board["nodes"]["limit_witness"]["facts"].append("missing_reservation")
    board["nodes"]["replacement_limits"]["facts"].extend(["reserve_copies","reservation_tool"])
    area("reporting-delay", "src/domain/studio/schedules/reporting/study.ts", "turn_policies policy_component",
         "Use only reports that have arrived. Cover all outside histories under the requested bounds or return an obstruction.",
         "Separate missing orders, information conflict and insufficient resources. Never treat unknown schedules as passing.")
    part("causal_controller", "Controller review", "Evidence", "specialist",
         "Check the chosen dispatcher before giving an agent permission to save a separate system.",
         "Replay the finite histories, check the pricing and compare the exact review with the generated controller.",
         "Stop on a changed review, unsatisfied limit, mismatched assignment or unsupported input clock.",
         "src/domain/studio/schedules/reporting/draft.ts", "reporting_delay grants")
    part("usage_commit", "Workspace usage", "Administration", "context",
         "Charge admitted work once in its workspace and enforce the plan when the work starts.",
         "Two independent callers contest the last included run. Only the admitted work and its charge persist.",
         "Reconcile an uncertain acknowledgement. Refuse work with incomplete history until indexing finishes.",
         "src/domain/usage/admission.ts", "settings projects telemetry")
    fact("hidden_lane", "tests/unit/reporting-delay.test.ts",
         "At four extra turns of delay, two different outside histories can require incompatible choices before the dispatcher can tell them apart.",
         challenged="impl_reporting_delay", test="Compare turns 3 through 6 at delays three and four. Keep both routing designs and the same prices.",
         consequence="Report the two histories and the decision where their information is identical. Do not propose a controller for that assignment.")
    fact("value_of_time", "docs/product/review/reporting-delay.json",
         "Control of turns 1, 4, 5 and 6 keeps the worst cost at 28 through two extra turns. Without reports the smallest guarantee is 30.",
         challenged="impl_reporting_delay", test="Keep the same number of owned turns and replay all four outside histories at each distinct delay.",
         consequence="Show the price of the two units of reserve separately from any change in authority.")
    fact("replay_review", "tests/unit/cloud-mcp.test.ts",
         "A retained controller depends on the resource terms, authority assignment and delayed observations as well as the study.",
         challenged="impl_causal_controller", test="Change prices, delays and protected turns separately after review and send the original receipt to derive_assembly.",
         consequence="Reconstruct the controller in the workspace and reject changed evidence before storing a draft.")
    fact("offline_observer", "scripts/verify-reporting.mjs",
         "A covering plan must make equal decisions on equal visible histories, including those that occur only in a different design.",
         challenged="impl_causal_controller", test="Check each witness against Systems Pro and test altered costs, paths and Lean claims.",
         consequence="Expose the finite pass table and the proof boundary separately from the physical test.")
    fact("last_slot", "tests/unit/usage-commit.test.ts",
         "Two callers can observe the same remaining slot. A receipt posted after the work leaves an unmetered interval.",
         challenged="impl_usage_commit", test="Race starts against a disposable Convex index with one remaining slot and interrupt the reply.",
         consequence="Commit the run and its unique receipt together. On retry distinguish a missing outcome from rejected work.")
    fact("reindex_history", "scripts/verify-usage.mjs",
         "A replay after a correction or removal can inflate total activity even when all identifiers are unique.",
         challenged="impl_usage_commit", test="Compare a million generated events, corrections and removals with a direct count of the retained rows.",
         consequence="Preserve the journal and verify reconstructed counters before trusting plan decisions.")
    board["nodes"]["reporting_delay"]["facts"].extend(["hidden_lane", "value_of_time"])
    board["nodes"]["causal_controller"]["facts"].extend(["replay_review", "offline_observer"])
    board["nodes"]["usage_commit"]["facts"].extend(["last_slot", "reindex_history"])
    area("system-clocks", "src/domain/studio/clock/install.ts", "studio structure port_context",
         "Align independent component clocks, keep parent sample boundaries and replay every parent scenario before inserting.",
         "A displaced start, unresolved duration, missing input, excessive step count or lost parent requirement prevents insertion.")
    part("linked_effects", "Connection effects", "Evidence", "specialist",
         "Measure a change that emerges only when two systems close a feedback loop.",
         "Compare the same readings on the same grid with every combination of selected signals and report numerical drift.",
         "Preserve failed checks. Decline to allocate a change when a required subset is unavailable.",
         "src/domain/studio/clock/effects.ts", "system_clocks")
    fact("coarse_lattice", "kernels/structure/Clock.lean",
         "Equal durations can require different subdivision factors. Every exact common refinement subdivides at least as far as the reduced ratio.",
         challenged="impl_system_clocks", test="Ask for a common clock of 60 and 90 seconds with a 239 interval budget over two hours.",
         consequence="Reject 239 steps. A step of 30 seconds preserves every original boundary in 240 steps.")
    fact("clock_replay", "docs/product/review/system-clocks.json",
         "A rate can contribute the right amount over the wrong time window and still change a threshold event.",
         challenged="impl_system_clocks", test="Compare 90 independent cases from 45 systems including scenario attempts and native measurements.",
         consequence="Refuse the conversion on a changed attempt, decision or out of tolerance observation.")
    fact("connection_reversal", "scripts/verify-clock.mjs",
         "Returning temperature to an inference scheduler barely changes throughput until the scheduler also supplies the heat load.",
         challenged="impl_linked_effects", test="Disable either link and replay the four combinations at four resolutions against an independent heat and queue model.",
         consequence="Keep distinct comparisons for the clock step and for closing the physical feedback loop.")
    fact("interaction_closure", "connectors/mlflow/test_connections.py",
         "Treating the average share of each signal as an additional pair contribution counts a change twice.",
         challenged="impl_linked_effects", test="Recompute the two sums on all 256 three-input Boolean tables, then reject an altered tracker history.",
         consequence="Offer shares and single effects plus pair terms as different accounts of one total. Recheck imported numbers locally.")
    board["nodes"]["system_clocks"]["facts"].extend(["coarse_lattice", "clock_replay"])
    board["nodes"]["linked_effects"]["facts"].extend(["connection_reversal", "interaction_closure"])
    journey("connect_clocks", "Systems engineer", "An installed queue and its cooling circuit use different units, intervals and defaults.",
            "Locate the affected boundary, compare both links and save the independently reviewed draft.",
            "studio structure port_context system_clocks linked_effects",
            "The original grid and receipts reproduce. All four link choices account for the change in completed work.",
            "Retain the original parent and component if a check, timing rule or required signal changes unexpectedly.",
            "Narrow the installation, revise the assumption, then replay all cases before handing off the patch.",
            "Can the two-way connection preserve original sample boundaries and keep required results?",
            "The conversion agrees, installation passes parent checks, and the effect is explained.",
            "Send the pinned patch and parent to a designer for a separate version.",
            "No shared step fits or a previously passing completion target fails.",
            "Keep the independent conversion and identify the target or time interval to revisit.")
    support("audit_connection", "Simulation reviewer", "Systems engineer", "A customer reports a large throughput loss after connecting a cooling circuit.",
            "Distinguish the clock change, isolated signals and feedback interaction before proposing a new design.",
            "An apparently safe connection fails as part of a closed loop.",
            "Open all signal combinations at a common step. Repeat at half the step and review the failed measurements.",
            "One link can carry the input that makes the other link consequential.",
            "connect_clocks", "studio structure port_context system_clocks linked_effects",
            [("translate_duration", "Studio", "src/domain/studio/clock/translate.ts", "Preserve the exposed native rate", "one definition library"),
             ("inspect_feedback", "Studio", "src/components/studio/clock-effects.tsx", "Compare the actual and disconnected readings", "up to 64 combinations"),
             ("read_grid", "MCP", "src/skills/align-system-clocks/SKILL.md", "Hand off the reviewed recipe under a read grant", "one compact receipt"),
             ("save_grid", "MCP", "src/domain/studio/clock/agent.ts", "Replay both inputs before storage with design authority", "one separate draft"),
             ("compare_link_sets", "MLflow", "connectors/mlflow/import_connections.py", "Reconstruct all contributions by enumerating orders", "one numeric measurement")])
    area("sensitivity", "src/domain/studio/adjoint/reverse.ts", "studio structure system_clocks",
         "Trace one measurement through each solver stage back to installed settings, check the sum and compare finite perturbations.",
         "Flag ties, uncertain directions, discrete controls and moved peaks. Stop on replay gaps or incomplete histories.")
    part("checked_effects", "Checked setting changes", "Evidence", "specialist",
         "Prevent an apparent gain on one requirement from displacing a different passing requirement.",
         "Check actual trial readings, transitions and resource limits on both grids for every saved case before offering a patch.",
         "Expose the first failure and each new miss. Preserve the source and return no patch on a partial or held trial.",
         "src/domain/studio/adjoint/trial.ts", "sensitivity")
    fact("reverse_pairing", "kernels/structure/Sensitivity.lean",
         "Two references to the same register and assignment over an earlier operand change how a local slope must be accumulated.",
         challenged="impl_sensitivity", test="Bind the rational linearized steps, then drop one transpose contribution or overwrite its seed.",
         consequence="The changed identity fails. Keep both contributions and clear the overwritten slot before adding them.")
    fact("timed_effects", "docs/product/review/sensitivity.json",
         "Exact replay of a trajectory does not imply that nearby interventions follow the same branch.",
         challenged="impl_sensitivity", test="Replay 1,172,587 sample values across 45 systems and perturb 903 continuous settings in both directions.",
         consequence="Show the 37 disputes and 23 weak signals. Keep integer settings separate and preserve peak time evidence.")
    fact("gain_regression", "tests/e2e/sensitivity.spec.ts",
         "The motor meets three requirements both times. Meeting the current limit loses the tracking requirement.",
         challenged="impl_checked_effects", test="Decrease proportional gain by 0.08 then inspect each of eight paired cases from a desktop or phone.",
         consequence="Withhold the patch even though the original and changed pass counts are equal.")
    fact("cancelled_terms", "connectors/mlflow/test_sensitivity.py",
         "A correct net effect can hide offsetting terms or an incomplete set of case comparisons.",
         challenged="impl_checked_effects", test="Tamper with the numeric evidence and an imported history, then repeat the local audit.",
         consequence="Reject the changed evidence. Retain the original numbers, authority boundary and reviewed outcomes.")
    fact("reserve_gate", "tests/e2e/region-sweep.spec.ts",
         "A design selected from thousands of passing training choices still misses a reserved queue requirement.",
         challenged="impl_checked_effects", test="Screen 4,097 regional alternatives. Inspect the failing case, integration step and queue limit.",
         consequence="Distinguish the screening rank from the reserved decision and keep the unconfirmed design out of handoff.")
    board["nodes"]["sensitivity"]["facts"].extend(["reverse_pairing", "timed_effects"])
    board["nodes"]["checked_effects"]["facts"].extend(["gain_regression", "cancelled_terms", "reserve_gate"])
    journey("trace_measure", "Control engineer", "A motor exceeds its current limit and a regulator is installed deep inside its controller.",
            "Identify settings that contribute to the peak and decide whether changing the gain is defensible.",
            "studio structure system_clocks sensitivity checked_effects",
            "Show the local estimate and a complete before and after comparison for every required measurement.",
            "Retain the earlier revision if a change loses tracking, changes protection events or fails a separate case.",
            "Trace the competing measurement and test another setting or family before handing over a checked change.",
            "Does the tested change keep all requirements and all protected event sequences?",
            "All original and half step trials meet the saved requirements with unchanged protected behavior.",
            "Give a separate designer the pinned change and source for replay before saving a version.",
            "The peak falls but the tracking error exceeds its maximum.",
            "Keep the original design. Trace the tracking error on that revision and review alternatives.")
    support("trace_change", "Design reviewer", "Control engineer", "An agent suggests a lower gain after reviewing a high peak.",
            "Separate the local effect, actual replay and disposition for each check and each installed instance.",
            "The measurement ties on a plateau, depends on a threshold or changes where its maximum occurs.",
            "Compare both sides, repeat at a smaller step and select each held case before considering a new revision.",
            "A local slope cannot predict a change to protection events or prove suitability outside tested cases.",
            "trace_measure", "studio structure system_clocks sensitivity checked_effects",
            [("choose_measure", "Studio", "src/components/studio/checks.tsx", "Select the measurement by name", "one named reading"),
             ("inspect_gradient", "Studio", "src/components/studio/adjoint/charts.tsx", "Compare effects over time and by copy", "up to 32 intervals"),
             ("ask_sensitivity", "MCP", "src/skills/check-sensitivity/SKILL.md", "Review a setting using read authority", "one compact receipt"),
             ("save_effect", "MCP", "src/domain/studio/adjoint/agent.ts", "Repeat the checked change under design authority", "one independent version"),
             ("audit_effect", "MLflow", "connectors/mlflow/import_sensitivity.py", "Rebuild the numerical review and verify stored histories", "one comparison")])
    area("design-tuning", "src/domain/studio/tuning/search.ts", "studio sensitivity checked_effects",
         "Test changes to several settings across nested instances and find which saved requirements still fail after each round.",
         "Respect each original range and every saved limit. Reserve independent tests, and withhold a patch if any replay fails.")
    part("tuning_review", "Review a frozen design", "Evidence", "specialist",
         "Distinguish a candidate chosen using a failure from a candidate that passed a fresh test on different inputs.",
         "Keep independent loads away from the search. Recompute a named review and compare all measurements before a draft is available.",
         "Show incomplete and protected cases alongside failed thresholds. Give the designer the original source and checked patch only.",
         "src/domain/studio/tuning/validation.ts", "design_tuning")
    fact("box_interval", "kernels/structure/Tuning.lean",
         "A schedule of setting adjustments needs a defensible estimate of its local accuracy.",
         challenged="impl_design_tuning", test="Use a weighted set of affine costs with rational coefficients. Reverse one multiplier or remove the gap from the regret bound.",
         consequence="A correct lower bound uses nonnegative weights and respects both walls of each interval. Reject claims that omit the gap.")
    fact("active_faces", "scripts/verify-tuning.mjs",
         "A steep combination of requirements can stall a controller search with clipped settings.",
         challenged="impl_design_tuning", test="Compare against enumerated local optima and against high dimensional examples with prescribed active rows.",
         consequence="Try the active equalities directly. Report incomplete convergence and require a full simulation for every accepted change.")
    fact("unseen_load", "docs/product/review/design-tuning.json",
         "A result at the middle of a validated interval can conceal a failure near a different load.",
         challenged="impl_tuning_review", test="Solve the same five states using an independent implementation and sample 97 loads at four time steps.",
         consequence="The second design meets all sampled loads from 12 to 16 kg and first misses at 16.5 kg. Report the range as a finite test.")
    fact("tuning_transfer", "tests/e2e/design-tuning.spec.ts",
         "An exported set of changes can differ from the study that justified them.",
         challenged="impl_tuning_review", test="Modify the packing report after export and then open the original copy on the same source.",
         consequence="Preserve the active inputs on a failed check. Rebuild the eligible change from the source and request.")
    fact("work_replay", "connectors/mlflow/test_tuning.py",
         "A tracker can preserve a final score while omitting an earlier reversal or overstating independent coverage.",
         challenged="impl_tuning_review", test="Change work counts, grid order, case totals and the stored interval history.",
         consequence="Verify accounting and each entry in the histories. Keep every tracking record outside execution authority.")
    board["nodes"]["design_tuning"]["facts"].extend(["box_interval", "active_faces"])
    board["nodes"]["tuning_review"]["facts"].extend(["unseen_load", "tuning_transfer", "work_replay"])
    journey("tune_design", "Systems engineer", "The base crane can reach its destination while a heavier load moves outside the tracking limit.",
            "Choose allowed changes to the installed controller, satisfy every saved requirement and challenge the frozen result on a new input.",
            "studio sensitivity checked_effects design_tuning tuning_review",
            "Compare design cases with reserved inputs. Show tested settings and replay findings at both time steps.",
            "Keep a blocked result and move the failure into the next design only with a different test reserved.",
            "Inspect the revised settings and replay all checks before handing a proposal to a separate designer.",
            "Does the candidate satisfy the design cases and every reserved replay within the work allowance?",
            "All 30 requirements across the two design inputs, the new midpoint and both time steps pass.",
            "Send the source and checked proposal to an authorized designer to create an independent version.",
            "The full load misses integrated error or a replay changes a protected event.",
            "Keep the source unchanged. Inspect a failed cell and revise the allowed settings or design inputs.")
    support("test_load", "Design reviewer", "Systems engineer", "The best result for one load has no independent confirmation.",
            "The distinct tests, allowed changes, before and after results and the exact scope of the review.",
            "One change looks strong in a local model yet fails outside its design cases or at another time step.",
            "Reserve separate cases, inspect the most stressed requirement and recheck the original report.",
            "A local interval measures a finite approximation and gives no safety claim for a physical installation.",
            "tune_design", "studio sensitivity checked_effects design_tuning tuning_review",
            [("enter_bounds", "Studio", "src/components/studio/tuning/setup.tsx", "Select instances and explicit allowances", "up to twelve settings"),
             ("ask_design", "MCP", "src/skills/tune-a-system/SKILL.md", "Test an authorized range under read access", "one initial summary"),
             ("inspect_miss", "Studio", "src/components/studio/tuning/outcome.tsx", "Investigate a failed replay", "one selected cell"),
             ("draft_design", "MCP", "src/domain/studio/tuning/agent.ts", "Recheck the proposal under separate authority", "one draft version"),
             ("study_record", "MLflow", "connectors/mlflow/import_tuning.py", "Verify rounds and paired trials locally", "one parent and one child per case")])
    area("stress-grid", "src/domain/studio/tuning/exchange.ts", "design_tuning tuning_review",
         "Find a joint failure that disappears when each copy runs in isolation. Revisit the source under every promoted assignment.",
         "Stop consuming the work allowance before touching the replay reserve. Keep every reserved input outside the screen.")
    part("tuned_feedback", "Require feedback decay", "Evidence", "specialist",
         "Distinguish simulation success from settling of the full coupled installation.",
         "Allow the designer to require strictly decaying modes under each fixed assignment, including the reserved ones.",
         "Show a growing or persistent mode, or why the check was unavailable. Block any unmet requirement.",
         "src/domain/studio/tuning/feedback.ts", "stress_grid")
    fact("retained_tests", "kernels/structure/Refinement.lean",
         "Adding a failing case consumes independent evidence and could also drop a previously tested input.",
         challenged="impl_stress_grid", test="Move an unseen assignment into the design. Check separation, progress and coverage over an arbitrary sequence of moves.",
         consequence="Withhold the independent cases and replay all grid positions regardless of how early the search stopped.")
    fact("joint_feedback", "scripts/verify-refinement.mjs",
         "Two delayed reports influence the same control signal. The mean and difference dynamics have different time constants.",
         challenged="impl_tuned_feedback", test="Compare both coupled queue trajectories against the solution in mean and difference coordinates at the same times.",
         consequence="Check the full installation. Separate the window of observed values from the signs of the feedback modes.")
    fact("late_peak", "docs/product/review/refinement.json",
         "A design that stays below a limit for a day can cross it an hour later.",
         challenged="impl_tuned_feedback", test="Extend the numerical check for the two endpoint disturbances after the declared simulation horizon.",
         consequence="At a gain near 8.926, report a late miss at 25.140625 hours. A gain of 7 clears all joint tests with decaying feedback.")
    fact("growth_gate", "tests/unit/tuning-exchange.test.ts",
         "A passed simulation can have a growing mode, a persistent mode or unsupported rates.",
         challenged="impl_tuned_feedback", test="Require decay for an already passing case, a restricted adjustment and a nonlinear load.",
         consequence="Promote only a candidate with confirmed decay under the requested rule. Never rely on a client supplied patch.")
    fact("joint_review", "tests/e2e/design-tuning.spec.ts",
         "A designer needs the individual grid position, the promotion sequence and the withheld result to interpret a revision.",
         challenged="impl_stress_grid", test="Inspect a two-region simulation at four widths, recheck the named study, then add the decay requirement.",
         consequence="Keep each pass visible. Show the time-window result and asymptotic verdict separately.")
    board["nodes"]["stress_grid"]["facts"].extend(["retained_tests", "joint_review"])
    board["nodes"]["tuned_feedback"]["facts"].extend(["joint_feedback", "late_peak", "growth_gate"])
    journey("revise_joint", "Control engineer", "Either delayed report passes individually but the dispatcher overreacts to a simultaneous delay.",
            "Test a bounded revision under joint disturbances and reject growing feedback beyond the simulation window.",
            "studio design_tuning tuning_review stress_grid tuned_feedback",
            "Check each pass, all withheld conditions and the full coupled spectrum for fixed inputs.",
            "Keep a blocked revision when the paired checks fail or decay cannot be established.",
            "Expand the case list or adjust the approved setting range and reserve independent evidence before a fresh run.",
            "Does the proposed controller meet both the time limit and the required mode test?",
            "The gain of 7 clears all twenty paired checks with six decaying modes in each fixed configuration.",
            "Send the bound source and reviewed settings to the authorized designer.",
            "The gain near 8.926 meets the time window but two modes grow.",
            "Show the two growing modes and rerun with decay required.")
    support("inspect_joint", "Operations engineer", "Control engineer", "One passing regional test leaves shared pressure untested.",
            "The assignment table, sequence of revisions, paired replay and mode classification.",
            "A growing mode is hidden by the original simulation duration.",
            "Recheck the selected revision under a stricter feedback requirement.",
            "A measured time window does not establish stability after it ends.",
            "revise_joint", "studio design_tuning tuning_review stress_grid tuned_feedback",
            [("plan_grid", "Studio", "src/components/studio/tuning/plan.tsx", "Check the assignment product and costs", "up to sixteen extra assignments"),
             ("request_grid", "MCP", "src/skills/stress-test-a-system/SKILL.md", "Check the budget and request a concise result", "one preview and one brief"),
             ("trace_grid", "Studio", "src/components/studio/tuning/passes.tsx", "Follow a failing input across revisions", "up to five passes"),
             ("mode_grid", "Studio", "src/domain/studio/tuning/feedback.ts", "Test the whole fixed installation", "one shared arithmetic allowance")])
    area("capacity-proof", "src/domain/studio/reservation/review.ts", "replacement_limits installed_modes",
         "Check the peak of one installed pool even when charges are incomplete.",
         "Keep the model unchanged and distinguish a declaration from an omitted amount.")
    part("charge_profile", "Check a minimum overload", "Evidence", "specialist",
         "Show which missing local charges together can overload a system.",
         "Track the greatest declared demand at each count. Keep a feasible split for replay.",
         "A different schedule can govern a larger count. Never price an inactive sibling twice.",
         "src/domain/studio/reservation/pressure.ts", "capacity_proof")
    part("proof_review", "Rebuild a proof offline", "Evidence", "specialist",
         "Relate the arithmetic of the installed example to both Pion extractions.",
         "Check one bounded schedule model with unbounded totals in Lean and bind both local files to the source.",
         "Reject modified receipts. Review the compiler and actual operating overlap separately.",
         "kernels/resource/proof/Bridge.lean", "capacity_proof charge_profile")
    fact("charge_replay", "tests/unit/reservation.test.ts",
         "An expensive exclusive configuration can leave fewer positions for extra charges than a cheaper one.",
         challenged="impl_charge_profile", test="Enumerate independent assignments in 144 small installations. Change counts, amounts and declarations.",
         consequence="Replay the whole assignment before reporting the first charge count.")
    fact("avoid_overcount", "kernels/resource/proof/Pressure.lean",
         "One failing completion establishes an upper bound on the minimum.",
         challenged="impl_charge_profile", test="Use nondominated pairs of fixed demand and omissions to bound every smaller completion.",
         consequence="Reject an overstated minimum even if the proposed assignment really fails.")
    fact("source_proof", "tests/e2e/reservation.spec.ts",
         "A receipt for the wrong pool or amount may still have a plausible total.",
         challenged="impl_capacity_proof", test="Select the reserve, export both files, change the amount and review the selected installations.",
         consequence="Bind files to the source, pool index and selected amount. Page through evidence only on that receipt.")
    fact("pion_version", "kernels/resource/verify-next.sh",
         "A new compiler can change the exported symbol, trap behavior, arithmetic or trust dependencies.",
         challenged="impl_proof_review", test="Rebuild both extractions, check the Lean theorems and compare native and WebAssembly decisions.",
         consequence="Preserve the deployed bytes while the new compiler is under review.")
    fact("audit_charge", "scripts/verify-reservation.mjs",
         "A downloaded proof can contain arbitrary Lean commands.",
         challenged="impl_proof_review", test="Generate files from trusted definitions and compare each supplied byte before allowing local review.",
         consequence="Execute only the trusted reconstruction in the verification environment.")
    board["nodes"]["charge_profile"]["facts"].extend(["charge_replay", "avoid_overcount"])
    board["nodes"]["capacity_proof"]["facts"].append("source_proof")
    board["nodes"]["proof_review"]["facts"].extend(["pion_version", "audit_charge"])
    journey("prove_capacity", "Reliability engineer", "An installation has a declared peak below budget but several missing local reservations.",
            "Find the smallest overload across permitted schedules and verify the bound on an independent machine.",
            "studio shared_pools replacement_limits capacity_proof charge_profile proof_review",
            "Replay the selected schedule, check a smaller count and match the trusted files before running Lean.",
            "Uncertain overlap or an unmatched receipt keeps the finding open.",
            "Confirm the schedule and missing local values, choose the correct revision and request a new receipt.",
            "Can 30 one-unit omissions overload the mobile reserve?",
            "No. The peak at 30 is 378 kW. A group of 31 reaches 379 kW.",
            "Pass the evidence and assumptions to the person responsible for the resource.",
            "The reviewer changes the test amount or uses a file from another installation.",
            "The receipt no longer matches. Regenerate the projection before trusting a result.")
    support("check_charges", "Capacity reviewer", "Reliability engineer", "A partially declared resource could exceed its limit.",
            "A numeric receipt, one schedule, input bounds, the smallest failing count and source digest.",
            "The observed schedule violates exclusivity or the system revision has changed.",
            "Return to the source and update the actual scheduling assumption.",
            "An encoded load calculation cannot reserve capacity or attest operational overlap.",
            "prove_capacity", "studio capacity_proof charge_profile proof_review",
            [("see_load", "Studio", "src/components/studio/reservation/index.tsx", "Set one ceiling and inspect missing declarations", "one pool at a time"),
             ("find_set", "Studio", "src/components/studio/reservation/evidence.tsx", "Open the busiest active branch and page through the selected group", "eight rows per page"),
             ("ask_minimum", "MCP", "src/skills/verify-reservations/SKILL.md", "Retain the minimum and expected digest", "four paths per detail page"),
             ("match_files", "Local", "scripts/verify-reservation.mjs", "Reconstruct the receipt and check both supplied files", "one source revision")])
    area("continuous-limits", "src/domain/studio/continuous/solver.ts", "load_history stress_grid",
         "Bracket a possible threshold crossing across all permitted starts, held inputs and disturbance histories.",
         "An unresolved interval remains open. Unsupported dynamics require a different experiment.")
    part("bound_response", "Enclose a continuous observation", "Evidence", "specialist",
         "Track repeated contributions from one input through all installed paths and throughout the interval.",
         "Compare the full enclosure with the limit and record a separate all-time decision.",
         "Check units and common signal assumptions. Do not exceed the current model and work budgets.",
         "src/domain/studio/continuous/sweep.ts", "continuous_limits")
    part("driver_replay", "Replay a crossing", "Evidence", "specialist",
         "Observe every output under one realizable history selected by a single target.",
         "Play each rate in time order and confirm the crossing by independent forward propagation.",
         "A different target can require a different history. Keep the source and review identity with the replay.",
         "src/domain/studio/continuous/play.ts", "continuous_limits bound_response")
    fact("missed_turn", "tests/e2e/continuous.spec.ts",
         "The readings of a rotating instrument can miss every extreme.",
         challenged="impl_continuous_limits", test="Refine from four intervals, replay one crossing, then check the saved result and an altered copy.",
         consequence="Keep the first pass open and show the earliest window separately from the first confirmed reading.")
    fact("exact_signals", "tests/unit/continuous.test.ts",
         "An exact cancellation, a slightly mismatched common disturbance and two independent inputs need different enclosures.",
         challenged="impl_bound_response", test="Vary the channel identities and rates across the same installed pair.",
         consequence="Combine signed contributions from one signal before bounding its effects.")
    fact("analytic_orbit", "scripts/verify-continuous.py",
         "Checking the grid alone cannot validate a continuous response bound.",
         challenged="impl_bound_response", test="Compare driven rotations with analytic solutions at and between samples, including a replay.",
         consequence="Reject a narrow enclosure or an unattainable inner claim.")
    fact("changed_history", "src/domain/studio/continuous/record.ts",
         "A saved decision may refer to a different revision, grid or driver.",
         challenged="impl_driver_replay", test="Repeat the complete search on the original source and compare the supplied bytes with the reconstructed review.",
         consequence="Disallow partial matches before interpreting a witness.")
    fact("tracked_limits", "connectors/mlflow/test_continuous.py",
         "One observation can cross both sides of a limit at different times.",
         challenged="impl_driver_replay", test="Import both sides and repeat the study. Change one stored value before audit.",
         consequence="Retain both extrema and flag inconsistent tracking data.")
    board["nodes"]["continuous_limits"]["facts"].append("missed_turn")
    board["nodes"]["bound_response"]["facts"].extend(["exact_signals", "analytic_orbit"])
    board["nodes"]["driver_replay"]["facts"].extend(["changed_history", "tracked_limits"])
    journey("verify_time", "Systems engineer", "A rotating instrument reports four passing intervals in two complete turns.",
            "Locate the earliest possible departure from the specified range and replay a single history.",
            "studio load_history continuous_limits bound_response driver_replay",
            "Refine the grid, bracket the first crossing and replay the same starting error through every measured value.",
            "An unresolved interval or unsupported dynamics leave the question open.",
            "Reduce the requested window or review the model assumptions with the system owner.",
            "Can the horizontal error exceed 0.96 metres per second?",
            "Yes. The first possible crossing lies between 1.2762 and 1.2886 seconds.",
            "Record the release and assumptions with the witness. Review the operating rule.",
            "The reviewer has changed a channel or the duration.",
            "Recompute the bound and compare the history with the new assumptions.")
    support("review_time", "Instrument reviewer", "Systems engineer", "A sampling clock could conceal an operating limit violation.",
            "A checked review, a first time bracket and the measurements from one common replay.",
            "An altered source, ambiguous coupling or a coarse enclosure prevents a decision.",
            "Confirm how the rates are related and repeat the study against the intended installation.",
            "A continuous bound assumes a fixed affine model. An operational decision needs independent review.",
            "verify_time", "studio continuous_limits bound_response driver_replay",
            [("set_conditions", "Studio", "src/components/studio/continuous/setup.tsx", "Choose stock errors and signed rate channels", "one source at a time"),
             ("read_window", "Studio", "src/components/studio/continuous/range.tsx", "Inspect the earliest possible crossing window", "one observation at a time"),
             ("ask_driver", "MCP", "src/skills/check-continuous-limits/SKILL.md", "Read the driver and another output in one replay", "eight rows per detail page"),
             ("audit_window", "Local", "connectors/mlflow/import_continuous.py", "Compare the numerical study and audit retained extrema", "one review identity")])
    area("operating-policy", "src/domain/studio/choice/policy.ts", "continuous_limits",
         "Compare a fixed action with buying the readings needed for a safe choice.",
         "A recommendation requires a rule within the regret and wait limits for all conditions.")
    part("matched_choices", "Evaluate settings in context", "Evidence", "specialist",
         "Pair each alternative with every combination of declared operating conditions.",
         "Keep every controlled comparison and separate unknown outcome from a positive excess.",
         "Refuse incomplete grids or conflicting controls. Keep the trial inside the combined work budget.",
         "src/domain/studio/choice/study.ts", "operating_policy continuous_limits")
    part("reading_order", "Request the next observation", "Evidence", "specialist",
         "Price the next observation using only the values already received in time.",
         "A late, hidden or missing reading supplies no authority. Report a proposed choice only for review.",
         "Stop on a changed policy, a wrong signal, a missed deadline or an unfavorable bound.",
         "src/domain/studio/choice/agent.ts", "operating_policy matched_choices")
    fact("missed_budget", "tests/e2e/choice.spec.ts",
         "One installation can support a decision at five time units and miss the same regret limit at three.",
         challenged="impl_operating_policy", test="Inspect the policy, lower the deadline, restore the first acceptable wait and replay a failing cell.",
         consequence="Report the wait and the upper regret bound together. Retain the audit path separately from observed signals.")
    fact("unresolved_cell", "tests/unit/choice-oracle.test.ts",
         "A missing measurement could change the cheapest feasible choice.",
         challenged="impl_matched_choices", test="Enumerate all completions of small open grids and compare both bounds and every guaranteed choice.",
         consequence="Keep optimistic and guaranteed decisions separate. Recheck when new data arrives.")
    fact("native_choice", "scripts/test-choice.py",
         "A second planner can agree on the value and use another tree at a tie.",
         challenged="impl_matched_choices", test="Compare full grids to the native Pro tools and check the actual Fabric1 paths.",
         consequence="Test optima and receipts, allowing distinct tied policies.")
    fact("hidden_signals", "kernels/adaptive/Choice.lean",
         "A rule must be able to choose without consulting the hidden condition identity.",
         challenged="impl_reading_order", test="Induct over permitted readings, prove the deadline and eligibility bounds and split each branch.",
         consequence="Disallow hidden probes and require a separately approved observation history.")
    fact("decision_log", "connectors/mlflow/test_choice.py",
         "A retained wait curve can be inconsistent even when the latest decision is unchanged.",
         challenged="impl_reading_order", test="Import policy metrics twice, alter the recorded improvement curve and repeat the audit.",
         consequence="Refuse conflicting stored evidence and separate cost tracking from model verification.")
    board["nodes"]["operating_policy"]["facts"].append("missed_budget")
    board["nodes"]["matched_choices"]["facts"].extend(["unresolved_cell", "native_choice"])
    board["nodes"]["reading_order"]["facts"].extend(["hidden_signals", "decision_log"])
    journey("price_readings", "Operations engineer", "The spin of either instrument can change which correction meets every limit.",
            "Decide whether to pay for a sensor reading before selecting an operating setting.",
            "studio continuous_limits operating_policy matched_choices reading_order",
            "Price a complete set of alternatives, shorten the wait, restore the first acceptable budget and replay a failure.",
            "A late report, unresolved limit or unaffordable worst case prevents a proposal.",
            "Check the first open cell or revise the budget with the responsible owner.",
            "Which readings keep the worst extra cost within 12 credits?",
            "Read the left instrument first, then the right only on the fast branch. Allow five steps.",
            "Keep the reviewed evidence and request one reading at a time.",
            "A report misses the per-reading deadline or another version is supplied.",
            "Stop. Review the observation and the current version before deciding again.")
    support("review_choice", "Policy reviewer", "Operations engineer", "A feasible correction may cost too much in a different condition.",
            "A pinned decision, matched alternatives, a verified deadline and a sequence of actual readings.",
            "A hidden value, invalid timing or an evidence gap blocks the next step.",
            "Check the condition table, review the limits and repeat the same decision against a verified revision.",
            "A proposed setting needs independent review before anyone changes a live system.",
            "price_readings", "studio continuous_limits operating_policy matched_choices reading_order",
            [("set_reading_price", "Studio", "src/components/studio/choice/setup.tsx", "Set reading costs and delay limits", "one study at a time"),
             ("open_policy_trial", "Studio", "src/components/studio/choice/cases.tsx", "Examine one condition in the continuous model", "one chosen option"),
             ("observe_policy", "MCP", "src/skills/choose-an-operating-policy/SKILL.md", "Request only the next permitted reading", "one verified history"),
             ("audit_policy_grid", "Local", "scripts/verify-choice.py", "Check the grid against Pro and replay each choice", "one pinned review")])
    journey("dispatch_late", "Service designer", "Outside requests can arrive before their reports reach the operator.",
            "Find a dispatcher that covers every permitted outside request under the reviewed timing, price and capacity limits.",
            "studio schedule_tests turn_policies reporting_delay causal_controller",
            "The visible histories agree with the clock. Each decision uses only those histories and covers the stated assignment.",
            "Freeze the study, prices, outside reservations, reports and first conflicting histories. Keep the source intact.",
            "Recover the same study, test the assignment again and check the proof before allowing a separate draft.",
            "Is there one reviewed controller within the limits for all tested outside histories?",
            "The worst bound fits, no unknown result was used and the review agrees with a replay of the exported system.",
            "Give the authorized designer the compact draft for an independent save. Keep deployment separate.",
            "No common policy fits or the evidence has changed since inspection.",
            "Review the obstruction, compare timing or authority changes and repeat the original test before choosing another assignment.")
    support("audit_dispatch_delay", "Independent reviewer", "Service designer",
            "A proposed controller names a pricing rule, a study and a delay.",
            "An independent reviewer can recover the policy, price bound and information assumptions using the same study.",
            "An outside history has no admissible response, two histories disagree or the replayed bound differs.",
            "Rebuild the source packet, locate the first incompatible prefix and compare the proof with the recorded review.",
            "Safe schedules in isolation can require information the dispatcher cannot have in time.",
            "dispatch_late", "turn_policies reporting_delay causal_controller",
            [("review_delay", "Studio", "src/components/studio/reporting.tsx", "Price late reports for every allowed outside request", "one assignment"),
             ("inspect_delay", "MCP", "src/skills/check-dispatch-delay/SKILL.md", "Read the conflict or a reduced list of alternatives", "one paged review"),
             ("prove_causal_cost", "Lean", "src/domain/studio/schedules/reporting/proof.ts", "Check whether a cheaper covering rule exists", "one finite pass table"),
             ("compare_delay", "MLflow", "connectors/mlflow/import_reporting.py", "Replay numeric evidence before importing it locally", "one screened record"),
             ("save_controller", "MCP", "src/domain/studio/schedules/reporting/draft.ts", "Recheck terms under a separate grant before saving", "one reviewed draft")])
    journey("meter_work", "Workspace operator", "Several agents attempt to start work with one included run left.",
            "Admit work within the current plan and recover its charge after a lost acknowledgement.",
            "settings projects usage_commit telemetry",
            "An admitted run has one workspace receipt and the monthly, daily and event totals agree.",
            "Keep the workspace, UTC month and idempotent identifier. Stop retrying on ambiguous work.",
            "Read the receipt, finish any historical indexing and recheck the workspace totals before releasing more work.",
            "Can this workspace admit one more start under the active plan?",
            "The historical meter is complete and the same transaction reserved an available slot.",
            "Return the admitted run and publish its usage for review.",
            "The slot was already taken or historical receipts are incomplete.",
            "Return a limit or maintenance decision and preserve the event journal for reconciliation.")
    support("audit_work", "Billing operator", "Workspace operator", "A caller cannot tell whether a start was charged.",
            "Reconcile the charge against its workspace receipt without replaying the original task.",
            "The counters are stale or an older receipt lacks a projection.",
            "Check the recorded run identifier, finish a bounded migration and compare the same month again.",
            "Summing only the latest page can understate usage. Repeating the call can consume another slot.",
            "meter_work", "settings projects usage_commit telemetry",
            [("admit_work", "Runtime", "src/domain/usage/admission.ts", "Reserve a start with its receipt", "one transaction"),
             ("read_counter", "Convex", "src/lib/convex/usage.ts", "Read one month of scoped counters", "at most 64 populated counters"),
             ("recover_meter", "Operations", "docs/product/usage.md", "Resume indexing and compare corrected totals", "one bounded page")])
    journey("size_replacement", "Systems engineer", "A substitute is available for one processor or the whole fleet.",
            "Choose a safe whole allowance for a proposed replacement under the reviewed power limit.",
            "studio structure port_context shared_pools replacement_limits limit_witness",
            "Every target has an installed path. A bound has a passing value and a rejected successor, or zero is already impossible.",
            "Freeze the book, scope, overlap assumption and first unresolved declaration. Keep the installed system unchanged.",
            "Restore that book, confirm the target list and replay the report before checking its Lean source.",
            "Does the proposed amount fit across all selected installations?",
            "The declarations are complete, the requested amount fits and the first failing unit is reproducible.",
            "Send the bound and overlap assumptions for engineering approval.",
            "The amount is too high, a retained load is unknown or no uniform amount fits.",
            "Revise the scope or the declaration, then request another read on the new source.")
    support("verify_replacement", "Reviewer", "Systems engineer", "A proposed change names a reusable subsystem.",
            "The reviewer can replay the limiting load without changing the system or granting a write.",
            "The previous report disagrees with the source or applies to a different set of installations.",
            "Recover the version and identify the exact path. Re-run the study against the complete declaration set.",
            "A spare may reserve power even when it carries no traffic. A local limit does not establish a fleet limit.",
            "size_replacement", "port_context shared_pools replacement_limits limit_witness",
            [("locate_copy", "Studio", "src/components/studio/ports/page.tsx", "Choose a path in the installation list", "one occurrence"),
             ("read_reserve", "MCP", "src/domain/studio/allowance/agent.ts", "Price one or all copies", "one bounded question"),
             ("replay_reserve", "Studio", "src/domain/studio/allowance/record.ts", "Recheck the first rejected unit", "one source and report"),
             ("replay_allowance_ledger", "Lean", "scripts/check-allowance.mjs", "Rebuild the proof source for checking", "one numeric ledger")])
    journey("size_installed", "Capacity planner", "Every site has a local startup plan, yet the region can exceed its shared supply.",
            "Find a least-cost set of measurements that distinguishes a shared shortage from acceptable operation.",
            "studio wiring startup installed_modes joint_capacity shared_conditions measurement_trace panel_witness",
            "A count of compatible starts, an enclosing replay and a checked price bound or a passing start with overlapping readings.",
            "Preserve the study, compatible loads and one unresolved comparison. Do not apply a conditional capacity change.",
            "Restore the same study, remove a proposed reading and replay the alternative it was needed to distinguish.",
            "Can a reviewed measurement set separate this target from all passing alternatives?",
            "Every comparison is covered and the minimum cost has a matching bound.",
            "Send the measurement proposal, assumptions and proof for field review.",
            "A passing start still fits the readings or the coverage cannot be established.",
            "Preserve the hold and revise the measurements or the declared case set.")
    support("regional_load", "Reviewer", "Capacity engineer", "Two sites compete for the same reserve.",
            "The reviewer can reproduce coverage, cost and the first unresolved comparison.",
            "An imported result has changed or the recorded load is outside the study.",
            "Repeat from the original system and compare the study identity before reviewing evidence.",
            "Local success cannot establish a shared limit or distinguish a specific missed condition.",
            "size_installed", "startup installed_modes joint_capacity shared_conditions measurement_trace panel_witness",
            [("start_layout", "Studio", "src/domain/studio/wiring/fallback.ts", "Check fallback coverage", "one startup plan"),
             ("install_modes", "Studio", "src/domain/studio/modes/compile.ts", "Validate each installation", "one nested system"),
             ("price_shared", "Studio", "src/domain/studio/scale/budget.ts", "Compare capacity purchases", "one demand table"),
             ("replicate_shortage", "Studio", "src/domain/studio/scale/receipt.ts", "Replay the whole system", "one original combination"),
             ("test_panel", "MCP", "src/domain/studio/scale/agent.ts", "Inspect the requested evidence together", "one pinned study"),
             ("audit_panel", "MLflow", "connectors/mlflow/import_measurements.py", "Audit aggregate costs and residual counts", "one local tracker")])


def review_system_behaviour():
    area("experiment-design", "src/domain/studio/diagnosis/choose.ts", "studio",
         "Compare a priced test selection against every required design pair under the declared fault allowance.",
         "Expose an indistinguishable pair and record the assumed resets, errors and missing stations.")
    area("response-match", "src/domain/studio/equivalence/span.ts", "experiment_design",
         "Check whether the declared inputs and observations can distinguish two affine responses at any step.",
         "Replay a separating input or withhold equivalence outside the supported model.")
    area("load-history", "src/domain/studio/reach/solve.ts", "response_match",
         "Bound a selected finite observation under the declared load history and replay a witness.",
         "Keep a finite trace separate from a persistent operating guarantee.")
    area("propagation", "src/domain/studio/propagation/study.ts", "load_history",
         "Trace a bounded disturbance through feedback and verify a proposed limit on every monitored state.",
         "Keep an unresolved bound distinct from evidence of an actual failure.")
    fact("finite_comparison", "tests/unit/response-equivalence.test.ts",
         "A finite run can miss a later disagreement between installed systems.",
         challenged="impl_response_match", test="Compare the spanning argument with independently replayed words.",
         consequence="Distinguish sampled agreement from a checked response claim.")
    board["nodes"]["response_match"]["facts"].append("finite_comparison")
    journey("compare_dynamics", "Controls engineer", "Two candidate controllers agree on a short trial.",
            "Choose informative tests and locate a disturbance that matters in the assembled system.",
            "studio experiment_design response_match load_history propagation",
            "A priced experiment, a response check and the reviewed time horizon and persistent limits.",
            "Keep an unresolved model or missing observation attached to the last reproducible state.",
            "Restore the declared inputs, reset rule and clock, then challenge a candidate with the saved disturbance.",
            "Do the checks cover the operating conditions in the comparison?",
            "Each required pair and each monitored state has evidence under the stated assumptions.",
            "Submit the cases for independent engineering review.",
            "The candidate differs on an allowed input or a necessary bound is missing.",
            "Preserve the separating input and narrow the claim.")
    support("signal_review", "Systems reviewer", "Controls engineer", "A short demonstration conceals a delayed response.",
            "A reviewer can explain the test coverage, clock, error assumptions and response difference.",
            "A reset, sample interval or observed quantity changed.", "Rebuild the model and the experiment before comparison.",
            "A finite observation and a uniform disturbance limit support different decisions.",
            "compare_dynamics", "experiment_design response_match load_history propagation",
            [("challenge_test", "Studio", "src/domain/studio/diagnosis/verify.ts", "Verify design separation", "one set of tests"),
             ("compare_outputs", "Studio", "src/domain/studio/equivalence/trace.ts", "Replay a distinguishing input", "two candidates"),
             ("check_history", "Studio", "src/domain/studio/reach/replay.ts", "Compare the replay to its bounds", "one load history"),
             ("revise_gain", "Studio", "src/domain/studio/propagation/tune.ts", "Recheck disturbance limits", "one proposed change")])


def trace_evaluated_work():
    area("work-trace", "src/domain/cloud/lineage/trace.ts", "map projects",
         "Trace dependencies in both directions and recheck which records occur on every remaining route.",
         "Label the visible scope. Excluding a record changes the analysis only.")
    area("review-agreement", "src/domain/cloud/agreement.ts", "answers work_trace",
         "Compare both versions against the same authorized references at case and independent family levels.",
         "Report a family regression hidden by repeated cases. Keep private answers outside the export.")
    fact("case_duplication", "tests/unit/family-agreement.test.ts",
         "Repeated cases can dominate a comparison even when an independent group regresses.",
         challenged="impl_review_agreement", test="Duplicate one family and recompute both the grouped and individual scores.",
         consequence="Review group membership and retain regressions before authorizing a change.")
    board["nodes"]["review_agreement"]["facts"].append("case_duplication")
    journey("review_evidence", "Evaluation lead", "A delegated team proposes a replacement using a higher aggregate score.",
            "Check where the evidence came from and whether independent groups agree.",
            "projects map work_trace answers review_agreement",
            "Authorized provenance, baseline and candidate identities, and both case and family comparisons.",
            "Preserve the comparison and the visible provenance. Do not promote the candidate.",
            "Reopen the same workspace, restore the source set and repeat after reviewing family assignments.",
            "Does each required independent group meet the review rule?",
            "The reference set, provenance and grouped results pass the separate review.",
            "Forward the aggregate evidence to the release owner.",
            "An independent group regressed or a dependency was outside the authorized view.",
            "Hold the change and request a scoped investigation.")
    support("lineage_review", "Evaluation owner", "Workspace reviewer", "An aggregate improvement lacks independent support.",
            "A reviewer can reproduce the same authorized dependency path and comparison.",
            "Access or family membership changed.", "Confirm the latest workspace scope and start a fresh review.",
            "Repeated derivations from one source can conceal a regression.",
            "review_evidence", "work_trace review_agreement",
            [("trace_record", "MCP", "src/domain/cloud/lineage/agent.ts", "Check alternate dependency routes", "one visible record"),
             ("repeat_comparison", "Workspace", "src/domain/cloud/benchmark.ts", "Compare eligible project versions", "one authorized reference set"),
             ("audit_families", "MLflow", "connectors/mlflow/import_agreement.py", "Verify numeric aggregates", "one reviewed agreement")])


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
    revise_installation()
    study_installed_choices()
    review_system_behaviour()
    trace_evaluated_work()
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
    "policy_deadline": ("price_readings", "verify the choices against the full table, retest the deadline and replay the observed branch",
                 r"(?i)(choice|operating-policy|choose-an-operating-policy)"),
    "bound_time": ("verify_time", "replay every continuous decision, compare the earliest bracket and inspect both tracking limits",
                r"(?i)(continuous|check-continuous-limits)"),
    "capacity_evidence": ("prove_capacity", "check exclusive alternatives, omissions and numeric proofs under both compiler versions",
                r"(?i)(reservation|capacity-proof|kernels/resource/|studio/budget[.]tsx)"),
    "joint_tests": ("revise_joint", "screen simultaneous conditions, retain failures, test feedback signs and reserve paired checks",
                r"(?i)(refinement|stress-grid|stress-test-a-system|studio/tuning/|tuning-exchange)"),
    "bounded_design": ("tune_design", "verify coordinated changes on independent cases, hold counterexamples and record an exact replay",
                r"(?i)(tuning|tune-a-system|src/components/studio/controls[.]tsx)"),
    "localized": ("trace_measure", "trace local effects, compare protected outcomes and check withheld changes",
                r"(?i)(sensitivity|adjoint|src/components/studio/(checks|context|pages|studio|evaluation-rail)[.]|/studio/sweep/|region-sweep)"),
    "coupled": ("connect_clocks", "replay nested clocks, check a connection in each context and verify the numeric claims",
                r"(?i)(system-clocks|inference-shift|/studio/clock[./-]|/studio/library[.]tsx|clock-review|verify-clock|/Clock[.]lean|_connections[.]py|examples/connection-|model-a-system)"),
    "delay": ("dispatch_late", "replay delayed reports, the compact review and controller at each information boundary",
              r"(?i)(reporting[./-]|/reporting/|_reporting|dispatch-delay|schedule-worker|schedule-job|design-turn-policy|schedules/dispatch-agent|/studio/dispatch[.]tsx|turn-policies[.]md)"),
    "meter": ("meter_work", "race for a last run, lose the reply and reconcile receipts across the active month",
              r"(usage-commit|/usage[./]|verify-usage|convex/(documents|schema)|domain/runs/service|lib/convex/recovery)"),
    "reserve": ("size_replacement", "recheck retained loads, the first failure and the exact proof file",
                r"(?i)(allowance|replacement-limits|component-search)"),
    "selection": ("size_replacement first_run", "review path selection, cancellation and mobile layout in independent studios",
                  r"(components/ui/(button|select|dropdown-menu)|lint/design-system-baseline|choose-option|component-search|src/components/(studio/ports|studio/levels|cloud/installation|cloud/lineage|settings/fleet))"),
    "revisions": ("combine_edits", "verify combined edits, port relations, installed signal paths and revisions",
                  r"(?i)(merge|alternative|interaction|port[-_]?(context|contract|evidence)|inspect-ports|verify-ports|/ports/|/contracts/|version-review|signal-chain)"),
    "planning": ("size_installed", "retest connection ranks, coverage, shared conditions, remaining ambiguity and price bounds",
                 r"(?i)(wiring|startup|fallback|installed-mode|/modes|/scale|/capacity-proof|/joint|shared-condition|linked-proof|cooling-yard|twin-yard|/measurements?|measurement[s-]|/sensor|compare-pool|trace-shared|example-cases|regional-grid|drivers|/installations)"),
    "dynamics": ("compare_dynamics", "compare horizons, separating tests, response proofs and disturbance limits",
                 r"(?i)(experiment-plan|/diagnosis|/reach/|/equivalence/|response|load[-_]?history|verify-history-networks|histories|propagation|bound-feedback|choose-experiments|/drift|/rework)"),
    "lineage": ("review_evidence", "check authorized record paths, independent family score, private reference handling and numeric import",
                r"(?i)(work[-_]?trace|lineage|dependencies|agreement|benchmark|review-family|case-famil|check-graph|graph-check|trace-work)"),
    "lease": ("search_designs dispatch", "test concurrent claims against isolated workspace budgets", r"(claim-window)"),
    "isolation": ("combine_edits recover_document scope_agent", "validate the isolated public bundle, worker recovery, scope discovery and agent kit",
                 r"(^package(-lock)?\.json|^next\.config|^scripts/preview|preview|/shell/|/lib/mcp|catalog|/skills|agent-measurements|^integrations/fabric1/|^docs/skills|/gate/|control-start|/grant|/agent-catalog)"),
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
    "version-review": "system-merge alternatives",
    "alternatives": "alternatives system-merge",
    "wiring": "wiring adaptive-wiring",
    "startup": "adaptive-wiring",
    "installed-modes": "installed-modes",
    "joint-capacity": "scale capacity-proof example-cases",
    "shared-conditions": "shared-conditions linked-proof",
    "capacity-proof": "reservation capacity-proof cloud-mcp",
    "operating-policy": "choice choice-oracle cloud-mcp",
    "continuous-limits": "continuous cloud-mcp",
    "stress-grid": "tuning-exchange design-tuning cloud-mcp",
    "design-tuning": "design-tuning tuning-tracking cloud-mcp",
    "sensitivity": "adjoint adjoint-review adjoint-tracking cloud-mcp",
    "system-clocks": "clock-review cloud-mcp",
    "reporting-delay": "reporting-delay schedule-job cloud-mcp",
    "replacement-limits": "allowance cloud-mcp",
    "measurement-trace": "measurement-trace example-cases agent-measurements",
    "port-contracts": "port-contracts",
    "port-context": "port-context port-evidence",
    "experiment-design": "experiment-plan",
    "response-match": "response-equivalence response-proof",
    "load-history": "load-history",
    "propagation": "propagation",
    "review-agreement": "family-agreement answer-benchmark",
    "work-trace": "work-trace work-trace-sample graph-check",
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
    "projects": "cloud-projects cloud-convex usage-commit", "composition": "cloud-hierarchy",
    "fleet": "cloud-dispatch fleet-worker fleet-capacity", "runs": "run-engine run-version",
    "reviews": "run-corrections cloud-projects", "loops": "loops",
    "limits": "cloud-envelope", "simulations": "simulation cloud-projects",
    "answers": "answer-benchmark route-votes", "replay": "observed",
    "priorities": "schedule-replay", "outcomes": "cloud-projects answer-benchmark",
    "graph": "project-directory cloud-mcp", "study-history": "system-studio-service",
    "study-review": "study-review", "monitoring": "monitoring observability-trace guard-metrics connected-browser usage-commit",
    "schedules": "trigger-grants cron", "protocol": "mcp-check cloud-mcp agent-kit server-package rate-limits",
    "access": "connected-accounts admetos-members workspace-identity connected-browser",
    "governance": "agent-grants audit-evidence governance-rules",
    "workspace": "workspace-identity governance-auth-settings",
    "operator": "installation-review release-review document-recovery document-recovery-convex"
}


def capture_evidence(results, signed, signed_browser, operator_json, operator_browser, development, build, stage, public, contracts, confirmation=None):
    """Never store private paths, runtime records, stdout, credentials or raw test data."""
    import re
    from collections import Counter

    def report(path, allow_pending=False, *, retry=None):
        doc = json.loads(path.read_text())
        check(not doc["numTodoTests"] and not doc.get("unhandledErrors"), "Unfinished test run")
        failed_run = retry is not None
        check(doc["success"] is (not failed_run) and bool(doc["numFailedTests"]) == failed_run
              and bool(doc["numFailedTestSuites"]) == failed_run, "Unexpected failure status")
        checks, pending, failures = {}, {}, {}
        for suite in doc["testResults"]:
            # A clean test worktree can sit next to the reviewed checkout.
            # Match exact test bytes, including tests run against a built app.
            physical = pathlib.Path(suite["name"]).resolve(strict=True)
            _, marker, tail = physical.as_posix().rpartition("/tests/unit/")
            check(bool(marker), "Expected a unit test path")
            key = "tests/unit/" + tail
            check(key in TRACKED and re.fullmatch(r"tests/unit/.+\.test\.tsx?", key) and
                  physical.read_bytes() == at(REV, key), "Unpinned test source " + key)
            cases = suite["assertionResults"]
            check(cases and key not in checks and key not in pending, "Incomplete or repeated suite " + key)
            counts = Counter(r["status"] for r in cases)
            if counts["failed"]:
                check(failed_run and suite["status"] == "failed" and
                      counts["passed"] + counts["failed"] == len(cases), "Unexpected failed suite " + key)
                failures[key] = counts["failed"]
                target = checks
            else:
                check(suite["status"] == "passed", "Incomplete suite " + key)
                target = checks if counts["passed"] == len(cases) else pending
                if target is pending:
                    check(allow_pending and counts["skipped"] == len(cases), "Unexpected pending suite " + key)
            target[key] = [r["fullName"] for r in cases]
        failed = sum(failures.values())
        attempted = sum(map(len, checks.values()))
        held = sum(map(len, pending.values()))
        check(doc["numFailedTests"] == failed and doc["numPassedTests"] == attempted - failed and
              doc["numPendingTests"] == held and doc["numTotalTests"] == attempted + held, "Incomplete suite counts")
        if failed_run:
            # Recheck every case in each affected file. A filtered test, renamed
            # assertion, skipped case or different checkout must block capture.
            repeated, deferred, _ = report(retry)
            check(not deferred and repeated == {f: checks[f] for f in failures},
                  "Repeat every affected suite in full against the pinned source")
        return checks, pending, failures

    checks, held, initial_failures = report(results, True, retry=confirmation)
    session, none, _ = report(signed)
    check(not none and set(held) == {"tests/unit/connected-browser.test.ts"} and session == held,
          "Run the exact deferred session test separately against the compiled app")
    operator, pending, _ = report(operator_json)
    check(not pending and operator == session, "Operator harness must be the pinned session test")
    checks.update(session)
    files = {key: len(cases) for key, cases in sorted(checks.items())}
    expected = {f for f in TRACKED if re.fullmatch(r"tests/unit/.+\.test\.tsx?", f)}
    check(files.keys() == expected, "Missing unit suite or unexpected suite")

    def browser(log, signed_in=False, *, recovery=None, disposable=()):
        # Shards use independent Playwright numbering. Repeat only entire
        # failed specs and keep first-run failures on the published record.
        if log.is_dir():
            parts = sorted(log.glob("*.log"))
            check(not signed_in and parts, "Expected complete browser shards")
            check(all(p.with_suffix("") in parts for p in log.glob("*.recheck")), "Orphan browser repeat")
            rows, files = [], {}
            for part in parts:
                cases, counts = browser(part, recovery=recovery, disposable=disposable)
                check(files.keys().isdisjoint(counts), "Browser spec appears in several shards")
                files.update(counts)
                rows.extend(cases)
            return sorted(rows), dict(sorted(files.items()))
        body = log.read_text()
        matches = re.findall(r"([✓✘])\s+(\d+)\s+(?:[.A-Za-z0-9_/-]+/)?(tests/e2e/[A-Za-z0-9_./-]+\.spec\.ts):(\d+):(\d+) › (.*) \([^\n]+\)\s*$",
                             body, re.MULTILINE)
        # The merge test is guarded against writes on the static sample.
        # Its identical case must pass in the signed disposable session.
        held = re.findall(r"^ +-\s+(\d+)\s+(?:[.A-Za-z0-9_/-]+/)?(tests/e2e/[A-Za-z0-9_./-]+\.spec\.ts):(\d+):(\d+) › (.+)$",
                          body, re.MULTILINE)
        if held:
            check(len(held) == 1 and held[0][1] == "tests/e2e/merge-access.spec.ts" and
                  tuple(held[0][1:]) in disposable and re.findall(r"(\d+) skipped\b", body) == ["1"],
                  "Run the exact guarded merge case in the signed session")
        else:
            check(not re.search(r"\d+ skipped\b", body), "Unexpected skipped browser case")
        ids = [int(m[1]) for m in matches] + [int(m[0]) for m in held]
        tests = sorted(tuple(m[2:]) for m in matches)
        check(matches and sorted(ids) == list(range(1, len(ids) + 1)) and len(set(tests)) == len(tests)
              and all(m[0] in TRACKED for m in tests), "Missing or duplicated browser cases")
        failed = Counter(m[2] for m in matches if m[0] == "✘")
        totals = Counter(m[0] for m in tests)
        passed = len(matches) - sum(failed.values())
        ending = r"(?=\n)" if signed_in else r"\s*$"
        check(re.search(rf"(?:^|\n)\s*{passed} passed \([^\n]+\)" + ending, body), "Incomplete browser run")
        check(not re.search(r"\d+ (interrupted|flaky|did not run)", body), "Browser suite incomplete")
        retry = log.with_name(log.name + ".recheck")
        if failed:
            check(recovery is not None and not signed_in and retry.is_file() and
                  re.findall(r"(\d+) failed\b", body) == [str(sum(failed.values()))], "Unconfirmed browser failure")
            repeated, counts = browser(retry)
            check(repeated == [row for row in tests if row[0] in failed], "Repeat every affected browser spec in full")
            for name in sorted(failed):
                recovery[name] = {"initialFailures": failed[name], "recheckedInFull": counts[name]}
        else:
            check(not retry.exists() and not re.search(r"\d+ failed\b", body), "Unexpected browser repeat or failure")
        if signed_in:
            check(body.rstrip().endswith("vitest-exit=0"), "Session did not close successfully")
        return tests, dict(sorted(totals.items()))

    session_cases, private = browser(signed_browser, True)
    local = browser(development)[1]
    rechecks = {"build": {}, "staged": {}, "public": {}}
    cases, previews = browser(build, recovery=rechecks["build"], disposable=session_cases)
    check(cases == browser(stage, recovery=rechecks["staged"], disposable=session_cases)[0] ==
          browser(public, recovery=rechecks["public"], disposable=session_cases)[0],
          "Built, staged and public test identities differ")
    operator_files = browser(operator_browser, True)[1]
    check(set(operator_files) == {"tests/e2e/installation-review.spec.ts"} and not set(private) & set(operator_files),
          "Expected a separate operator eligibility and recovery exercise")
    private.update(operator_files)
    scope = (set(previews), set(private), set(local))
    all_browser = {f for f in TRACKED if re.fullmatch(r"tests/e2e/.+\.spec\.ts", f)}
    check(set.union(*scope) == all_browser and sum(map(len, scope)) == len(all_browser),
          "Every browser suite must belong to exactly one environment")
    check(set(private) == {"tests/e2e/" + f + ".spec.ts" for f in
                           ["guard-monitor", "monitoring", "limited-grant", "agent-grants", "audit-export",
                            "role-grant", "mcp-catalog", "merge-access", "installation-review"]}, "Signed suite changed")
    probes = json.loads(contracts.read_text())
    check(probes["target"] == "public" and probes["ok"] is False, "Review new deployment before changing this record")
    status = {probe["key"]: probe["status"] for probe in probes["rows"]}
    check(len(probes["rows"]) == 7 and status == {
        "issuer": "matched", "registration": "different", "auth": "different", "events": "different",
        "tools": "different", "identity": "matched", "objects": "different"}, "Reassess rollout")
    return {"source": REV, "date": DATE, "organizationAuthorized": False,
            "scope": "Internal engineering record. Counts describe the tested release. No end-user records or raw logs.",
            "connected": {"scope": "Local tests with isolated Convex, load cases and repository contracts. Counts the signed session test once across two roles.",
                          "passed": sum(files.values()), "files": files, "completedSeparately": sorted(session),
                          "initialFailures": dict(sorted(initial_failures.items())),
                          "recheckedInFull": {key: files[key] for key in sorted(initial_failures)}},
            "browsers": {"scope": "Chromium on the built, staged and public sample with tab-local state.",
                         "targets": ["build", "staged", "public"], "passedPerTarget": sum(previews.values()),
                         "rechecks": rechecks, "files": previews},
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
    return {"source": REV, "review": DATE, "preview": "4171bc572f17cee093e163ad54381fa53e9659c6",
            "docs": "822d72a078097190e8faad4e63466120ad5e2362",
            "public": "https://docs.admetos.si/pipes/lab",
            "publicScope": "Isolated browser example. Changes remain in the current tab.",
            "reviewFolder": REVIEW,
            "organization": {"status": "hold", "decision": "Owner decision pending",
                             "matched": ["Accounts discovery", "product identity"],
                             "different": ["client registration", "sign-in mode", "event contract", "object declarations", "tool inventory"],
                             "unverified": ["production workspace", "live event delivery", "Cloudflare deployment", "ongoing Neo4j projection"],
                             "recheck": "npm run -s check:deployment -- --public"},
            "blueprint": {"review": "Product Pro", "revision": 1+len(book["history"]),
                          "engine": "9beff61f02ac5cdc69c861e2dfb7bf17f6490e05",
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
    check(git("rev-parse", "HEAD", root=tool).decode().strip().startswith("9beff61f02ac5cdc69c861e2dfb7bf17f6490e05"), "Expected Product Pro 9beff61")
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
    if args[:2] == ["--write", "--capture"] and len(args) in (12, 13):
        check(git("rev-parse", "HEAD").decode().strip() == REV, "Capture at the pinned application revision")
        observed = capture_evidence(*map(pathlib.Path, args[2:]))
    else:
        check(args in ([], ["--write"]), "Expected [--write [--capture VITEST_JSON SIGNED_JSON SESSION_LOG OPERATOR_JSON OPERATOR_LOG DEV_LOG BUILD_LOG STAGED_LOG PUBLIC_LOG CHECK_JSON [RECHECK_JSON]]]")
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
