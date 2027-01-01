/**
 * Shared by the signed-in workspace, the offline example and the MCP reference.
 * Route tokens require an object visible in the current workspace. No application
 * secrets or tenant data belong here. Tests compare tools, skills and routes to source.
 */
export const groups = ["Design", "Execution", "Evidence", "Operations", "Administration"] as const;
export type Group = typeof groups[number];
export type Capability = {
  id: string; group: Group; title: string; description: string; boundary: string;
  guide: string; routes: [string, string][]; sample?: string; next: string[];
  tools: string[]; skills: string[];
};

export const platform: Capability[] = [
  {
    group: "Design", id: "workflows", title: "Workflow editor", guide: "editor",
    description: "Connect inputs, agents, decision rules, human approvals, subsystems and outputs. Edit the same workflow in the graph or table.",
    boundary: "Validate ports and branches. Save an explicit version before handing work to a team.",
    routes: [["Workflows", "/dashboard"], ["Editor", "/systems/{workflow}"], ["Architecture", "/systems/{workflow}/architecture"], ["Handoff", "/systems/{workflow}/handoff"]],
    sample: "/dashboard", next: ["studio", "systems", "runs", "memory", "schedules"],
    tools: ["list_workflows", "get_workflow", "edit_workflow_graph", "validate_workflow", "create_workflow_version", "add_comment"],
    skills: ["design-a-workflow", "write-step-instructions", "choose-a-route"]
  },
  {
    group: "Design", id: "templates", title: "Templates and exchange", guide: "templates",
    description: "Start from a template or transfer a workflow between workspaces with a portable definition.",
    boundary: "Check the imported graph and restore its connections in the receiving workspace.",
    routes: [["Templates", "/templates"], ["Workflows", "/dashboard"]], next: ["workflows", "access"],
    tools: ["list_templates", "create_workflow_from_template", "export_workflow", "import_workflow"], skills: ["design-a-workflow"]
  },
  {
    group: "Design", id: "systems", title: "Reusable systems", guide: "compose",
    description: "Compose a directed task graph with role assignments, parallel work, ordering constraints and frozen workflow references.",
    boundary: "A person must publish the exact evaluated version. A revision starts as a new draft.",
    routes: [["Systems", "/systems"], ["New system", "/systems?new=1"], ["Published versions", "/systems?library=1"]],
    sample: "/systems", next: ["composition", "upgrades", "routing", "exchange", "simulations", "connections", "projects", "graph"],
    tools: ["list_systems", "get_system", "draft_system"], skills: ["compose-a-system"]
  },
  {
    group: "Design", id: "routing", title: "Decisions and routes", guide: "routing",
    description: "Choose one path, run the appropriate team and join the active results. Check branches and compare one call with bounded voting on private cases.",
    boundary: "Up to 32 reachable paths per version. Choose with a read-only agent or a typed field rule. External actions require direct human approval on every active path.",
    routes: [["Build a routing system", "/systems?new=1&example=routing"], ["Test decisions", "/evaluations?new=test"], ["Compare thresholds", "/evaluations?view=answers"]],
    sample: "/systems?new=1&example=routing", next: ["rules", "systems", "simulations", "answers", "outcomes"],
    tools: ["draft_system", "evaluate_system", "get_evaluation", "work_project", "register_benchmark", "measure_system", "refine_system"],
    skills: ["compose-a-system", "work-a-project", "evaluate-a-system", "test-system-answers"]
  },
  {
    group: "Design", id: "rules", title: "Field rules", guide: "field-rules",
    description: "Choose a route from a typed field. Test thresholds before replacing an agent. Compare a proposed rule with recent parent decisions.",
    boundary: "Exactly two branches. Missing or mistyped input stops the project. Rules never grant access.",
    routes: [["Invoice policy", "/systems?new=1&example=rule"], ["Test decisions", "/evaluations?new=test"], ["Compare thresholds", "/evaluations?view=answers"]],
    sample: "/systems?new=1&example=rule", next: ["routing", "answers", "exchange"],
    tools: ["draft_system", "get_system", "evaluate_system", "register_benchmark", "get_benchmark", "refine_system", "measure_system"], skills: ["compose-a-system", "test-system-answers"]
  },
  {
    group: "Design", id: "exchange", title: "System import and export", guide: "system-files",
    description: "Move a plan between workspaces or import a Poggle workflow. Review every task and choose local workflow bindings before saving.",
    boundary: "Only the plan travels. Imported graphs need a new evaluation and human publication. Poggle provider settings and grants stay in the source.",
    routes: [["Import system", "/systems?new=1&import=1"], ["Systems", "/systems?library=1"]],
    sample: "/systems?new=1&import=1", next: ["systems", "procedures", "access", "simulations"],
    tools: ["get_system", "draft_system", "list_workflows"], skills: ["transfer-a-system"]
  },
  {
    group: "Design", id: "procedures", title: "Checklists and approvals", guide: "procedures",
    description: "Import an Everest or Heat Ray procedure. Let agents prepare evidence for each human decision. Prepare an Operate checklist or supervise a project there.",
    boundary: "Imported procedures need fresh review. Operate handoffs produce arguments only. The destination requires separate permission.",
    routes: [["Review a checklist", "/systems?new=1&import=1&example=sop"], ["Published versions", "/systems?library=1"]],
    sample: "/systems?new=1&import=1&example=sop", next: ["exchange", "simulations", "reviews", "projects"],
    tools: ["draft_system", "evaluate_system", "get_system"], skills: ["transfer-a-system", "evaluate-a-system"]
  },
  {
    group: "Design", id: "builder", title: "Agent design", guide: "build-from-goal",
    description: "Turn a goal, independent checks and reusable components into a draft. Compare graph structures on simulated scenarios. Inspect builder changes before applying them.",
    boundary: "The goal planner searches a bounded set of structures. Assistant runs use workspace budgets, permissions and approval rules.",
    routes: [["Build from a goal", "/systems?design=1"], ["Builder", "/agents?tab=builder"], ["Assistant settings", "/settings/operations"]],
    sample: "/systems?design=1", next: ["systems", "simulations", "governance"],
    tools: ["design_system", "draft_system", "refine_system"], skills: ["compose-a-system", "evaluate-a-system"]
  },
  {
    group: "Design", id: "studio", title: "System studio", guide: "studio",
    description: "Model nested systems with reusable definitions, typed ports, equations, feedback, delays and separate instance settings. Inspect the network, schematic, matrix and impact paths.",
    boundary: "The simulator computes model behavior. It cannot actuate a device, launch a workflow or prove a physical system safe.",
    routes: [["System studio", "/studio"], ["Saved versions", "/studio?view=library"], ["Schematic", "/studio?view=schematic"], ["Source", "/studio?view=source"]],
    sample: "/studio", next: ["structure", "system-clocks", "sensitivity", "design-tuning", "stress-grid", "version-review", "map-levels", "transitions", "contributions", "sharing", "balance", "timing", "transients", "placement", "resilience", "states", "progress", "cycles", "scenarios", "reliability", "architecture", "calibration", "decisions", "experiments", "models", "systems", "graph"],
    tools: ["inspect_assembly", "save_assembly", "simulate_assembly"], skills: ["model-a-system"]
  },
  {
    group: "Design", id: "map-levels", title: "Map levels", guide: "map-levels",
    description: "Keep specific parts in view, expand different branches to different depths and preserve the wiring across folded systems. Save or verify a view and export it as Mermaid.",
    boundary: "Detail changes only the drawing. The automatic choice maximizes visible checks or connection definitions under a point limit. It does not simplify the simulated system.",
    routes: [["Map levels", "/studio?panel=levels"], ["Electric drivetrain", "/studio?example=drive&panel=levels"]],
    sample: "/studio?example=drive&panel=levels", next: ["studio", "sharing", "reliability"],
    tools: ["inspect_assembly"], skills: ["inspect-levels"]
  },
  {
    group: "Design", id: "version-review", title: "Version review", guide: "version-review",
    description: "Combine two drafts of a nested system, resolve conflicts and test the combined version against both drafts and their common base.",
    boundary: "Event coverage depends on a closed search. Measured responses cover sampled instants. Saving keeps a draft and cannot authorize a release.",
    routes: [["Compare teams", "/studio?example=research&view=review&case=teams"], ["Resolve a conflict", "/studio?example=research&view=review&case=conflict"], ["Choose versions", "/studio?view=review"]],
    sample: "/studio?example=research&view=review&case=teams", next: ["studio", "alternatives", "structure", "states", "experiments", "work-trace"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["merge-systems"]
  },
  {
    group: "Design", id: "alternatives", title: "Compatible changes", guide: "alternatives",
    description: "Diagnose interactions between concurrent system edits and find low-cost sets of changes to withdraw.",
    boundary: "The search covers selected fields and checks. A winning proposal requires a fresh review against the original requests.",
    routes: [["Try alternatives", "/studio?example=research&view=review&case=alternatives"], ["Compare teams", "/studio?example=research&view=review&case=teams"], ["Choose versions", "/studio?view=review"]],
    sample: "/studio?example=research&view=review&case=alternatives", next: ["version-review", "structure", "states", "experiments"],
    tools: ["inspect_assembly"], skills: ["resolve-interactions"]
  },
  {
    group: "Design", id: "wiring", title: "Wiring", guide: "wiring",
    description: "Search typed signal connections, test each layout across loads, trace feedback and save one checked system draft.",
    boundary: "Match up to 12 sibling outputs to 12 open inputs in one occurrence. Structural counts cover every legal layout. Simulation covers only the tested ranks, loads and grids.",
    routes: [["Cooling yard", "/studio?example=yard&view=wiring"], ["Current system", "/studio?view=wiring"]],
    sample: "/studio?example=yard&view=wiring", next: ["startup", "structure", "port-contracts", "port-context", "stability", "load-history"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["synthesize-wiring"]
  },
  {
    group: "Design", id: "startup", title: "Startup plans", guide: "startup",
    description: "Choose a small set of layouts for changing loads and test how sensor error changes the decision.",
    boundary: "The plan covers the tested ranks and up to six declared cases with closed reading intervals. It selects one layout before startup. It never switches a running system.",
    routes: [["Rotating loads", "/studio?example=yard&view=wiring&panel=fallbacks"], ["Current system", "/studio?view=wiring&panel=fallbacks"]],
    sample: "/studio?example=yard&view=wiring&panel=fallbacks", next: ["installed-modes", "wiring", "experiment-design", "switching", "load-history"],
    tools: ["inspect_assembly"], skills: ["plan-startup"]
  },
  {
    group: "Design", id: "installed-modes", title: "Installed modes", guide: "installed-modes",
    description: "Reuse startup plans in nested systems and check whether independent choices overload a shared resource.",
    boundary: "Each installation chooses once. A partial page cannot clear an observation. A draft declaration preserves the active connections. No hardware is controlled.",
    routes: [["Twin cooling yards", "/studio?example=twin&view=modes"], ["Current system", "/studio?view=modes"]],
    sample: "/studio?example=twin&view=modes", next: ["joint-capacity", "startup", "structure", "wiring", "causes"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["test-installed-modes"]
  },
  {
    group: "Design", id: "capacity-proof", title: "Capacity proof", guide: "capacity-proof",
    description: "Find the fewest missing reservations that can overload a nested system and verify the capacity bound with Lean 4.",
    boundary: "One installed resource with fixed overlap rules. Undeclared amounts vary independently. Check actual overlap and every other resource separately.",
    routes: [["Regional grid", "/studio?example=region&view=capacity&panel=proof"], ["Current system", "/studio?view=capacity&panel=proof"]],
    sample: "/studio?example=region&view=capacity&panel=proof", next: ["replacement-limits", "joint-capacity", "shared-conditions", "installed-modes", "structure"],
    tools: ["inspect_assembly"], skills: ["verify-reservations"]
  },
  {
    group: "Design", id: "replacement-limits", title: "Replacement limits", guide: "replacement-limits",
    description: "Find the largest reservation each copy can use and trace the first unit that exceeds a shared limit.",
    boundary: "One pool and one installed revision. A replacement must cover its entire subtree. Verify actual overlap, other resources and port compatibility separately.",
    routes: [["Regional processors", "/studio?example=regions&view=capacity&panel=allowance"], ["Current system", "/studio?view=capacity&panel=allowance"]],
    sample: "/studio?example=regions&view=capacity&panel=allowance", next: ["capacity-proof", "joint-capacity", "sizing", "architecture", "shared-pools", "port-contracts"],
    tools: ["inspect_assembly"], skills: ["check-allowances"]
  },
  {
    group: "Design", id: "joint-capacity", title: "Joint capacity", guide: "joint-capacity",
    description: "Count combinations across sites, price shared capacity and check the optimum independently in Lean.",
    boundary: "Only independent containers split. Counts cover declared cases and integer pool limits. Lean takes the demand table as input. A reviewed draft cannot allocate external resources.",
    routes: [["Regional power system", "/studio?example=region&view=scale"], ["Current system", "/studio?view=scale"]],
    sample: "/studio?example=region&view=scale", next: ["capacity-proof", "replacement-limits", "shared-conditions", "installed-modes", "shared-pools", "sizing", "joint-controls"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["compare-pool-limits"]
  },
  {
    group: "Design", id: "shared-conditions", title: "Shared conditions", guide: "shared-conditions",
    description: "Link load states across installed systems, locate a shared shortage and verify the compatible populations.",
    boundary: "States describe which loads may coexist. They carry no probabilities or operational authority. Recheck all loads before changing a draft.",
    routes: [["Regional conditions", "/studio?example=region&view=scale&panel=conditions"], ["Current system", "/studio?view=scale&panel=conditions"]],
    sample: "/studio?example=region&view=scale&panel=conditions", next: ["measurement-trace", "joint-capacity", "installed-modes", "causes", "measurement-policies"],
    tools: ["inspect_assembly"], skills: ["trace-shared-loads"]
  },
  {
    group: "Design", id: "measurement-trace", title: "Sensor placement", guide: "measurement-trace",
    description: "Map target loads, compare ambiguous readings and find a least-cost way to distinguish one start from every passing start.",
    boundary: "Assumes independent bounded errors on the declared cases. Trials are hypothetical. A separating panel covers only one target at the selected limits.",
    routes: [["Regional diagnosis", "/studio?example=region&view=scale&panel=diagnosis"], ["Current system", "/studio?view=scale&panel=diagnosis"]],
    sample: "/studio?example=region&view=scale&panel=diagnosis", next: ["shared-conditions", "joint-capacity", "installed-modes", "measurement-policies"],
    tools: ["inspect_assembly"], skills: ["select-measurements"]
  },
  {
    group: "Design", id: "port-contracts", title: "Port contracts", guide: "port-contracts",
    description: "Prove port limits across nested systems, locate missing relationships and test stronger rules on every copy.",
    boundary: "Checks instantaneous affine information signals over the specified input domain. Time, unmodeled effects and physical safety require separate validation.",
    routes: [["Check power limits", "/studio?example=powertrain&view=contracts"], ["Refine across levels", "/studio?example=conservation&view=contracts"], ["Current system", "/studio?view=contracts"]],
    sample: "/studio?example=conservation&view=contracts", next: ["structure", "wiring", "port-context", "operating-limits", "version-review"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["check-port-contracts"]
  },
  {
    group: "Design", id: "structure", title: "System structure", guide: "structure",
    description: "Read nested systems as layers or rings. Follow boundary crossings, compare installations of the same definition and inspect quantities at a simulation time.",
    boundary: "Leaf positions count terminal occurrences. Wiring and potential influence have different directions. A structural connection cannot establish actual response or reliability.",
    routes: [["System structure", "/studio?view=structure"], ["Electric drivetrain", "/studio?example=drive&view=structure"]],
    sample: "/studio?example=drive&view=structure", next: ["studio", "wiring", "port-contracts", "port-context", "separation", "map-levels", "sharing"],
    tools: ["inspect_assembly"], skills: ["inspect-structure"]
  },
  {
    group: "Design", id: "port-context", title: "Port checks", guide: "port-context",
    description: "Compare installed copies of a system, find paths through a parent, and reuse checks on another revision with the same interface.",
    boundary: "A directed path can span several enclosing systems. Verify the dynamics separately. A partial review cannot certify every copy.",
    routes: [["Water tanks", "/studio?example=water&view=structure&ports=delivery&fromPort=depth&toPort=stored&expect=no-return"], ["Motor armature", "/studio?example=transfers&view=structure&ports=primary.motor.armature&fromPort=voltage&toPort=emf&shape=rings"], ["Shared battery", "/studio?example=grid&view=structure&ports=north.clinic&fromPort=charge&toPort=level&shape=layers"]],
    sample: "/studio?example=water&view=structure&ports=delivery&fromPort=depth&toPort=stored&expect=no-return", next: ["structure", "separation", "sharing", "timing"],
    tools: ["inspect_assembly"], skills: ["inspect-ports"]
  },
  {
    group: "Design", id: "separation", title: "Route separation", guide: "separation",
    description: "Verify directed routes between installed parts, trace a break inside a folded system and compare minimum cuts before and after wire outages.",
    boundary: "Routes may share quantities, hardware or a common cause. Unit wire counts do not measure availability or authorize a physical change.",
    routes: [["Wire separation", "/studio?view=structure&from=shaft&to=motor"], ["Folded route", "/studio?example=research&view=structure&from=screen.first&to=screen.err_a"]],
    sample: "/studio?example=drive&view=structure&from=shaft&to=motor", next: ["structure", "causes", "map-levels", "reliability"],
    tools: ["inspect_assembly"], skills: ["trace-routes"]
  },
  {
    group: "Design", id: "protection", title: "Protection plans", guide: "protection",
    description: "Price changes across multiple routes. Check which failures they prevent, inspect surviving paths and compare the cheapest verified plans.",
    boundary: "A change is assumed to prevent the listed losses. Only the submitted causes, costs and directed routes are checked. Plans are advisory.",
    routes: [["Cooling requirements", "/studio?example=transfers&view=structure&from=primary&to=loss&cause=custom&protection=cooling"], ["Shared design", "/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&protection=unit"]],
    sample: "/studio?example=transfers&view=structure&from=primary&to=loss&cause=custom&protection=cooling", next: ["causes", "separation", "reliability"],
    tools: ["inspect_assembly"], skills: ["plan-protection"]
  },
  {
    group: "Design", id: "causes", title: "Shared causes", guide: "causes",
    description: "Compare installed faults with shared design defects. Map overlapping events to paths, bound outage cost and rehearse a cut.",
    boundary: "Structural loss assumptions do not measure probability or guarantee safe operation. A surviving route only covers the named events.",
    routes: [["Path coverage", "/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&shape=coverage"], ["Quantity loss", "/studio?example=drive&view=structure&from=shaft&to=motor&cause=source"]],
    sample: "/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&shape=coverage", next: ["separation", "protection", "structure", "reliability"],
    tools: ["inspect_assembly"], skills: ["test-shared-causes"]
  },
  {
    group: "Design", id: "sharing", title: "Shared stocks", guide: "shared-stocks",
    description: "Share one physical quantity through paired ports, inspect standalone defaults and compare independent arrangements across nested installations.",
    boundary: "Each comparison checks opening inventory and the material balance. Real constraints such as line capacity must be included in the model. Changes affect a draft.",
    routes: [["Shared stocks", "/studio?view=sharing"], ["Island microgrid", "/studio?example=grid&view=sharing"]],
    sample: "/studio?example=grid&view=sharing", next: ["balance", "studio", "architecture", "transients", "experiments"],
    tools: ["inspect_assembly", "simulate_assembly", "save_assembly"], skills: ["compose-shared-storage"]
  },
  {
    group: "Evidence", id: "origins", title: "Material origins", guide: "material-origins",
    description: "Bound how much of a delivery could come from selected inputs. Compare two feasible allocations, see which movements limit the range and export a certificate for Lean.",
    boundary: "The model allows free routing within recorded steps and pooled delay storage. It cannot establish identity or guarantee a physical mixing rule.",
    routes: [["Material origins", "/studio?view=origins"], ["Water supply", "/studio?example=water&view=origins"], ["Island microgrid", "/studio?example=grid&view=origins"]],
    sample: "/studio?example=water&view=origins", next: ["balance", "sharing", "studio", "experiments"],
    tools: ["simulate_assembly"], skills: ["bound-material-origin"]
  },
  {
    group: "Evidence", id: "balance", title: "Material balance", guide: "material-balance",
    description: "Reconcile stocks, transport and direct changes across installed systems. Combine separate branches, isolate an interval and trace a discrepancy to a store or transfer.",
    boundary: "A closed numerical account can still miss its operating targets. Mixed inventories do not preserve item identity. Local file checks compare results without proving origin.",
    routes: [["Material balance", "/studio?view=balance"], ["Motor exchange", "/studio?example=motors&view=balance"], ["Water distribution", "/studio?example=water&view=balance"]],
    sample: "/studio?example=motors&view=balance", next: ["origins", "sharing", "studio", "scenarios", "transients", "timing", "experiments", "calibration"],
    tools: ["inspect_assembly", "simulate_assembly"], skills: ["reconcile-a-system"]
  },
  {
    group: "Evidence", id: "watch", title: "Sensor policy", guide: "sensor-policy",
    description: "Decide what a controller needs to observe. Compare sensor costs, prove a recurring checkpoint and replay the commands from readings.",
    boundary: "Every transition is reported. Acknowledgements identify a command. Check prices, missing readings, dispatch and timing separately. No device access.",
    routes: [["Carrier sorter", "/studio?example=sorter&view=watch"], ["Service carousel", "/studio?example=carousel&view=watch"], ["Current system", "/studio?view=watch"]],
    sample: "/studio?example=sorter&view=watch", next: ["states", "progress", "interfaces", "scenarios", "studio"],
    tools: ["simulate_assembly"], skills: ["choose-readings"]
  },
  {
    group: "Evidence", id: "interfaces", title: "Interface comparison", guide: "interfaces",
    description: "Compare two nested systems, explain a refused command, scan sibling alternatives and check an event protocol before copying it.",
    boundary: "Finite public histories and private steps. Copying needs peer agreement, matching positions and checks through the root. Timing and physical results stay separate.",
    routes: [["Request desks", "/studio?example=desks&view=interfaces"], ["Current system", "/studio?view=interfaces"]],
    sample: "/studio?example=desks&view=interfaces", next: ["states", "progress", "scenarios", "timing", "architecture", "studio"],
    tools: ["simulate_assembly","save_assembly"], skills: ["compare-interfaces"]
  },
  {
    group: "Evidence", id: "states", title: "State machines", guide: "states",
    description: "Coordinate events across nested systems. Check safety, recovery and progress. Replay an unsafe transition, a deadlock or a cycle. Recheck proposed controls and export Mermaid or TLA+.",
    boundary: "A partial search cannot establish safety. Guarantees cover the declared finite model. Interlocks apply to a draft only.",
    routes: [["State machines", "/studio?view=states"], ["Thermal trip", "/studio?example=drive&view=states"], ["Peer review", "/studio?example=research&view=states"]],
    sample: "/studio?example=drive&view=states", next: ["watch", "interfaces", "progress", "cycles", "scenarios", "studio", "experiments", "simulations"],
    tools: ["check_states", "inspect_assembly", "save_assembly"], skills: ["check-system-states"]
  },
  {
    group: "Evidence", id: "progress", title: "Recurring checkpoints", guide: "progress",
    description: "Guarantee repeated visits across nested state machines. Inspect return bounds, see where an external event can force a loop and test proposed controls under load.",
    boundary: "Finite states and fully observed events only. A bound counts events. Replay the scenario before saving. A model check does not certify equipment.",
    routes: [["Check returns", "/studio?view=states&panel=progress"], ["Paired press line", "/studio?example=line&view=states&panel=progress"], ["Review loop", "/studio?example=research&view=states&panel=progress"]],
    sample: "/studio?example=line&view=states&panel=progress", next: ["states", "cycles", "requirements", "scenarios", "timing", "studio", "experiments"],
    tools: ["check_states", "save_assembly", "simulate_assembly", "inspect_assembly"], skills: ["ensure-progress"]
  },
  {
    group: "Evidence", id: "cycles", title: "Service cycles", guide: "cycles",
    description: "Coordinate teams, machines and nested systems that share resources. Track who is due. Trace each longest wait and compare orders under load.",
    boundary: "Each cycle tracks 2 to 16 positive conditions. Bounds count events. Local progress can fail in the parent. Check the composed model and replay planned commands.",
    routes: [["Two sites", "/studio?example=fleet&view=states&panel=progress"], ["Shared evaluation lab", "/studio?example=lab&view=states&panel=progress"], ["Grouped order", "/studio?example=fleet&view=states&panel=progress&cycle=all"]],
    sample: "/studio?example=fleet&view=states&panel=progress", next: ["requirements", "event-memory", "progress", "states", "scenarios", "timing", "fleet"],
    tools: ["check_states", "save_assembly", "simulate_assembly", "inspect_assembly"], skills: ["coordinate-service"]
  },
  {
    group: "Evidence", id: "requirements", title: "Required scenarios", guide: "requirements",
    description: "Design controls from scheduled commands and sensor responses. Compare both shifts, identify conflicting requests and inspect the cost in events.",
    boundary: "One to eight scenarios. A decision is fixed for a state and event. Check the actual draft separately. A missed or untriggered requirement blocks reuse.",
    routes: [["Two shifts", "/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west"], ["Opposite decisions", "/studio?example=fleet&view=states&panel=progress&required=handover,reserve"], ["Repeated shift", "/studio?example=fleet&view=states&panel=progress&required=solo"], ["Gauge checks", "/studio?example=line&view=states&panel=progress&preference=direct&required=two_pairs"]],
    sample: "/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west", next: ["event-memory", "cycles", "progress", "scenarios", "states", "timing", "placement"],
    tools: ["check_states", "save_assembly", "simulate_assembly", "inspect_assembly"], skills: ["design-from-scenarios"]
  },
  {
    group: "Evidence", id: "event-memory", title: "Event memory", guide: "event-memory",
    description: "Distinguish repeated visits during a work burst. Check the minimum needed for a repeated state. Compare a shared count with independent counters inside reusable subsystems.",
    boundary: "One counter per definition with 2 to 32 values and up to eight event labels. Only firings count. The lower bound keeps the existing machine states and service order fixed. Test each proposal.",
    routes: [["Compare counters", "/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west,solo"], ["Three values", "/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west,solo&counter=east.grant_language,wrap,3"], ["Hold the final count", "/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west,solo&counter=east.grant_language,saturate,4"], ["Counts per lab", "/studio?example=bursts&view=states&panel=progress&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror&counter=grant_language,saturate,5,lab"], ["Shared grants", "/studio?example=bursts&view=states&panel=progress&cycle=all&preference=preserve&required=handover,west,solo,ten,twelve,mirror&counter=east.grant_language~west.grant_language,saturate,5"]],
    sample: "/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west,solo", next: ["schedule-tests", "requirements", "cycles", "progress", "states", "scenarios", "timing"],
    tools: ["check_states", "save_assembly", "simulate_assembly", "inspect_assembly"], skills: ["bound-event-memory"]
  },
  {
    group: "Evidence", id: "schedule-tests", title: "Schedule comparison", guide: "schedule-tests",
    description: "Combine command streams from nested teams, compare fixed designs, reconstruct the first missed command and keep the order as a requirement.",
    boundary: "Up to four streams and 64 orders per test. Check both clocks and any prior exposure. Event counts and schedule coverage measure different properties.",
    routes: [["Test arrival orders", "/studio?example=bursts&view=schedules"], ["Compare press schedules", "/studio?example=shifts&view=schedules"], ["Choose a policy", "/studio?example=bursts&view=states&panel=progress&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror&counter=grant_language,saturate,5,lab"]],
    sample: "/studio?example=bursts&view=schedules", next: ["turn-policies", "event-memory", "requirements", "scenarios", "study-history", "study-review", "timing"],
    tools: ["inspect_assembly", "save_assembly", "check_states", "run_experiment", "inspect_experiment", "derive_assembly"], skills: ["test-schedules"]
  },
  {
    group: "Evidence", id: "turn-policies", title: "Dispatch policies", guide: "turn-policies",
    description: "Find the fewest turns a team must control. Follow the remaining choices, reuse the policy and test completion when other systems compete for service.",
    boundary: "One tested table of up to 64 orders. Completion covers one requested response and counts events. Scenarios supply the timed inputs. No live actuation.",
    routes: [["Test four turns", "/studio?example=shifts&view=schedules"], ["Test two labs", "/studio?example=bursts&view=schedules"]],
    sample: "/studio?example=shifts&view=schedules", next: ["reporting-delay", "turn-projects", "shared-pools", "schedule-tests", "event-memory", "requirements", "cycles", "progress", "scenarios"],
    tools: ["inspect_experiment", "derive_assembly", "check_states", "simulate_assembly"], skills: ["design-turn-policy"]
  },
  {
    group: "Design", id: "design-tuning", title: "Design tuning", guide: "design-tuning",
    description: "Tune several settings across installed systems, challenge a frozen design with reserved cases and hand off a reviewed draft.",
    boundary: "A bounded search for a simulated design. Every saved limit stays in force. The local estimate and the replay checks have different scopes.",
    routes: [["Overhead crane", "/studio?example=crane&view=tuning"], ["Packing network", "/studio?example=packing&view=tuning"], ["Fleet dispatcher", "/studio?example=regulator&view=tuning"]],
    sample: "/studio?example=crane&view=tuning", next: ["stress-grid", "sensitivity", "studio", "experiments", "calibration", "system-clocks"],
    tools: ["inspect_assembly", "save_assembly", "simulate_assembly"], skills: ["tune-a-system", "model-a-system"]
  },
  {
    group: "Evidence", id: "operating-policy", title: "Operating policies", guide: "operating-policy",
    description: "Compare acting now with paying for readings. Find the least wait for a rule that works across all conditions and test each branch.",
    boundary: "A fixed condition, accurate readings and additive fees and delays. A proposal needs human review. No live action is authorized.",
    routes: [["Rotating instruments", "/studio?example=drift&view=choice&panel=sensors"], ["Support team", "/studio?example=drift&view=choice&panel=service"], ["Short deadline", "/studio?example=drift&view=choice&panel=deadline"], ["Missing evidence", "/studio?example=drift&view=choice&panel=coarse"]],
    sample: "/studio?example=drift&view=choice&panel=sensors", next: ["continuous-limits", "load-history", "operating-limits", "stress-grid", "design-tuning"],
    tools: ["inspect_assembly"], skills: ["choose-an-operating-policy"]
  },
  {
    group: "Evidence", id: "continuous-limits", title: "Continuous limits", guide: "continuous-limits",
    description: "Bound every time between readings, narrow a first possible crossing and replay one input across nested systems.",
    boundary: "Fixed affine equations, explicit stocks and specified input ranges. A finite result covers only the checked horizon unless the tail is also certified.",
    routes: [["Between readings", "/studio?example=drift&view=continuous&panel=alias"], ["Fleet dispatcher", "/studio?example=regulator&view=continuous&panel=long"], ["Shared inputs", "/studio?example=regulator&view=continuous&panel=opposite"], ["Rotating frames", "/studio?example=drift&view=continuous"]],
    sample: "/studio?example=drift&view=continuous&panel=alias", next: ["operating-policy", "load-history", "operating-limits", "stress-grid", "stability", "sensitivity"],
    tools: ["inspect_assembly"], skills: ["check-continuous-limits"]
  },
  {
    group: "Evidence", id: "stress-grid", title: "Stress testing", guide: "stress-grid",
    description: "Test interacting conditions in a nested system, refine the design on observed misses and check whether coupled feedback decays.",
    boundary: "A finite set of conditions and a fresh reserved test. Decay covers the fixed affine model when the check succeeds.",
    routes: [["Fleet dispatcher", "/studio?example=regulator&view=tuning&panel=stress"], ["Load on a crane", "/studio?example=crane&view=tuning&panel=stress"]],
    sample: "/studio?example=regulator&view=tuning&panel=stress", next: ["continuous-limits", "design-tuning", "stability", "studio", "sensitivity"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["stress-test-a-system", "tune-a-system"]
  },
  {
    group: "Evidence", id: "sensitivity", title: "Sensitivity", guide: "sensitivity",
    description: "Rank settings by their effect on a measurement, inspect the timing and replay a proposed change across installed copies.",
    boundary: "One scalar reading in the nominal model. Slopes follow the sampled branch. Review ties and both directions, then test finite changes on both time steps.",
    routes: [["Drivetrain", "/studio?example=drive&view=sensitivity"], ["Twin tanks", "/studio?example=tanks&view=sensitivity"], ["Inference shift", "/studio?example=compute&view=sensitivity"]],
    sample: "/studio?example=drive&view=sensitivity", next: ["design-tuning", "studio", "contributions", "calibration", "experiments", "system-clocks"],
    tools: ["inspect_assembly", "save_assembly", "simulate_assembly"], skills: ["check-sensitivity", "model-a-system"]
  },
  {
    group: "Design", id: "system-clocks", title: "System clocks", guide: "system-clocks",
    description: "Combine systems that run on different clocks. Connect public signals, replay both models and separate step changes from the effect of feedback.",
    boundary: "Fixed durations and aligned starts. Up to 16 signals, 20,000 parent steps and the simulation work limits. Passing a replay covers the sampled model only.",
    routes: [["Clock review", "/studio?example=compute&view=library&clock=radiator"], ["Inference shift", "/studio?example=compute"], ["Cooling circuit", "/studio?example=radiator"]],
    sample: "/studio?example=compute&view=library&clock=radiator", next: ["studio", "structure", "balance", "timing", "experiments"],
    tools: ["inspect_assembly", "save_assembly", "simulate_assembly"], skills: ["align-system-clocks", "model-a-system"]
  },
  {
    group: "Evidence", id: "reporting-delay", title: "Reporting delay", guide: "reporting-delay",
    description: "See what a dispatcher can know before each decision. Minimize worst cost across outside requests, compare turn assignments and export a reusable controller.",
    boundary: "Up to 64 tested orders. A common reporting delay, complete outside choices and whole-unit costs. Unknown orders stay out of the policy. No live actuation.",
    routes: [["Delayed dispatch", "/studio?example=bursts&view=schedules&panel=reports"], ["Press line", "/studio?example=shifts&view=schedules&panel=reports"]],
    sample: "/studio?example=bursts&view=schedules&panel=reports", next: ["schedule-tests", "turn-policies", "watch", "turn-projects"],
    tools: ["inspect_experiment", "derive_assembly", "check_states", "simulate_assembly"], skills: ["check-dispatch-delay", "design-turn-policy"]
  },
  {
    group: "Evidence", id: "scenarios", title: "System scenarios", guide: "scenarios",
    description: "Simulate physical changes and discrete events on one clock. Connect measurements to actions and machine states to settings. Inject a disturbance and compare the recovery across designs.",
    boundary: "Sensors sample before commands. Short events between samples can go undetected. Timed scenarios complement the separate finite state checks.",
    routes: [["Current limiter", "/studio?example=regulated&view=scenarios"], ["Standby drivetrain", "/studio?example=standby&view=scenarios"], ["Water reserve", "/studio?example=water&view=scenarios"], ["Unsafe restart", "/studio?example=drive&view=scenarios"]],
    sample: "/studio?example=regulated&view=scenarios", next: ["schedule-tests", "states", "progress", "requirements", "studio", "experiments", "study-history"],
    tools: ["simulate_assembly", "inspect_assembly", "save_assembly", "check_states", "run_experiment", "inspect_experiment"], skills: ["simulate-events"]
  },
  {
    group: "Evidence", id: "repairs", title: "Repair planning", guide: "repairs",
    description: "Share repair crews across a nested failure tree. Compare fixed priorities with periodic reviews and measure outages, queues and recovery.",
    boundary: "Independent exponential clocks, interruptible work and complete observations. Synthetic rates in examples. Advisory only.",
    routes: [["Repair study", "/studio?view=reliability&panel=repairs"], ["Replicated service", "/studio?example=inference&view=reliability&panel=repairs"]],
    sample: "/studio?example=inference&view=reliability&panel=repairs", next: ["repair-rates", "outage-risk", "reliability", "states", "scenarios", "studio", "placement", "transients"],
    tools: ["plan_repairs"], skills: ["plan-repairs"]
  },
  {
    group: "Evidence", id: "repair-tracking", title: "Repair comparisons", guide: "repair-tracking",
    description: "Choose a reference plan, compare numerical margins and record outage curves or rate checks as nested MLflow runs. Verify each recorded comparison against its file.",
    boundary: "Manual numeric export and an optional Python connector. The records omit names but contain sensitive operating assumptions. The calculations cannot verify who collected the evidence.",
    routes: [["Compare plans", "/studio?view=reliability&panel=repairs&report=tracking"], ["Replicated service", "/studio?example=inference&view=reliability&panel=repairs&report=tracking"]],
    sample: "/studio?example=inference&view=reliability&panel=repairs&report=tracking", next: ["outage-risk", "repair-rates", "repairs", "monitoring"],
    tools: ["plan_repairs"], skills: ["plan-repairs"]
  },
  {
    group: "Evidence", id: "repair-rates", title: "Rate evidence", guide: "repair-rates",
    description: "Estimate hourly failure and repair rates using time under observation. Check a proposed change against a later period before trying it in a study.",
    boundary: "One installation per log. A constant rate during observed exposure and comparable members within each group are assumptions. Summaries are unsigned.",
    routes: [["Rate evidence", "/studio?view=reliability&panel=repairs&report=rates"], ["Replicated service", "/studio?example=inference&view=reliability&panel=repairs&report=rates"]],
    sample: "/studio?example=inference&view=reliability&panel=repairs&report=rates", next: ["repair-tracking", "repairs", "outage-risk", "monitoring", "reliability"],
    tools: ["plan_repairs"], skills: ["plan-repairs"]
  },
  {
    group: "Evidence", id: "outage-risk", title: "Outage budgets", guide: "outage-risk",
    description: "Estimate the chance of exceeding a downtime budget. Inspect percentiles, average loss in severe incidents and the effect of staffing.",
    boundary: "The study uses the selected repair rule and rate model. Approximation limits cover the calculation. Real incident rates and operating conditions require independent evidence.",
    routes: [["Outage budgets", "/studio?view=reliability&panel=repairs&report=outage"], ["Replicated service", "/studio?example=inference&view=reliability&panel=repairs&report=outage"]],
    sample: "/studio?example=inference&view=reliability&panel=repairs&report=outage", next: ["repair-tracking", "repair-rates", "repairs", "reliability", "decisions", "monitoring"],
    tools: ["plan_repairs"], skills: ["plan-repairs"]
  },
  {
    group: "Evidence", id: "reliability", title: "System reliability", guide: "reliability",
    description: "Connect failure outcomes across reusable systems, track common causes, find minimal sets, test observations and compare safeguards under a budget.",
    boundary: "The model assumes independent basic causes except explicit shared identities. Estimates describe one mission under the supplied assumptions and exclude repairs. A partial search cannot certify an optimum.",
    routes: [["Failure analysis", "/studio?view=reliability"], ["Replicated service", "/studio?example=inference&view=reliability"]],
    sample: "/studio?example=inference&view=reliability", next: ["repairs", "states", "scenarios", "studio", "experiments"],
    tools: ["inspect_assembly", "save_assembly", "simulate_assembly"], skills: ["analyze-reliability"]
  },
  {
    group: "Evidence", id: "architecture", title: "Architecture search", guide: "architectures",
    description: "Install reusable components at compatible positions. Search within a budget and compare cost, performance and failure probability. Test the selected configuration on reserved conditions.",
    boundary: "Only the baseline and the frozen selection run on reserved conditions. A partial search can miss better designs. The result is a model and never a deployment.",
    routes: [["Search designs", "/studio?view=architecture"], ["Pump alternatives", "/studio?example=pumping&view=architecture"]],
    sample: "/studio?example=pumping&view=architecture", next: ["codesign", "studio", "reliability", "experiments", "study-history"],
    tools: ["inspect_assembly", "save_assembly", "run_experiment", "inspect_experiment", "derive_assembly"], skills: ["search-architectures"]
  },
  {
    group: "Design", id: "operating-limits", title: "Operating limits", guide: "operating-limits",
    description: "Find one setting that keeps every installed component inside its limits. Inspect stock boundaries, trace the tightest constraint and replay that case.",
    boundary: "Continuous equations affine in each varying quantity. One shared setting. Check numerical integration, discrete events and physical safety separately.",
    routes: [["Shared cooling loop", "/studio?example=thermal&view=invariance"]],
    sample: "/studio?example=thermal&view=invariance", next: ["joint-controls", "measurement-policies", "balance", "sharing", "calibration", "experiments", "sizing"],
    tools: ["simulate_assembly", "save_assembly", "inspect_assembly"], skills: ["check-operating-limits"]
  },
  {
    group: "Design", id: "joint-controls", title: "Joint controls", guide: "joint-controls",
    description: "Coordinate multiple settings across installed systems. Plot feasible pairs, compare costs, replay a binding limit and check an exact conflict or minimum.",
    boundary: "Linear cost with independent bounded errors on continuous controls. The certificate checks the modeled inequalities. Applying an allocation changes a draft only.",
    routes: [["Regional service", "/studio?example=regional&view=joint"]],
    sample: "/studio?example=regional&view=joint", next: ["signal-planning", "operating-limits", "measurement-policies", "sizing", "codesign", "experiments"],
    tools: ["simulate_assembly", "save_assembly"], skills: ["coordinate-controls"]
  },
  {
    group: "Design", id: "signal-planning", title: "Signal planning", guide: "signal-planning",
    description: "Price each signal, set who can use it and coordinate decisions when teams see different reports. Check error, drift, expiration and losses.",
    boundary: "One consistent report per signal and independent errors. Up to five signals and 47 distinct commands. A subscription describes knowledge in the model. No access grant or live dispatch.",
    routes: [["Shifting demand", "/studio?example=shifting&view=signals"]],
    sample: "/studio?example=shifting&view=signals", next: ["signal-rounds", "joint-controls", "measurement-policies", "operating-limits", "experiments"],
    tools: ["simulate_assembly", "save_assembly"], skills: ["share-signals"]
  },
  {
    group: "Design", id: "measurement-policies", title: "Adaptive control", guide: "measurement-policies",
    description: "Choose a shared setting from imperfect readings. Compare measurement costs, bound the time to refresh and replay changes across nested components.",
    boundary: "Finite threshold search for one control on a continuous model. Assumes bounded drift, error and setting tolerance. No actuator control.",
    routes: [["Adaptive cooling", "/studio?example=adaptive&view=adaptive"]],
    sample: "/studio?example=adaptive&view=adaptive", next: ["operating-limits", "calibration", "timing", "experiments"],
    tools: ["simulate_assembly", "save_assembly"], skills: ["design-a-measurement-policy"]
  },
  {
    group: "Design", id: "sizing", title: "System sizing", guide: "system-sizing",
    description: "Count nested resource allocations, check shared ceilings and compare cost with reserve capacity. Replay a concrete configuration.",
    boundary: "Exact counts cover the declared integer rules. Verify dynamics and assumptions separately before creating a draft.",
    routes: [["Regional allocation", "/studio?example=regions&view=sizing"]],
    sample: "/studio?example=regions&view=sizing", next: ["sweep", "architecture", "study-history", "study-review"],
    tools: ["save_assembly", "inspect_experiment", "run_experiment", "derive_assembly"], skills: ["size-a-system"]
  },
  {
    group: "Evidence", id: "sweep", title: "Distributed design search", guide: "distributed-search",
    description: "Divide large design spaces into groups. Screen in parallel, replay one rank, compare alternatives and verify a frozen shortlist on reserved conditions.",
    boundary: "Workers can submit only a group index. The server computes results. A sample can miss the best design. A simulation cannot certify an installation.",
    routes: [["Crane matrix", "/studio?example=crane&view=sweep"], ["Regional inference service", "/studio?example=regions&view=sweep"]],
    sample: "/studio?example=crane&view=sweep", next: ["sizing", "codesign", "architecture", "study-history", "study-review"],
    tools: ["save_assembly", "inspect_sweep", "screen_sweep", "run_experiment", "inspect_experiment", "derive_assembly"], skills: ["distribute-search"]
  },
  {
    group: "Evidence", id: "codesign", title: "Joint design", guide: "joint-design",
    description: "Compare subsystem replacements and settings in one search. Replay motion, remove changes individually and measure interactions on the screening cases.",
    boundary: "Only the frozen choice and baseline see reserved conditions. Average effects require every matched combination. A successful simulation cannot certify a physical installation.",
    routes: [["Overhead crane", "/studio?example=crane&view=architecture"]],
    sample: "/studio?example=crane&view=architecture", next: ["sweep", "architecture", "experiments", "study-history", "study-review", "calibration"],
    tools: ["inspect_assembly", "save_assembly", "run_experiment", "inspect_experiment", "derive_assembly"], skills: ["compare-joint-designs"]
  },
  {
    group: "Evidence", id: "experiment-design", title: "Experiment design", guide: "experiment-design",
    description: "Choose a minimum-cost set of disturbance tests to distinguish candidate groups even with missing and faulty stations.",
    boundary: "Up to eight affine designs and sixteen prescribed tests. Reset to the same baseline. Stations can fail together. Check sensor tolerances, safety and model validity separately.",
    routes: [["Dispatch tests", "/studio?example=handoff&view=stability&panel=experiments"]],
    sample: "/studio?example=handoff&view=stability&panel=experiments", next: ["response-match", "switching", "placement", "decisions"],
    tools: ["simulate_assembly"], skills: ["choose-experiments"]
  },
  {
    group: "Evidence", id: "response-match", title: "Response comparison", guide: "response-match",
    description: "Compare stock responses across two nested designs for every allowed regime history and find the fewest handoffs exposing a difference.",
    boundary: "Up to 64 affine states across both designs. Shared clocks and no resets. The comparison covers deviations from each baseline. Check absolute readings, safety and stability separately.",
    routes: [["Dispatch handoff", "/studio?example=handoff&view=stability&panel=match"]],
    sample: "/studio?example=handoff&view=stability&panel=match", next: ["experiment-design", "switching", "stability", "transients", "architecture", "interfaces"],
    tools: ["simulate_assembly"], skills: ["compare-responses"]
  },
  {
    group: "Evidence", id: "switching", title: "Regime changes", guide: "switching",
    description: "Check every allowed handoff between operating regimes, find a growing cycle and try a verified minimum hold.",
    boundary: "Two to eight regimes on one to ten affine states. Equal clocks and no resets. A failed proof search is inconclusive. No runtime changes.",
    routes: [["Dispatch handoff", "/studio?example=handoff&view=stability&panel=switching"]],
    sample: "/studio?example=handoff&view=stability&panel=switching", next: ["response-match", "stability", "timing", "transients", "scenarios", "progress"],
    tools: ["simulate_assembly", "save_assembly"], skills: ["verify-handoffs"]
  },
  {
    group: "Evidence", id: "load-history", title: "Load histories", guide: "load-history",
    description: "Find and replay changing loads that can break a limit, compare constant inputs and test one setting across the entire system.",
    boundary: "Up to 16 fixed affine states, independent bounded input rates and equal initial states. The guarantee applies to deviations. Unresolved bounds give no permission to act.",
    routes: [["Rotating frames", "/studio?example=drift&view=stability&panel=histories"], ["Current system", "/studio?view=stability&panel=histories"]],
    sample: "/studio?example=drift&view=stability&panel=histories", next: ["propagation", "stability", "transients", "switching", "operating-limits"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["replay-load-history"]
  },
  {
    group: "Evidence", id: "propagation", title: "Feedback propagation", guide: "propagation",
    description: "Bound persistent disturbances in a nested system, trace amplified rates and preview changes that keep every monitored state inside its limit.",
    boundary: "Up to 96 affine stock or finite lag states with independent rate bounds. Limits concern deviations under fixed settings. Comparison can leave signed feedback unresolved.",
    routes: [["Rework network", "/studio?example=rework&view=stability&panel=propagation"], ["Current system", "/studio?view=stability&panel=propagation"]],
    sample: "/studio?example=rework&view=stability&panel=propagation", next: ["load-history", "stability", "transients", "switching", "port-contracts", "operating-limits"],
    tools: ["inspect_assembly", "save_assembly"], skills: ["bound-feedback"]
  },
  {
    group: "Evidence", id: "stability", title: "Feedback stability", guide: "stability",
    description: "Find feedback between otherwise stable systems. Isolate nested boundaries, test a setting range and compare disturbance traces.",
    boundary: "Fixed continuous affine models. Up to 96 states with 20 per coupled group. Every interval excludes its root boundaries. Numerical traces cover a finite duration.",
    routes: [["Fleet dispatcher", "/studio?example=regulator&view=stability"]],
    sample: "/studio?example=regulator&view=stability", next: ["propagation", "switching", "transients", "placement", "operating-limits", "composition", "calibration"],
    tools: ["simulate_assembly", "save_assembly"], skills: ["check-stability"]
  },
  {
    group: "Evidence", id: "transitions", title: "System changeovers", guide: "transitions",
    description: "Choose concurrent changes and check every partial result. Compare speed with reserve and rehearse a handoff.",
    boundary: "Fixed initial conditions in every case. Round and agent limits apply. Check transients and real receipts separately.",
    routes: [["Plan changes", "/studio?view=transition"], ["Campus changeover", "/studio?example=changeover&view=transition"]],
    sample: "/studio?example=changeover&view=transition", next: ["arrival", "contributions", "studio", "fleet-access", "experiments", "operating-limits"],
    tools: ["check_transition"], skills: ["rehearse-a-transition"]
  },
  {
    group: "Evidence", id: "arrival", title: "Dispatch windows", guide: "dispatch-windows",
    description: "Carry state through delayed changes. Find a fixed or responsive plan and identify decisions that would require future knowledge.",
    boundary: "Observations after completed rounds only. Bounded ticks and duration windows. No continuous-time guarantee or authorization.",
    routes: [["Shift transfer", "/studio?example=transfer&view=transition"]],
    sample: "/studio?example=transfer&view=transition", next: ["timed-handoffs", "transitions", "timing", "transients", "switching", "operating-limits"],
    tools: ["check_transition"], skills: ["test-dispatch-windows"]
  },
  {
    group: "Evidence", id: "contributions", title: "System contributions", guide: "contributions",
    description: "Trace a measured change through nested settings. Compare sibling interactions, inspect combinations and follow effects over time.",
    boundary: "Model interventions only. Up to 64 settings and 3,072 distinct combinations within the replay budget. No partial attribution on a failed comparison.",
    routes: [["Explain a change", "/studio?view=contributions"], ["Packing network", "/studio?example=packing&view=contributions"]],
    sample: "/studio?example=packing&view=contributions", next: ["transitions", "studio", "architecture", "experiments", "transients", "calibration"],
    tools: ["explain_change"], skills: ["explain-system-changes"]
  },
  {
    group: "Evidence", id: "transients", title: "Shock response", guide: "transients",
    description: "Measure how disturbances grow or fade across nested systems. Test signed combinations of stock changes, compare recovery and identify hidden directions.",
    boundary: "Up to eight sources and sixteen signals. Each test simulates one mix in both directions over a finite window. Long-term stability remains untested.",
    routes: [["Shock response", "/studio?view=response"], ["Replenishment network", "/studio?example=supply&view=response"]],
    sample: "/studio?example=supply&view=response", next: ["stability", "placement", "resilience", "studio", "scenarios", "decisions", "calibration", "reliability"],
    tools: ["inspect_assembly", "simulate_assembly"], skills: ["measure-transients"]
  },
  {
    group: "Evidence", id: "timing", title: "Timing contracts", guide: "timing",
    description: "Check limits, deadlines and interlocks in every nested instance. Inspect a partial recording, replay the deciding sample and catch designs that suppress their triggers.",
    boundary: "Bounded, uniformly sampled signals. No inference between samples or safety certification. An unobserved trigger cannot confirm a response.",
    routes: [["Timing contracts", "/studio?view=timing"], ["Recurring drive transfers", "/studio?example=transfers&view=timing"]],
    sample: "/studio?example=transfers&view=timing", next: ["studio", "scenarios", "transients", "experiments", "study-history", "calibration"],
    tools: ["inspect_assembly", "simulate_assembly", "save_assembly", "run_experiment", "inspect_experiment", "derive_assembly"], skills: ["check-timing"]
  },
  {
    group: "Evidence", id: "placement", title: "Channel placement", guide: "placement",
    description: "Choose sensor and actuator sites across nested stocks. Compare structural coverage with local observability or controllability, replay hidden changes and remove channels one at a time.",
    boundary: "Up to 48 continuous states. An integer certificate covers the graph assignment. Physical detection, control authority and safe operation require independent review.",
    routes: [["Channel placement", "/studio?view=placement"], ["Twin balancing tanks", "/studio?example=tanks&view=placement"]],
    sample: "/studio?example=tanks&view=placement", next: ["transients", "reliability", "decisions", "studio", "composition", "systems"],
    tools: ["inspect_assembly", "save_assembly", "draft_system", "get_system", "evaluate_system", "get_evaluation"], skills: ["place-channels"]
  },
  {
    group: "Evidence", id: "resilience", title: "Resilience search", guide: "resilience",
    description: "Compare parameter changes under signed disturbances. Challenge the leader, rerank against new failures and test a frozen choice on separate cases.",
    boundary: "Up to 128 simulations at two time steps. A minimum regression test reproduces recorded rejections only. Confirmation requires separate validation.",
    routes: [["Resilience search", "/studio?view=resilience"], ["Replenishment network", "/studio?example=supply&view=resilience"]],
    sample: "/studio?example=supply&view=resilience", next: ["transients", "experiments", "study-history", "study-review", "studio", "calibration"],
    tools: ["inspect_assembly", "save_assembly", "inspect_experiment", "run_experiment", "derive_assembly"], skills: ["challenge-designs"]
  },
  {
    group: "Evidence", id: "decisions", title: "Measurement planning", guide: "decisions",
    description: "Choose the next test under a worst-case budget. Compare admissible actions across plausible nested models, explore overlapping readings and replay the resulting decision.",
    boundary: "Computed guarantees cover the declared models, tolerances and tested actions. Every measurement uses a separate trial. No external action is authorized.",
    routes: [["Measurement plan", "/studio?view=decisions"], ["Commission a rack", "/studio?example=cooling&view=decisions"]],
    sample: "/studio?example=cooling&view=decisions", next: ["measurement-projects", "placement", "calibration", "experiments", "studio", "study-review", "reliability"],
    tools: ["inspect_assembly", "plan_measurements", "inspect_experiment"], skills: ["plan-measurements"]
  },
  {
    group: "Execution", id: "timed-handoffs", title: "Handoff projects", guide: "handoff-projects",
    description: "Turn a checked timetable into observer assignments and human reviews. Reuse copies without mixing receipts.",
    boundary: "Separate records per observer. Only reviewed rounds inform the next launch. No equipment or dispatch authority.",
    routes: [["Observe Shift transfer", "/studio?example=transfer&view=transition&panel=handoff"], ["Published systems", "/systems"], ["Projects", "/projects"]],
    sample: "/studio?example=transfer&view=transition&panel=handoff", next: ["observers", "arrival", "systems", "simulations", "projects", "reviews"],
    tools: ["save_assembly", "check_transition", "draft_system", "evaluate_system", "launch_project", "project_queue", "work_project", "get_project"],
    skills: ["observe-a-handoff"]
  },
  {
    group: "Execution", id: "observers", title: "Handoff observers", guide: "handoff-observers",
    description: "Prepare a private order for one job. Rehearse failures, compare the original record and recover a lost acknowledgement without a second charge.",
    boundary: "An independent source supplies evidence. Each approved order names one timed attempt. A separate person reviews the round.",
    routes: [["Campus handoff", "/studio?example=changeover&view=transition&panel=handoff"], ["Select a project", "/projects"]],
    sample: "/studio?example=changeover&view=transition&panel=handoff", next: ["timed-handoffs", "arrival", "fleet", "projects", "reviews"],
    tools: ["work_project"], skills: ["run-handoff-observer"]
  },
  {
    group: "Execution", id: "signal-rounds", title: "Signal rounds", guide: "signal-rounds",
    description: "Collect shared observations once. Give each controller its own evidence, check exact decisions and release one independently reviewed model summary per instance.",
    boundary: "Up to 16 rounds from four saved policies. At most 32 controls per round. A human must review before expiration. Model review cannot authorize external actions.",
    routes: [["Signal project", "/studio?example=shifting&view=signals&panel=round"], ["Projects", "/projects"], ["Reviews", "/projects?review=1"]],
    sample: "/studio?example=shifting&view=signals&panel=round", next: ["signal-passes", "signal-planning", "joint-controls", "composition", "fleet", "projects", "reviews"],
    tools: ["simulate_assembly", "draft_system", "evaluate_system", "launch_project", "project_queue", "work_project", "get_project"], skills: ["confirm-signal-round"]
  },
  {
    group: "Execution", id: "signal-passes", title: "Signal passes", guide: "signal-passes",
    description: "Assign one role in a nested signal round, rehearse lease failures and check private Worker receipts against the project.",
    boundary: "Draft files need separate approval. Dedicated Cloudflare Workers run at most four tasks at once. A pass cannot actuate equipment or approve the round.",
    routes: [["Signal project", "/studio?example=shifting&view=signals&panel=round"], ["Projects", "/projects"], ["Agent assignments", "/settings?view=assignment"]],
    sample: "/studio?example=shifting&view=signals&panel=round", next: ["signal-rounds", "assignments", "fleet", "projects", "reviews"],
    tools: ["work_project"], skills: ["dispatch-signal-pass"]
  },
  {
    group: "Execution", id: "turn-projects", title: "Turn projects", guide: "turn-projects",
    description: "Run a tested dispatch policy one choice at a time. Track the orders still possible, verify each choice and release the approved transcript to a parent system.",
    boundary: "A turn records one evidence reference. The model clock describes simulated slots. Separate identities handle intake and dispatch. An independent person reviews each order. No equipment is connected.",
    routes: [["Create a policy", "/studio?example=shifts&view=schedules"], ["Projects", "/projects"], ["Reviews", "/projects?review=1"]],
    sample: "/systems?network=plants", next: ["shared-pools", "coordination", "turn-policies", "composition", "fleet", "projects", "reviews", "governance"],
    tools: ["inspect_experiment", "draft_system", "evaluate_system", "launch_project", "project_queue", "work_project", "get_project"], skills: ["record-policy-turn"]
  },
  {
    group: "Execution", id: "shared-pools", title: "Shared capacity", guide: "shared-pools",
    description: "Share a resource across independently run systems. Compare start windows, peak demand and retained orders. Inspect a peak, draft the chosen plan and follow turn reports.",
    boundary: "One planning slot per turn. Each stream has a fixed integer demand. Search stops without a recommendation if it hits a work limit. Counts assume independent choices. No workers or equipment are booked.",
    routes: [["Systems", "/systems"], ["Projects", "/projects"], ["Start a policy", "/studio?example=shifts&view=schedules"]],
    sample: "/systems?network=plants&view=pool", next: ["coordination", "turn-projects", "composition", "turn-policies", "limits", "fleet", "projects"],
    tools: ["get_system", "draft_system", "evaluate_system", "launch_project", "get_project"], skills: ["reserve-shared-capacity"]
  },
  {
    group: "Execution", id: "coordination", title: "Coordinated dispatch", guide: "coordination",
    description: "Let nested systems respond to requests together. Compare what can be decided now with what requires a later observation. Rehearse a response and follow the reported demand.",
    boundary: "Fixed starts, one slot per turn and a single limit. Each response must cover every future request. Separate identities handle intake and dispatch. A person reviews each sequence.",
    routes: [["Systems", "/systems"], ["Projects", "/projects"], ["Reviews", "/projects?review=1"]],
    sample: "/systems?network=plants&view=pool&policy=coordinated", next: ["shared-pools", "turn-projects", "composition", "turn-policies", "fleet", "reviews"],
    tools: ["get_system", "draft_system", "evaluate_system", "launch_project", "get_project"], skills: ["coordinate-turn-systems"]
  },
  {
    group: "Execution", id: "measurement-projects", title: "Measurement projects", guide: "measurement-projects",
    description: "Turn a model comparison into reusable work. Request one independent record at a time, branch on the reading and pass a reviewed finding to a parent system.",
    boundary: "The server checks trial references and classifies readings. A person checks original evidence. A finding grants no permission to operate equipment.",
    routes: [["Create measurement system", "/studio?example=cooling&view=decisions"], ["Fleet", "/agents"], ["Reviews", "/projects?review=1"]],
    sample: "/studio?example=cooling&view=decisions", next: ["decisions", "composition", "fleet", "limits", "reviews", "governance"],
    tools: ["save_assembly", "plan_measurements", "draft_system", "evaluate_system", "project_queue", "work_project", "get_project"], skills: ["collect-measurements", "work-a-project"]
  },
  {
    group: "Evidence", id: "calibration", title: "Model calibration", guide: "calibration",
    description: "Fit nested parameters to time series. Compare readings, residuals and plausible ranges. Leave out whole conditions to check stability and reserve separate traces for confirmation.",
    boundary: "Observed values stay in the recorded study and numeric export. Exact trace reuse can be flagged. Independent provenance and parameter uniqueness require separate evidence.",
    routes: [["Fit parameters", "/studio?view=calibration"], ["Rack cooling", "/studio?example=cooling&view=calibration"]],
    sample: "/studio?example=cooling&view=calibration", next: ["decisions", "experiments", "studio", "study-review", "study-history", "architecture"],
    tools: ["inspect_assembly", "save_assembly", "run_experiment", "inspect_experiment", "derive_assembly"], skills: ["fit-a-model"]
  },
  {
    group: "Evidence", id: "experiments", title: "Simulation studies", guide: "experiments",
    description: "Test changes to parameters and control structures, compare resource demand and behavior, reserve independent conditions and recheck one or every design at half the time step.",
    boundary: "Save a version before recording a server replay. Only a confirmed selection can be derived by default. An MLflow export is optional and can contain sensitive numeric data.",
    routes: [["Compare designs", "/studio?view=experiment"], ["Two-step comparison", "/studio?example=regen&view=experiment"], ["Evidence", "/studio?view=evidence"], ["Resource limits", "/studio?view=capacity"]],
    sample: "/studio?example=research&view=experiment", next: ["resilience", "scenarios", "calibration", "study-history", "study-review", "studio", "simulations", "outcomes", "answers"],
    tools: ["run_experiment", "inspect_experiment", "derive_assembly"], skills: ["verify-a-design"]
  },
  {
    group: "Design", id: "models", title: "System models", guide: "models",
    description: "Model stocks, flows and feedback, check the equations, simulate trajectories and inspect what an agent can observe.",
    boundary: "Model behavior depends on the supplied assumptions and starting conditions.",
    routes: [["Models", "/models"], ["Model editor", "/models/{model}"]], next: ["systems", "loops"],
    tools: ["get_glossary", "list_model_templates", "list_models", "get_model", "check_model", "simulate_model", "explain_model", "get_agent_observation", "create_model", "update_model", "delete_model"], skills: []
  },
  {
    group: "Design", id: "memory", title: "Memory and decisions", guide: "memory",
    description: "Keep instructions and reusable facts close to a workflow. Choose decision policies for routing and review.",
    boundary: "Limit access by memory scope. Put credentials in connections and use references in shared instructions.",
    routes: [["Workflow memory", "/systems/{workflow}/memory"], ["Decisions", "/settings/decisions"], ["Connections", "/settings/connections"]],
    next: ["workflows", "governance"], tools: ["search_memory", "remember", "forget_memory"], skills: ["remember-what-matters", "choose-a-route"]
  },
  {
    group: "Execution", id: "connections", title: "Workspace connections", guide: "workspace-connections",
    description: "Check the installation and each tool grant, trace holds across nested systems, count shared outages and test repairs.",
    boundary: "Editors can inspect required tools. Only a current server check permits connected work. External steps need a fresh begin and separate provider authorization.",
    routes: [["Check a version", "/systems?version={version}&view=connections"], ["Choose a project", "/projects"]],
    sample: "/systems?network=delivery&view=connections", next: ["systems", "projects", "fleet", "upgrades"],
    tools: ["get_system", "get_project", "draft_system", "project_queue", "work_project"], skills: ["check-workspace-connections", "work-a-project"]
  },
  {
    group: "Execution", id: "projects", title: "Projects and tasks", guide: "launch",
    description: "Run a published system against an input. Follow task dependencies, leases, cost reservations, approvals and linked workflow runs.",
    boundary: "Reuse the original launch key after a timeout. Inspect uncertain external effects before any retry.",
    routes: [["Projects", "/projects"], ["Project", "/projects/{project}"]], sample: "/projects", next: ["fleet", "connections", "reviews", "outcomes"],
    tools: ["list_projects", "launch_project", "get_project", "work_project"], skills: ["work-a-project", "trace-a-project"]
  },
  {
    group: "Design", id: "composition", title: "Nested execution", guide: "nested-execution",
    description: "Compose published teams as separate instances. Trace selected results, ordering constraints, approvals and measured charges at every level.",
    boundary: "One project policy covers up to 128 tasks across 16 levels. A wait shares no task results. The project input is shared.",
    routes: [["Combine systems", "/systems?compose=1"], ["Published versions", "/systems?library=1&state=published"]],
    sample: "/systems?network=research", next: ["feedback", "upgrades", "measurement-projects", "limits", "systems", "projects", "simulations", "answers", "fleet"],
    tools: ["draft_system", "get_system", "get_project"], skills: ["nest-systems"]
  },
  {
    group: "Design", id: "feedback", title: "Feedback systems", guide: "feedback",
    description: "Pair an author with a reviewer. Revise an answer across nested teams and trace how each review changes quality and cost.",
    boundary: "Up to eight reviews under one execution policy. A final miss withholds the answer. Separate credentials do not prove independent judgment.",
    routes: [["Add feedback", "/systems?feedback=1"], ["Choose teams", "/systems?library=1&state=published"]],
    sample: "/systems?network=dispatch", next: ["cutoffs", "composition", "limits", "simulations", "answers", "fleet"],
    tools: ["get_system", "draft_system", "evaluate_system", "get_project", "get_benchmark"], skills: ["run-feedback"]
  },
  {
    group: "Design", id: "upgrades", title: "Component change impact", guide: "upgrades",
    description: "Find every indexed use of a component. Replace one nested instance, compare result access by route and review resource limits at each parent.",
    boundary: "One parent draft at a time. Each level needs human publication. Existing projects keep their versions.",
    routes: [["Choose a system", "/systems?library=1"], ["Where used", "/systems?version={version}&usages=1"], ["Change impact", "/systems?version={version}&impact=1"]],
    sample: "/systems?network=research&impact=1", next: ["composition", "limits", "simulations", "answers", "projects"],
    tools: ["get_system", "draft_system", "get_evaluation"], skills: ["nest-systems"]
  },
  {
    group: "Execution", id: "fleet", title: "Fleet dispatch", guide: "fleet",
    description: "Find eligible work by role, claim a lease, load only its direct inputs and return a measured receipt. Run multiple performers through the same queue.",
    boundary: "Workers need a current grant and a configured performer. The optional edge worker accepts only read tasks.",
    routes: [["Fleet", "/agents"], ["Capacity", "/agents?tab=capacity"], ["Connect a worker", "/settings/agents"]], sample: "/agents", next: ["turn-projects", "measurement-projects", "connections", "projects", "monitoring", "protocol"],
    tools: ["project_queue", "work_project", "get_project", "get_skill", "measure_system"], skills: ["work-a-project", "resume-after-a-disconnect", "evaluate-a-system"]
  },
  {
    group: "Execution", id: "runs", title: "Workflow runs", guide: "run",
    description: "Execute a frozen workflow one step at a time. Read the current step, report the result and follow the event journal across handoffs.",
    boundary: "An active performer supplies the work. Approvals pause execution until a person decides.",
    routes: [["All runs", "/runs"], ["Workflow history", "/systems/{workflow}/runs"], ["Run journal", "/runs/{run}"]],
    sample: "/systems/{workflow}/runs", next: ["reviews", "replay", "monitoring"],
    tools: ["start_run", "get_current_step", "complete_step", "get_run", "get_run_events", "list_runs", "cancel_run"],
    skills: ["walk-a-run", "report-a-step", "hand-off-a-run", "debug-a-failed-run", "resume-after-a-disconnect"]
  },
  {
    group: "Execution", id: "reviews", title: "Approvals and recovery", guide: "approvals",
    description: "Review pending decisions and inspect uncertain operations. Reconcile the recorded effect before releasing downstream work.",
    boundary: "Only authorized people decide, reconcile or assess outcomes. A delegated human token is still an agent.",
    routes: [["Approvals", "/approvals"], ["Project reviews", "/projects?review=1"]], sample: "/projects?review=1", next: ["projects", "runs", "outcomes"],
    tools: ["get_project", "get_run", "get_current_step"], skills: ["wait-for-approval", "recover-from-a-refusal", "review-a-run"]
  },
  {
    group: "Execution", id: "loops", title: "Standing objectives", guide: "loops",
    description: "Pin a procedure to an objective, compare revisions and authorize starts. Follow each activation to the first affected run and compare delivery by trigger.",
    boundary: "Only a human administrator can activate a proposal. A configured scheduler and continuing authorization are required for timed starts.",
    routes: [["Loops", "/agents?tab=loops"], ["Loop versions", "/loops/{loop}"], ["Activation review", "/loops/{loop}?activation={activation}"]], next: ["adoption", "replay", "schedules", "monitoring"],
    tools: ["list_loops", "get_loop", "create_loop", "propose_loop_version", "start_loop_run", "measure_loop"], skills: ["operate-a-loop"]
  },
  {
    group: "Evidence", id: "adoption", title: "Activation review", guide: "adoption",
    description: "Compare existing and proposed procedures on the same recorded starts. Inspect the decision and follow real delivery before and after activation.",
    boundary: "Rehearsal tests the recorded paths. Trigger mix and unknown outcomes limit interpretation of the follow-up.",
    routes: [["Standing objectives", "/agents?tab=loops"], ["Activation review", "/loops/{loop}?activation={activation}"]],
    next: ["loops", "replay", "monitoring"], tools: ["get_loop", "measure_loop", "replay_workflow_version", "get_replay"], skills: ["operate-a-loop"]
  },
  {
    group: "Evidence", id: "limits", title: "Route limits", guide: "route-limits",
    description: "Check every reachable path against its project budget and optional limits for reviews, leases and external actions. Inspect a conflict and export a path to Systems Pro.",
    boundary: "Static estimates use declared prices and do not reserve funds, set policy or approve work.",
    routes: [["Inspect a version", "/systems?version={version}&view=limits"], ["Choose a system", "/systems?library=1"]],
    sample: "/systems?network=research&view=limits", next: ["composition", "simulations", "fleet", "outcomes"],
    tools: ["get_system"], skills: ["check-project-limits"]
  },
  {
    group: "Evidence", id: "simulations", title: "Scheduling simulations", guide: "evaluate",
    description: "Search scheduling policies under normal, slow and outage conditions. Compare paired reliability, P95 duration and estimated spend.",
    boundary: "Held-out simulations estimate scheduler behavior. Use answer tests or human assessments to judge output quality.",
    routes: [["Evaluations", "/evaluations"]], sample: "/evaluations", next: ["agent-studies", "operating-range", "answers", "outcomes", "systems"],
    tools: ["evaluate_system", "get_evaluation", "refine_system"], skills: ["evaluate-a-system"]
  },
  {
    group: "Evidence", id: "operating-range", title: "Operating range", guide: "operating-range",
    description: "Vary the service mix on every path, locate a missed deadline in a nested component and retest a scheduling proposal under the reviewed limits.",
    boundary: "Paired synthetic trials and single-case probes. The confidence bounds assume a fixed pair of schedules and independent trials within each condition.",
    routes: [["Scheduling reports", "/evaluations"], ["Stress test", "/evaluations?report={report}&view=stress"]],
    sample: "/evaluations?example=recovery&view=stress", next: ["agent-studies", "limits", "replay", "systems", "grants"],
    tools: ["evaluate_system", "get_evaluation", "refine_system"], skills: ["stress-test-a-policy"]
  },
  {
    group: "Evidence", id: "agent-studies", title: "Agent studies", guide: "agent-studies",
    description: "Start from a goal, pinned components, a version or a report. Plan the calls, pause at a checkpoint and retest one qualified change.",
    boundary: "Up to five tool calls per invocation. A checkpoint carries no authority. Simulation and draft checks leave publication and live work separate.",
    routes: [["New study", "/evaluations?view=agent"], ["Study a report", "/evaluations?report={report}&view=agent"]],
    sample: "/evaluations?example=recovery&view=agent", next: ["study-batches", "study-tracking", "operating-range", "composition", "grants", "outcomes"],
    tools: ["design_system", "draft_system", "evaluate_system", "get_evaluation", "refine_system"], skills: ["run-a-study"]
  },
  {
    group: "Evidence", id: "study-batches", title: "Study batches", guide: "study-batches",
    description: "Test a nested system with its pinned definitions. Budget parallel work, compare target margins and continue unstarted studies.",
    boundary: "Up to 32 studies share a fixed error allowance. Each component runs separately. Installed adaptations are tested inside the assembly.",
    routes: [["Plan a batch", "/evaluations?view=batch"], ["Check an assembly", "/evaluations?report={report}&view=batch"]],
    sample: "/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10", next: ["agent-studies", "study-tracking", "operating-range", "composition", "grants", "upgrades"],
    tools: ["get_evaluation", "evaluate_system", "design_system", "draft_system", "refine_system"], skills: ["run-study-batch"]
  },
  {
    group: "Evidence", id: "study-tracking", title: "Study evidence", guide: "study-tracking",
    description: "Separate observed tool times from simulated service behavior. Recheck counts offline and compare the original assessment with a retest in MLflow.",
    boundary: "Download a numeric file for private review. Recording is opt-in. Reconstructed traces describe simulated work and cannot establish production service levels.",
    routes: [["Study a report", "/evaluations?view=agent"], ["Compare assignments", "/evaluations?view=batch"]],
    sample: "/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10", next: ["study-batches", "agent-studies", "operating-range", "outcomes"],
    tools: ["get_evaluation"], skills: ["track-study-evidence"]
  },
  {
    group: "Evidence", id: "answers", title: "Answer tests", guide: "answers",
    description: "Register reference answers, run the same inputs on one or two versions and measure consistent correctness, cost and regressions.",
    boundary: "A person can allow bounded tests for 24 hours or publish a read-only candidate. Baselines must be published. Keep answer keys out of worker context.",
    routes: [["Answer tests", "/evaluations?view=answers"]], sample: "/evaluations?view=answers", next: ["review-agreement", "systems", "feedback", "cutoffs", "fleet"],
    tools: ["register_benchmark", "launch_trials", "get_benchmark", "refine_system"], skills: ["test-system-answers"]
  },
  {
    group: "Evidence", id: "review-agreement", title: "Case families", guide: "review-agreement",
    description: "Compare two versions against private reference answers, group related cases and detect regressions hidden by repeated examples.",
    boundary: "Published baseline and authorized read-only candidate. Up to 120 projects. Families must be independent. A passing comparison requires human review.",
    routes: [["Compare case families", "/evaluations?view=answers"], ["Register cases", "/evaluations?new=test"]],
    sample: "/evaluations?view=answers", next: ["answers", "cutoffs", "outcomes", "fleet", "systems"],
    tools: ["register_benchmark", "launch_trials", "get_benchmark", "get_system"], skills: ["check-review-agreement"]
  },
  {
    group: "Evidence", id: "cutoffs", title: "Review cutoffs", guide: "review-cutoffs",
    description: "Compare release rules on recorded reviews, inspect every changed trial and retest a draft against its parent on new inputs.",
    boundary: "Only whole-number comparisons on the final, reviewed answer qualify. Unobserved rounds have bounds. A replay can suggest a draft. A person controls publication.",
    routes: [["Register a test", "/evaluations?new=test"], ["Answer tests", "/evaluations?view=answers"]],
    sample: "/systems?network=dispatch&view=cutoffs", next: ["feedback", "answers", "simulations", "graph"],
    tools: ["get_system", "register_benchmark", "launch_trials", "get_benchmark", "refine_system"], skills: ["compare-review-cutoffs"]
  },
  {
    group: "Evidence", id: "replay", title: "Observed paths and replay", guide: "replay",
    description: "Rehearse a change on recent starts, compare each case, inspect corrections and require a passing review before a person changes the active version.",
    boundary: "Paired review checks up to 32 starts. Unobserved paths, quality and capacity need independent tests.",
    routes: [["Replay a workflow", "/evaluations?view=observed"], ["Observed paths", "/systems/{workflow}/observed"]],
    next: ["workflows", "loops", "monitoring"], tools: ["get_observed_map", "replay_workflow_version", "get_replay"],
    skills: ["evaluate-a-system", "review-a-run", "operate-a-loop"]
  },
  {
    group: "Evidence", id: "priorities", title: "Schedule replay", guide: "schedule-replay",
    description: "Compare task priorities on completed projects. Check a later group separately, inspect the queue and retest a new draft.",
    boundary: "Read-only systems with interchangeable workers. Replay estimates order effects. Production savings and answer quality require separate checks.",
    routes: [["Schedule replay", "/evaluations?view=schedule"]], sample: "/evaluations?view=schedule", next: ["outcomes", "simulations", "answers"],
    tools: ["measure_system", "refine_system", "get_evaluation", "get_system"], skills: ["replay-a-schedule"]
  },
  {
    group: "Evidence", id: "outcomes", title: "Observed outcomes", guide: "outcomes",
    description: "Compare completed projects with the release forecast. Inspect review coverage, independent acceptance, retries, latency, tokens and cost by task.",
    boundary: "Closed test trials are separate. Treat missing reviews and unmetered attempts as unknown.",
    routes: [["Published versions", "/systems"], ["Project reports", "/projects"]], sample: "/systems", next: ["work-mix", "systems", "answers", "priorities", "monitoring"],
    tools: ["measure_system", "measure_loop"], skills: ["evaluate-a-system", "review-a-run"]
  },
  {
    group: "Evidence", id: "work-mix", title: "Work mix", guide: "work-mix",
    description: "Compare all starts at a common mix. Bound open work and missing groups. Find a shift that can reverse the decision.",
    boundary: "A descriptive range on fixed observations. Keep start criteria and the outcome window comparable. No causal or release decision.",
    routes: [["Work mix", "/evaluations?view=mix"]], sample: "/evaluations?view=mix", next: ["adoption", "outcomes", "operating-range", "answers"],
    tools: ["measure_loop"], skills: ["audit-work-mix"]
  },
  {
    group: "Operations", id: "work-trace", title: "Dependency traces", guide: "work-trace",
    description: "Follow a record through nested systems to its sources or dependents, find records on every route and test alternate paths without changing work.",
    boundary: "Recent authorized workspace records. A link describes recorded use or evidence. Hidden records change the analysis only. Confirm real dependencies separately.",
    routes: [["Delivery trace", "/map?view=trace&example=dispatch"], ["Workspace trace", "/map?view=trace"]],
    sample: "/map?view=trace&example=dispatch", next: ["graph", "systems", "projects", "study-history", "version-review"],
    tools: ["get_work_graph"], skills: ["trace-dependencies"]
  },
  {
    group: "Operations", id: "graph", title: "Graph of work", guide: "graph",
    description: "Follow systems, projects, runs and evidence. Check for related work in connected apps and review task sharing receipts.",
    boundary: "Local results cover recent authorized work. An administrator can share numbered task states with Admetos. The optional Neo4j index is separate.",
    routes: [["Graph of work", "/map"], ["Task sharing", "/projects/{project}?sharing=1"]], sample: "/map", next: ["work-trace", "projects", "systems", "study-history", "monitoring"], tools: ["get_work_graph"], skills: ["trace-a-project"]
  },
  {
    group: "Evidence", id:"study-history", title:"Experiment history", guide:"study-history",
    description:"Record a comparison, repeat it against the same source and check how many reserved conditions have already been used. Follow the selected design to a saved version.",
    boundary:"A match means the computations agree. Tests on reused cases give weaker evidence of generalization. Counts cover recent studies of the same version and scenario.",
    routes:[["Standby comparison","/studio?example=standby&view=experiment"],["System library","/studio?view=library"],["Graph of work","/map"]],
    sample:"/studio?example=standby&view=scenarios",next:["study-review","graph","experiments","scenarios","studio"],
    tools:["inspect_experiment","get_work_graph","inspect_assembly"],skills:["review-experiment"]
  },
  {
    group: "Evidence", id:"study-review", title:"Independent experiment reviews", guide:"study-review",
    description:"Turn a saved experiment into parallel tasks for a review team. Check reproducibility, validation, numerical stability, resources and state changes before a person reviews the report.",
    boundary:"A matched replay can still fail its criteria. Review approval covers the report only. Changes to the model and deployment stay separate.",
    routes:[["Recorded experiment","/studio?study={experiment}"],["Experiment library","/studio?view=library"],["Review system","/systems?version={version}"]],
    sample:"/studio?example=drive&view=experiment", next:["study-history","simulations","projects","composition","graph"],
    tools:["draft_system","get_system","evaluate_system","get_work_graph"],skills:["commission-review"]
  },
  {
    group: "Operations", id: "monitoring", title: "Telemetry and traces", guide: "traces",
    description: "Follow run latency, failed paths, usage and event delivery. Compare service errors with connection holds, rehearse a fallback and set alerts for guarded commands.",
    boundary: "Recorded work is visible locally. Cross-product telemetry requires an installed app, a linked organization and event credentials.",
    routes: [["Monitoring", "/monitor"], ["Service", "/monitor?tab=service"], ["Traces", "/monitor?tab=traces"], ["Admetos and usage", "/monitor?tab=delivery"], ["Usage", "/settings/usage"]],
    sample: "/monitor?tab=service", next: ["graph", "outcomes", "connections", "governance"], tools: ["get_run_events", "measure_system"], skills: ["debug-a-failed-run", "trace-a-project"]
  },
  {
    group: "Operations", id: "schedules", title: "Schedules and webhooks", guide: "triggers",
    description: "Start workflows from UTC schedules or authenticated inbound requests. Send signed run events to a reviewed HTTPS endpoint.",
    boundary: "The editor who authorizes the trigger must keep access. Deployment needs a scheduler and signing material.",
    routes: [["Triggers", "/systems/{workflow}/triggers"]], next: ["runs", "loops", "access"], tools: ["list_runs"], skills: ["stay-inside-the-rails"]
  },
  {
    group: "Operations", id: "protocol", title: "Admetos MCP and skills", guide: "mcp",
    description: "Discover allowed tools, select a compact profile and load individual procedures as needed. Connect internal agents and external clients.",
    boundary: "The gateway prefixes names with pipes_. The direct endpoint uses bare names. Discovery profiles do not change permissions.",
    routes: [["Connect an agent", "/settings/agents"], ["Skills", "/agents?tab=skills"], ["API tokens", "/settings/tokens"]],
    sample: "/agents?tab=skills", next: ["assignments", "grants", "fleet", "builder", "access"], tools: ["get_product_map", "list_skills", "get_skill"], skills: ["walk-a-run", "work-a-project"]
  },
  {
    group: "Administration", id: "fleet-access", title: "Fleet roles", guide: "fleet-access",
    description: "Group skill requests into independent roles. Compare extra reads and descriptor bytes or isolate a smallest group that cannot fit.",
    boundary: "Local planning only. A role needs separate approval, identity and runtime checks. Up to 96 jobs and 4,096 count combinations per connected group.",
    routes: [["Plan roles", "/settings/tokens?view=fleet"], ["Check a grant", "/settings/tokens"]],
    sample: "/settings?view=fleet", next: ["assignments", "grants", "fleet", "governance"],
    tools: ["list_skills", "get_skill"], skills: ["plan-fleet-access"]
  },
  {
    group: "Administration", id: "assignments", title: "Agent assignments", guide: "assignments",
    description: "Combine skills into a restricted assignment, compare tools against a grant and check the installed MCP definitions before dispatch.",
    boundary: "The kit checks direct discovery or requested Admetos definitions. Reports are unsigned. Approvals, membership, quotas and runtime checks still apply.",
    routes: [["Plan a grant", "/settings/tokens"], ["Skills", "/agents?tab=skills"]],
    sample: "/settings?view=assignment", next: ["installation", "fleet-access", "grants", "protocol", "fleet", "governance"],
    tools: ["list_skills", "get_skill"], skills: ["check-an-assignment"]
  },
  {
    group: "Administration", id: "installation", title: "Installation coverage", guide: "installation-coverage",
    description: "Compare the release manifest with a deployment and one discovery report. Identify missing declarations across skills and platform areas.",
    boundary: "Offline comparison of public declarations and optional unsigned evidence. Live permissions, sign-in and successful calls require separate verification.",
    routes: [["Compare installations", "/map?view=product&panel=installation"], ["Agent assignments", "/settings/tokens?view=assignment"]],
    sample: "/map?view=product&panel=installation", next: ["assignments", "fleet-access", "grants", "operator", "protocol"],
    tools: [], skills: []
  },
  {
    group: "Administration", id: "grants", title: "Agent permissions", guide: "agent-permissions",
    description: "Choose a role or specific MCP tools for an agent. Compare discovery size and effective permissions. Export a plan, then issue or review a grant.",
    boundary: "The preview issues no token. Restricted grants use direct MCP only. Current membership and workspace rules still apply. Admetos mandates are managed separately.",
    routes: [["API tokens", "/settings/tokens"], ["Connect an agent", "/settings/agents"]],
    sample: "/settings?view=access", next: ["assignments", "protocol", "access", "governance", "fleet", "simulations"],
    tools: ["evaluate_system", "get_evaluation"], skills: ["evaluate-without-launch"]
  },
  {
    group: "Administration", id: "access", title: "Organization and identity", guide: "access",
    description: "Sign in through Admetos, switch organizations, manage access and check the active account and security settings.",
    boundary: "The signed organization and current membership determine access. Account migration requires proof of both identities.",
    routes: [["Account", "/settings/account"], ["Security", "/settings/security"], ["Members", "/settings/collaboration"]], next: ["governance", "protocol", "grants"], tools: [], skills: []
  },
  {
    group: "Administration", id: "governance", title: "Policies and audit", guide: "audit",
    description: "Set limits, approval rules and stop switches. Review, pause and revoke local client grants. Export filtered activity and verify a signed record offline.",
    boundary: "Permission and policy checks apply at the service boundary. Certification requires independent assessment and operational evidence.",
    routes: [["Trust", "/settings/trust"], ["Client reviews", "/settings/tokens"], ["Execution rails", "/settings/rails"], ["Workflow rails", "/systems/{workflow}/rails"], ["Audit", "/settings/audit"]],
    next: ["fleet", "reviews", "access"], tools: [], skills: ["stay-inside-the-rails"]
  },
  {
    group: "Administration", id: "workspace", title: "Workspace and plans", guide: "customize",
    description: "Set appearance, density, sidebar choices, notifications and sounds. Review billing, workspace usage and feedback.",
    boundary: "Preferences are personal to this browser and workspace. Plan changes require billing access.",
    routes: [["Settings", "/settings"], ["Preferences", "/settings/preferences"], ["Billing", "/settings/billing"], ["Feedback", "/settings/feedback"], ["Setup", "/onboarding"]],
    sample: "/settings", next: ["access", "grants", "protocol"], tools: [], skills: []
  },
  {
    group: "Administration", id: "operator", title: "Operator console", guide: "deployment",
    description: "Review support activity, product signals, deployment checks, document timeouts, retry budgets and open issues.",
    boundary: "Restricted to designated application operators. Workspace ownership alone does not grant platform support access.",
    routes: [["Support", "/admin"], ["Insights", "/admin/insights"], ["Release", "/admin/release"], ["Issues", "/admin/issues"]],
    next: ["monitoring", "governance"], tools: [], skills: []
  }
];

export function platformIndex() {
  return { product: "Fabric1", id: "pipes", schema: 1, capabilities: platform,
    tools: new Set(platform.flatMap((a) => a.tools)).size, skills: new Set(platform.flatMap((a) => a.skills)).size };
}

// Several surfaces use the same tools. Keep one default destination for direct
// lookups and list the other relevant areas as alternatives.
const primary = new Map(Object.entries({
  get_system: "systems", draft_system: "systems", evaluate_system: "simulations", get_evaluation: "simulations",
  work_project: "fleet", register_benchmark: "answers", get_benchmark: "answers", measure_system: "outcomes", refine_system: "simulations",
  get_project: "projects", get_skill: "protocol", get_current_step: "runs", get_run: "runs", get_run_events: "runs",
  list_runs: "runs", measure_loop: "loops", "design-a-workflow": "workflows", "choose-a-route": "workflows",
  replay_workflow_version: "replay", get_replay: "replay", "nest-systems": "composition",
  "compose-a-system": "systems", "work-a-project": "fleet", "evaluate-a-system": "simulations",
  "test-system-answers": "answers", "trace-a-project": "graph", "resume-after-a-disconnect": "runs",
  "walk-a-run": "runs", "debug-a-failed-run": "runs", "review-a-run": "reviews", "stay-inside-the-rails": "governance"
}));

function term(text: string) {
  const key = text.trim().toLowerCase().slice(0, 160);
  return key.startsWith("pipes_") && key.length > 6 ? key.slice(6) : key;
}

export function areaFor(text: string) {
  const key = term(text);
  const canonical = primary.get(key) ?? key;
  return platform.find((a) => a.id === canonical) ??
    platform.find((a) => a.tools.includes(key) || a.skills.includes(key) || a.title.toLowerCase() === key);
}

export function findAreas(text: string, includeDescription = false) {
  const key = term(text);
  if (!key) return platform;
  const first = areaFor(text);
  const matches = platform.filter((a) => a !== first &&
    [a.id, a.title, ...a.tools, ...a.skills, ...(includeDescription ? [a.description] : [])]
      .some((part) => part.toLowerCase().includes(key)));
  return first ? [first, ...matches] : matches;
}
