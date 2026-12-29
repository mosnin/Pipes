import { z } from "zod";
import {signalGuard} from "@/domain/cloud/signals/protocol";
import {supportedTools} from "@/domain/cloud/providers/check";
import type { McpTool, ToolContext } from "./tools";
import { authorize, catalog, reportInfo, type Report, type VersionInfo } from "@/domain/cloud/catalog";
import { areaFor, platform } from "@/domain/product/map";
import { benchmarks, batchSchema } from "@/domain/cloud/benchmarks";
import { capacitySchema, planCapacity } from "@/domain/cloud/capacity";
import { benchmarkSchema } from "@/domain/cloud/benchmark";
import { compactAgreement } from "@/domain/cloud/agreement";
import { challenge } from "@/domain/cloud/synthesis";
import { hasCapability } from "@/lib/protocol/capabilities";
import { feedbackLedger, feedbackScopes } from "@/domain/cloud/feedback-log";
import { feedbackExit, feedbackPorts } from "@/domain/cloud/feedback";
import { outline,shape,type Hierarchy } from "@/domain/cloud/hierarchy";
import type { Plan } from "@/domain/cloud/plan";
import type { Project } from "@/domain/cloud/runtime";
import { objectives } from "@/domain/cloud/evaluation";
import { VERSION_SUMMARY, PROJECT_SUMMARY, REPORT_SUMMARY } from "@/domain/cloud/kinds";
import { related } from "@/domain/cloud/connected";
import { overview, queue, recent, evidence, compareDecision } from "@/domain/cloud/overview";
import { invalid, parse, policySchema } from "@/domain/cloud/plan";
import { bindImport, portable, prepareImport } from "@/domain/cloud/exchange";
import { operateProcess, operateSchema } from "@/domain/cloud/operate";
import { usageSchema } from "@/domain/cloud/runtime";
import { inspectEnvelope } from "@/domain/cloud/envelope";
import { projects, type ProjectInfo } from "@/domain/cloud/projects";
import { neighborhood, workGraph } from "@/domain/cloud/topology";
import { inspectLineage } from "@/domain/cloud/lineage/agent";
import { RunError } from "@/domain/runs/engine";

const id = z.string().regex(/^[a-z]+_[0-9a-f]{32}$/);
const key = z.string().trim().min(1).max(160);
const limit = z.number().int().min(1).max(30).optional();
const version = z.string().regex(/^bp_[0-9a-f]{32}$/);
const scope = z.string().max(400).optional();
const connections=z.record(z.string(),z.unknown()).optional().describe("Editor + systems:read. {} checks toolkits. show access|tools|routes|steps+path|pro+path|repairs|losses|counts+lost. lose/restore lists simulate.");
const offset = z.number().int().nonnegative().max(12800).optional();
function level(plan:Plan,h:Hierarchy|undefined,path:string,at=0,length=12,project?:Project) {
  const result=outline(plan,h,path,project);
  const {children,links,local}=result;
  const until=at+length,total=Math.max(children.length,links.length,local.length);
  return {...result.scope,
    parts:children.slice(at,until).map(({path,name,version,tasks,observed,adapted,onePassMicros})=>
      ({path,name,version,tasks,adapted,...(observed?{observed}:{onePassMicros})})),
    tasksHere:local.slice(at,until),links:links.slice(at,until),
    ...(until<total ? {next:until}:{})};
}
const project = z.string().regex(/^prj_[0-9a-f]{32}$/);

function session({ ctx, repositories, workflow }: ToolContext) {
  const runtime = { repos: repositories, runs: workflow.runs, now: Date.now };
  return { ctx, repos: repositories, versions: catalog(runtime), jobs: projects(runtime), tests: benchmarks(runtime) };
}
type Session = ReturnType<typeof session>;

// Derive compact discovery schemas from the same objects that validate the wire. The compiler
// validates embedded plans, and a claim always returns just the current task and its direct inputs.
function tool<T extends z.ZodRawShape>(name: string, title: string, description: string,
  capability: McpTool["capability"], shape: T,
  run: (args: z.infer<z.ZodObject<T>>, context: Session) => Promise<unknown>): McpTool {
  const schema = z.strictObject(shape);
  const { properties, required } = z.toJSONSchema(schema, { io: "input", target: "draft-7" });
  const read = capability.endsWith(":read");
  return {
    name, title, description, capability, effect: read ? "read" : "write",
    inputSchema: { type: "object", properties: properties ?? {}, required: required ?? [], additionalProperties: false },
    ...(read ? { annotations: { readOnlyHint: true } } : {}),
    async handler(args, tc) {
      authorize(tc.ctx, read ? "workflows.view" : capability === "runs:write" ? "runs.operate" : "workflows.edit", capability);
      return run(parse(schema, args), session(tc));
    }
  };
}

function scorecard(entry: Report) {
  const { model, objective, trials, control, candidate, regressions, gains, selected, verdict, examples } = entry.report;
  const summary = (s: typeof control) => ({ passed: s.passed, lower95: s.interval.lower, pass3: s.passThree, p95Ms: s.p95Ms, perSuccessMicros: s.perSuccessMicros, ...(s.freshness?{freshness:s.freshness}:{}) });
  return { id: entry.id, version: entry.version, model, objective, trials, control: summary(control), candidate: summary(candidate),
    ...(entry.report.byPath ? { paths: entry.report.byPath.length,
      held: entry.report.byPath.filter((p) => !p.control.meets).map((p) => p.number),
      candidateHeld: entry.report.byPath.filter((p) => !p.candidate.meets || p.regressions).map((p) => p.number) } : {}),
    selected, gains, regressions, verdict, examples: examples.slice(0, 2) };
}

function progress(p: ProjectInfo) {
  const { id, version, rev, name, state, reason, ready, reviews, uncertain, active, spent, reserved, completed, total, deadline } = p;
  return { id, name, version, rev, state, reason, completed, ...(p.skipped ? { skipped: p.skipped } : {}), total, active, ready, reviews, uncertain, spent, reserved, deadline };
}

export const CLOUD_TOOLS: McpTool[] = [
  tool("get_product_map", "Discover Fabric1 capabilities", "List capability IDs, or give area for permitted direct tool names, skills, next steps and required decisions. The Admetos gateway adds pipes_ to tool names.",
    "systems:read", { area: z.string().trim().min(1).max(60).optional() }, async ({ area }, { ctx }) => {
      if (!area) return { areas: Object.fromEntries(platform.map((item) => [item.id, item.title])) };
      const entry = areaFor(area);
      if (!entry) invalid("Use an area ID from get_product_map.");
      const { discover } = await import("./discovery");
      const allowed = new Set(discover(ctx).map((t) => t.name));
      return { area: entry.id, purpose: entry.description, boundary: entry.boundary,
        tools: entry.tools.filter((name) => allowed.has(name)), skills: entry.skills, next: entry.next,
        guide: "https://docs.admetos.si/pipes/" + entry.guide };
    }),
  tool("list_systems", "List systems", "Recent reusable system versions and release states. Use get_system for a plan.",
    "systems:read", { limit, state: z.enum(["draft", "testing", "published", "retired"]).optional() },
    async ({ limit = 10, state }, { ctx, repos }) => {
      const rows = await recent<VersionInfo>(repos, ctx, VERSION_SUMMARY, state ? 150 : limit + 1);
      const matching = rows.filter((r) => !state || r.data.state === state);
      return { items: matching.slice(0, limit).map(({ data: v }) => ({ version: v.id, name: v.name, tasks: v.count, state: v.state })),
        more: matching.length > limit || rows.length === 150 };
    }),
  tool("get_system", "Read a system", "Read a plan. scope reads one level. usages finds parents. impact previews replacement. feedback lists answer ports or their entries. Page with offset and limit.",
    "systems:read", { version, connections, scope,offset,limit,
      pool:z.record(z.string(),z.unknown()).optional().describe("Shared capacity. {} lists inputs. Use {input,show?,point?}. compare tests timing. groups lists coordinated versions."),
      feedback:z.string().max(48).optional().describe("Empty for compatible exits or give an exit to find entries."), usages: z.boolean().optional(), impact: z.record(z.string(),z.unknown()).optional().describe("{path,replacement}"),
      envelope:z.record(z.string(),z.unknown()).optional().describe("Check every path. {budgetMicros?,leases?,reviews?,actions?,path?,pro?:initial|reserve}"), full: z.boolean().optional(), portable: z.boolean().optional(), operate: operateSchema.optional() },
    async ({ version, connections, scope,offset,limit,feedback,usages,impact,envelope,pool,full, portable: transfer, operate }, { ctx, repos, versions }) => {
      if(connections){
        if([scope,feedback,usages,impact,envelope,pool,full,transfer,operate].some(x=>x!==undefined))invalid("Use connections on its own.");
        const v=await versions.version(ctx,version);
        const {inspectConnections}=await import("@/lib/admetos/inspection");
        return inspectConnections(ctx,repos,{version,plan:v.plan,hierarchy:v.hierarchy},connections,offset,limit);
      }
      if(pool){
        if([scope,feedback,usages,impact,envelope,full,transfer,operate].some(x=>x!==undefined))invalid("Use pool for one inspection.");
        const v=await versions.version(ctx,version);
        const {inspectPool}=await import("@/domain/cloud/reservations/agent");
        return inspectPool(v,pool,offset,limit);
      }
      if (feedback !== undefined) {
        if (scope !== undefined || envelope || full || transfer || operate || usages || impact) invalid("Choose one inspection.");
        const v=await versions.version(ctx,version);
        const ports=feedbackPorts(v.plan);
        const issue=v.state!=="published"?"Choose a published version.":ports.issue;
        if(issue) return {version,state:v.state,issue};
        if(feedback && !ports.answers.includes(feedback)) invalid("Choose one compatible exit.");
        const ids=feedback?ports.receivers[feedback]:ports.answers;
        const start=offset??0, end=start+(limit??6);
        const items=ids.slice(start,end).map(id=>{
          const t=v.plan.tasks.find(t=>t.id===id)!;
          const inputs=ports.receivers[id];
          return {title:t.title,...(feedback?{input:id}:{output:id,entries:inputs.length,...(inputs.length===1?{input:inputs[0]}:{})})};
        });
        return {version,attempts:v.plan.policy.attempts,items,total:ids.length,...(end<ids.length?{next:end}:{})};
      }
      if (usages || impact) {
        if (scope !== undefined || envelope || full || transfer || operate || (usages && impact)) invalid("Choose one inspection.");
        const start = offset ?? 0, size = limit ?? 5;
        if (usages) {
          const rows = await versions.usages(ctx, version);
          const entries = rows.items.flatMap((r) => r.paths.map((path) => ({ parent: r.parent, state: r.state, path })));
          return { items: entries.slice(start, start + size), matches: rows.occurrences, more: start + size < rows.occurrences,
            ...(start + size < rows.occurrences ? { next: start + size } : {}),
            partial: rows.legacy || rows.more };
        }
        if (Object.hasOwn(impact!, "root")) invalid("Use version for the root.");
        const result = await versions.impact(ctx, { root: version, ...impact }, start, size);
        const { origin: { previous, ...origin }, access, stages, forecast, cases, total, more } = result;
        return { origin, ...(previous ? { earlier: previous.length } : {}), ...(more ? { next: start + cases.length } : {}), uses: result.uses.length, exposure: access.total, modified: access.modified.length,
          ...(result.connections.length?{changedTools:result.connections.slice(start,start+size),
            ...(start+size<result.connections.length?{nextTools:start+size}:{})}:{}),
          approvalsRemoved: result.removedApprovals.length, actionsAdded: result.addedActions.length, pinsChanged: result.workflows.length,
          steps: stages.map((s) => ({ parent: s.version, slot: s.instance, tasks: s.after.tasks, reserve: s.after.reserve,
            budget: s.after.budget, funded: s.after.funded, routes: s.after.routes })), forecast, cases, total, more };
      }
      const v = await versions.version(ctx, version);
      if(envelope!==undefined) {
        if(scope!==undefined || offset!==undefined || limit!==undefined || operate || transfer || full) invalid("Use envelope on its own.");
        return inspectEnvelope(v.plan,v.hierarchy,v.id,envelope);
      }
      if(scope!==undefined) {
        if(operate || transfer || full) invalid("Use scope on its own.");
        return level(v.plan,v.hierarchy,scope,offset,limit);
      }
      if(offset!==undefined || limit!==undefined) invalid("Pagination requires a system scope.");
      if (operate && (transfer || full)) invalid("Choose one system representation.");
      if (operate) return operateProcess(v, operate);
      if (transfer) return portable(v.plan);
      const evaluations = await recent<ReturnType<typeof reportInfo>>(repos, ctx, REPORT_SUMMARY, 5, version);
      return { version, name: v.plan.name, state: v.state, ...(v.testing ? { testing: v.testing } : {}), goal: v.plan.goal, parent: v.parent, ...(v.stress?{stress:v.stress}:{}), pins: v.pins, sources: v.sources, ...(v.placement ? { placement: { source: v.placement.source, expected: v.placement.expected, status: v.placement.status,
          price: v.placement.price, sites: v.placement.sites, ...(full ? { spec: v.placement.spec } : {}) } } : {}), ...(v.upgrade ? { upgrade: v.upgrade } : {}), ...(v.turns?{turns:v.turns}:{}), ...(v.measuring?{measuring:v.measuring,...(full?{measurementSpec:v.measurementSpec}:{})}:{}), ...(v.reviewing ? { reviewing:v.reviewing } : {}), voting: v.voting, threshold: v.threshold, cutoff: v.cutoff, ...(v.hierarchy ? {structure:shape(v.hierarchy)}:{}), ...(v.hierarchy?.feedback ? {feedback:v.hierarchy.feedback, output:feedbackExit(v.hierarchy.feedback)} : {}), ...(full ? { study: v.study, wiring:v.hierarchy?.wiring } : {}), policy: v.plan.policy,
        tasks: full ? v.plan.tasks : v.plan.tasks.map(({ id, title, kind, needs, role, routes, voteLimit, rule, when, merge, guard, duties, waitOnly }) => ({ id, title, kind, needs, role, routes, voteLimit, rule, when, merge, guard, duties, waitOnly })),
        evaluations: evaluations.map(({ data: e }) => ({ id: e.id, lower95: e.lower, verdict: e.verdict })) };
    }),
  tool("design_system", "Design and test a system", "Build a draft with review steps from a goal and independent checks. Optionally reuse published systems in order, then workflows. Screen graph structures and confirm on separate scenarios. Never launches or publishes.",
    "systems:design", challenge.shape, async (spec, { ctx, versions }) => {
      const { version, evaluation, study } = await versions.design(ctx, spec);
      return { version: version.id, state: version.state, tasks: version.count, report: evaluation.id,
        lower95: evaluation.lower, selectedWidth: study.selected, structures: study.candidates.length, warnings: study.warnings };
    }),
  tool("draft_system", "Draft a system", "Draft from goal and steps, tasks, source or wiring. Or use one of feedback, experiment, measurements, placement, pool, turns, signals, timed, upgrade. Only a person can publish.",
    "systems:design", {
      feedback: z.record(z.string(), z.unknown()).optional().describe("{build,review,accept,rounds,separate?}. Each team {version,input,output}. Provide name and goal."),
      placement: z.record(z.string(), z.unknown()).optional().describe("{source,spec?,expected} from inspect_assembly placement"),
      upgrade: z.record(z.string(), z.unknown()).optional().describe("{root,path,replacement,review} from get_system impact"),
      pool:z.record(z.string(),z.unknown()).optional().describe("From get_system pool show draft or coordinate"),
      turns:z.record(z.string(),z.unknown()).optional().describe("From inspect_experiment dispatch show project"),
      timed:z.record(z.string(),z.unknown()).optional().describe("{source,expected,preset|spec,rule?,clock?,strategy?} from check_transition timed"),
      signals:z.record(z.string(),z.unknown()).optional().describe("{source,expected,inspect,hold} from a saved recourse summary"),
      measurements:z.record(z.string(),z.unknown()).optional().describe("{source,expected,spec?,study?} from plan_measurements"),
      experiment: z.string().regex(/^sx_[a-f0-9]{32}$/).optional(),
      name: z.string().min(1).max(100).optional(), goal: z.string().min(1).max(1200).optional(), steps: z.string().max(24000).optional(),
      tasks: z.array(z.looseObject({ id: key, title: z.string().min(1).max(120) })).max(128).optional(),
      policy: policySchema.partial().optional(), parent: version.optional(),
      wiring: z.record(z.string(),z.unknown()).optional().describe("{parts:[{id,version,label?}],links:[{from,to,mode?:results|wait,send?,receive?}]}"),
      source: z.looseObject({}).optional(), includeText: z.boolean().optional(), assist: z.boolean().optional(), bindings: z.record(z.string(), key).optional()
    }, async ({ timed, signals, pool, turns, feedback, placement, upgrade, measurements, experiment, name, goal, steps, tasks, policy, parent, wiring, source, includeText, assist, bindings }, { ctx, versions }) => {
      if(timed){
        if([signals,pool,turns,feedback,placement,upgrade,measurements,experiment,name,goal,steps,tasks,parent,wiring,source,includeText,assist,bindings].some(v=>v!==undefined))
          invalid("Use timed on its own with an optional policy.");
        const v=await versions.timed(ctx,timed,policy);
        const gate=v.plan.tasks.find(t=>t.timed?.kind==="review"&&t.timed.program)!;
        if(gate.timed?.kind!=="review"||!gate.timed.program)return invalid("Missing final review.");
        const p=gate.timed.program;
        return {version:v.id,state:v.state,tasks:v.plan.tasks.length,review:gate.id,rounds:p.stages.length,
          expected:p.request.expected,strategy:p.request.strategy,external_action_authorized:false};
      }
      if(signals){
        if([pool,turns,feedback,placement,upgrade,measurements,experiment,name,goal,steps,tasks,parent,wiring,source,includeText,assist,bindings].some(v=>v!==undefined))
          invalid("Use signals on its own with an optional policy.");
        const v=await versions.signals(ctx,signals,policy);
        const review=v.plan.tasks.find(t=>t.signal?.kind==="review")!;
        return {version:v.id,state:v.state,tasks:v.plan.tasks.length,review:review.id,signals,external_action_authorized:false};
      }
      if(pool){
        if([turns,feedback,placement,upgrade,measurements,experiment,name,goal,steps,tasks,policy,parent,wiring,source,includeText,assist,bindings].some(t=>t!==undefined))
          invalid("Use the shared capacity proposal alone.");
        if(Object.hasOwn(pool,"timing")){
          const v=await versions.coordinate(ctx,pool);
          const {brief,groupOf}=await import("@/domain/cloud/coordinated/agent");
          return {version:v.id,state:v.state,parent:v.parent,tasks:v.plan.tasks.length,...brief(groupOf(v.plan))};
        }
        const v=await versions.reserve(ctx,pool);
        const {orders,peak,end}=v.pool!.calendar;
        return {version:v.id,state:v.state,parent:v.parent,tasks:v.plan.tasks.length,orders,peak,end};
      }
      if(turns) {
        if([feedback,placement,upgrade,measurements,experiment,name,goal,steps,tasks,parent,wiring,source,includeText,assist,bindings].some(t=>t!==undefined))
          invalid("Use turns alone with an optional policy.");
        const v=await versions.turns(ctx,turns,policy);
        return {version:v.id,state:v.state,tasks:v.plan.tasks.length,turns:v.turns,output:"transcript"};
      }
      if (feedback) {
        if (!name || !goal || [placement, upgrade, measurements, experiment, steps, tasks, wiring, source, includeText, assist, bindings].some(v => v !== undefined))
          invalid("Use feedback with a name, goal and optional policy and parent.");
        const v = await versions.feedback(ctx, { name, goal, feedback, policy }, parent);
        const recipe = v.hierarchy!.feedback!;
        return { version:v.id, state:v.state, tasks:v.plan.tasks.length, output:feedbackExit(recipe), rounds:recipe.rounds, separate:recipe.separate };
      }
      if (placement) {
        if ([upgrade, measurements, experiment, name, goal, steps, tasks, parent, wiring, source, includeText, assist, bindings].some((v) => v !== undefined))
          invalid("Use placement with an optional policy.");
        const v = await versions.placement(ctx, placement, policy);
        return { version: v.id, state: v.state, tasks: v.plan.tasks.length, expected: v.placement?.expected };
      }
      if (upgrade) {
        if ([measurements, experiment, name, goal, steps, tasks, policy, parent, wiring, source, includeText, assist, bindings].some((v) => v !== undefined))
          invalid("Supply the upgrade on its own.");
        const result = await versions.upgrade(ctx, upgrade);
        return { version: result.version.id, parent: result.version.parent, state: result.version.state,
          report: result.evaluation.id, lower: result.evaluation.lower, heldPaths: result.evaluation.heldPaths };
      }
      if (measurements) {
        if([experiment,name,goal,steps,tasks,parent,wiring,source,includeText,assist,bindings].some(arg=>arg!==undefined))
          invalid("Use measurements alone with an optional policy.");
        const v=await versions.measurements(ctx,measurements,policy);
        return {version:v.id,state:v.state,tasks:v.plan.tasks.length,measuring:v.measuring};
      }
      if (experiment) {
        if ([name, goal, steps, tasks, parent, wiring, source, includeText, assist, bindings].some(arg => arg !== undefined))
          invalid("Use experiment on its own with an optional policy.");
        const v = await versions.commission(ctx, experiment, policy);
        return { version:v.id, state:v.state, tasks:v.plan.tasks.length, reviewing:v.reviewing };
      }
      if (!name || !goal) invalid("Provide a name and goal.");
      if(wiring) {
        if(steps!==undefined || tasks || source || includeText!==undefined || assist!==undefined || bindings)
          invalid("Use wiring on its own with a name, goal and optional policy and parent.");
        const v=await versions.combine(ctx,{name,goal,wiring,policy},parent);
        return {version:v.id,state:v.state,tasks:v.plan.tasks.length,pins:v.pins,structure:shape(v.hierarchy)};
      }
      if (source) {
        if (steps !== undefined || tasks) invalid("Use source on its own.");
        const prepared = prepareImport(source, includeText, assist);
        const plan = bindImport(prepared, bindings ?? {});
        const v = await versions.draft(ctx, { parent, plan: { ...plan, name, goal, policy: { ...plan.policy, ...policy } } });
        return { version: v.id, state: v.state, tasks: v.plan.tasks.length, pins: v.pins, source: prepared.source, notes: prepared.notes };
      }
      if (includeText !== undefined || assist !== undefined || bindings !== undefined) invalid("Use import settings only with source.");
      if (steps !== undefined && tasks) invalid("Provide either steps or tasks.");
      const v = await versions.draft(ctx, { parent, ...(tasks ? { plan: { name, goal, policy, tasks } } : { brief: { name, goal, policy, steps } }) });
      return { version: v.id, state: v.state, tasks: v.plan.tasks.length, pins: v.pins };
    }),
  tool("evaluate_system", "Simulate a system", "Compare scheduling policies on held-out simulations. Returns modeled reliability, latency and cost. No project is launched.",
    "systems:design", { version, trials: z.number().int().min(24).max(512).optional(), seed: z.number().int().nonnegative().max(4294967295).optional(),
      objective: z.enum(objectives).optional(), rounds: z.number().int().min(1).max(16).optional() },
    async ({ version, ...options }, { ctx, versions }) => scorecard(await versions.evaluateVersion(ctx, version, options))),
  tool("get_evaluation", "Read an evaluation", "Read paired simulation evidence. Set full for search history and all retained counterexamples.",
    "systems:read", { report: id, full: z.boolean().optional(),
      stress: z.looseObject({comparisons:z.number().int().min(2).max(64).optional(),counts:z.literal(true).optional()}).optional().describe("{counts?,mix?,shift?,show?:paths|region|batch} or {path,incident?,offset?}. Normal/slow/outage % 70/20/10 ±15. Offset 0 traces one case.") },
    async ({ report, full, stress }, { ctx, versions }) => {
      const result = await versions.report(ctx, report);
      if(stress!==undefined){
        if(full)invalid("Choose paired evidence or a stress test.");
        const source=await versions.version(ctx,result.version);
        if(stress.show==="batch")return (await import("@/domain/cloud/stress/assignment")).assignedBatch(
          source,result,stress,id=>versions.version(ctx,id));
        return (await import("@/domain/cloud/stress/server")).inspectStress(source,result,stress);
      }
      return full ? result : scorecard(result);
    }),
  tool("measure_system", "Measure observed outcomes", "Outcomes on 150 closed projects. Choose replay for schedules, shadow for 10 parent decisions, or capacity for a fleet forecast. Use systems:read and runs:read. No dispatch.",
    "runs:read", { version, limit, replay: z.boolean().optional(), shadow: z.boolean().optional(), capacity: capacitySchema.optional() },
    async ({ version, limit, replay, shadow, capacity }, { ctx, repos, versions }) => {
      if ([shadow, replay, capacity].filter(Boolean).length > 1) invalid("Choose one comparison.");
      if (capacity) {
        const v = await versions.version(ctx, version);
        const { roles, designs: _options, inputs: _request, ...summary } = planCapacity(v.plan, capacity);
        return { version, ...summary, allocation: roles.map((r) => [r.kind, r.role, r.size]),
          waits: roles.filter((r) => r.waitMs).sort((a, b) => b.waitMs - a.waitMs).slice(0, limit ?? 5)
            .map((r) => ({ role: r.role, kind: r.kind, meanWaitMs: Math.round(r.waitMs / r.count), peak: r.peak })) };
      }
      if (shadow) {
        const { exceptions, ...facts } = await compareDecision(repos, ctx, version);
        return { ...facts, exceptions: exceptions.slice(0, limit ?? 5) };
      }
      if (replay) {
        const { test, ...study } = await versions.learning(ctx, version);
        if (!test) return study;
        const { weights, holdout, fit, rule } = test;
        return { ...study, rule, train: fit.n, holdout, weights: weights.slice(0, limit ?? 5) };
      }
      const { tasks, paths, ...summary } = await evidence(repos, ctx, version);
      const observed = paths?.filter((p) => p.seen).sort((a, b) => b.unsafe - a.unsafe ||
        (b.seen - b.completed) - (a.seen - a.completed) || b.seen - a.seen);
      return { ...summary, ...(observed ? { pathCount: paths!.length, pathsSeen: observed.length, paths: observed.slice(0, limit ?? 5) } : {}), taskCount: tasks.length, tasks: tasks.slice(0, limit ?? 5) };
    }),
  tool("register_benchmark", "Register an answer test", "Freeze inputs and private answers on a published or test-only system. Optional baseline, thresholds, cutoffs or agreement with a private case family on each row. Reuse key. No dispatch. 120 trials max.",
    "systems:write", { key, ...benchmarkSchema.shape }, async ({ key, ...spec }, { ctx, tests }) => tests.register(ctx, spec, key)),
  tool("launch_trials", "Launch answer trials", "Start 1–4 read-only test projects by zero-based slot. Reuse the range on retry. Confirm the ceiling for the entire test in micro-USD. Needs systems:read and runs:write.",
    "runs:write", batchSchema.shape, async (batch, { ctx, tests }) => tests.launch(ctx, batch)),
  tool("get_benchmark", "Read answer tests", "List tests or give benchmark for progress, all-repeat accuracy and changes. Full includes slots. Use split=summary for a compact family decision or a named split for details. cutoff pages [slot,round,result]. No answers. Needs systems:read and runs:read.",
    "runs:read", { benchmark: id.optional(), full: z.boolean().optional(), split:z.enum(["summary","all","development","holdout"]).optional(), cutoff: z.number().int().optional(), offset, limit },
    async ({ benchmark, full, split, cutoff, offset, limit }, { ctx, tests }) => {
      if(split&&(!benchmark||full||cutoff!==undefined||offset!==undefined||limit!==undefined))
        invalid("Give only benchmark and split for family agreement.");
      if ((cutoff !== undefined && (!benchmark || full)) || (offset !== undefined && cutoff === undefined))
        invalid("Use cutoff with a benchmark, optional offset and limit. Omit full.");
      if (!benchmark) return { items: (await tests.list(ctx, limit ?? 5)).map(({ id, name, version, cases, trials }) => ({ id, name, version, cases, trials })) };
      const result = await tests.result(ctx, benchmark);
      if (full) return result;
      const { trials, cutoffs, agreement, ...summary } = result;
      if(split){
        if(!agreement)invalid("Choose a complete paired test registered for family agreement.");
        if(split==="summary")return compactAgreement(agreement);
        return {benchmark,split,method:agreement.method,reason:agreement.reason,minimum:agreement.minimum,
          reference:agreement.reference,review:agreement.review,report:agreement[split]};
      }
      if (cutoff !== undefined) {
        const row = cutoffs?.points.find(p => p.value === cutoff);
        if (!row) invalid("Choose a cutoff from a completed comparison.");
        const { differences, ...point } = row;
        const start = offset ?? 0, end = start + (limit ?? 10);
        return { benchmark, ...point, differences: differences.slice(start,end), next: end < differences.length ? end : null };
      }
      const compact = cutoffs ? { ...cutoffs, points: cutoffs.points.map(p =>
        [p.value,p.correct,p.possible,p.unknown,p.costMicros,p.upperMicros]),
        columns: ["value","correct","possible","unknown","costMicros","upperMicros"] } : undefined;
      return { ...summary, ...(agreement ? {agreement:compactAgreement(agreement)}:{}), ...(compact ? { cutoffs: compact } : {}), next: trials.find((t) => !t.project)?.slot ?? null };
    }),
  tool("refine_system", "Confirm a candidate", "Draft and retest from one report, version plus replay snapshot, or a benchmark with voting.origin, threshold.origin or cutoffs.origin. Replay needs runs:read and systems:read. Human release.",
    "systems:design", { report: id.optional(), benchmark: id.optional(), version: version.optional(), snapshot: z.string().regex(/^[0-9a-f]{64}$/).optional(),
      stress: z.looseObject({comparisons:z.number().int().min(2).max(64).optional()}).optional().describe("Use the proposal from get_evaluation stress with report.") },
    async ({ report, version, snapshot, benchmark, stress }, { ctx, versions, tests }) => {
      if(stress!==undefined && !report)invalid("Stress checks require a report.");
      if (benchmark ? report || version || snapshot : report ? version || snapshot : !version || !snapshot) {
        invalid("Send a benchmark, a report or a version and snapshot together.");
      }
      const result = benchmark ? await tests.proposeDecision(ctx, benchmark) :
        report ? await versions.refine(ctx, report,stress) : await versions.reprioritize(ctx, version!, snapshot!);
      return { version: result.version.id, state: result.version.state, evaluation: result.evaluation };
    }),
  tool("list_projects", "List projects", "Recent projects with counts. Use project_queue to dispatch work.",
    "runs:read", { limit }, async ({ limit = 10 }, { ctx, repos }) => {
      const projects = await recent<ProjectInfo>(repos, ctx, PROJECT_SUMMARY, limit + 1);
      return { items: projects.slice(0, limit).map(({ data: p }) => ({ id: p.id, name: p.name, state: p.state, completed: p.completed, total: p.total })), more: projects.length > limit };
    }),
  tool("launch_project", "Launch a project", "Start one project from a published version. Reuse the same key and input on retries.",
    "runs:write", { version, key, input: z.string().max(16384).optional() },
    async ({ version, input, key }, { ctx, jobs }) => progress(await jobs.start(ctx, version, input ?? "", key))),
  tool("get_project", "Read project status", "Use taskId for one result, scope for totals, turns, signals or timed with a task ID for the ledger, pool for demand or feedback for rounds (empty path for root).",
    "runs:read", { project, connections,taskId: key.optional(),turns:key.optional(),signals:key.optional(),timed:key.optional(),pool:z.enum(["slots","cells","waves"]).optional(),scope,feedback:scope,offset,limit }, async ({ project, connections, taskId,turns,signals,timed,scope,feedback,pool,offset,limit }, { ctx, jobs,repos }) => {
      const detail = await jobs.detail(ctx, project);
      if(timed!==undefined){
        authorize(ctx);
        if([connections,scope,feedback,pool,taskId,turns,signals].some(x=>x!==undefined))invalid("Use timed with one handoff assignment.");
        const {timedPage}=await import("@/domain/cloud/timed/ledger");
        return timedPage(detail.plan,detail.project,timed,offset,limit);
      }
      if(signals!==undefined){
        authorize(ctx);
        if([connections,scope,feedback,pool,taskId,turns].some(x=>x!==undefined))invalid("Use signals with one assignment.");
        const {roundPage}=await import("@/domain/cloud/signals/agent");
        return roundPage(detail.plan,detail.project,signals,offset,limit);
      }
      if(connections){
        if([scope,feedback,pool,taskId,turns].some(x=>x!==undefined))invalid("Use connections on its own.");
        const {inspectConnections}=await import("@/lib/admetos/inspection");
        return inspectConnections(ctx,repos,{...detail,version:detail.project.version},connections,offset,limit);
      }
      if(pool){
        authorize(ctx);
        if(pool==="waves"){
          if([taskId,turns,feedback].some(v=>v!==undefined))invalid("Use waves alone or with a group entry as scope.");
          const {progress}=await import("@/domain/cloud/coordinated/agent");
          return progress(detail.plan,detail.project,scope,offset??0,limit??6);
        }
        if([taskId,turns,scope,feedback].some(v=>v!==undefined))invalid("Use pool separately.");
        if(!detail.pool)invalid("This project has no shared reservation.");
        const {readPool}=await import("@/domain/cloud/reservations/measure");
        const {page}=await import("@/domain/cloud/reservations/agent");
        const {slots,entries,...summary}=readPool(detail.plan,detail.project,detail.pool);
        const selection=pool==="slots"?page(slots,offset??0,limit??6):page(entries,offset??0,limit??6);
        return {...summary,...selection};
      }
      if(turns!==undefined){
        authorize(ctx);
        if([taskId,scope,feedback].some(v=>v!==undefined)) invalid("Use turns with one task in the sequence.");
        const task=detail.plan.tasks.find(t=>t.id===turns);
        const {turnPage}=await import("@/domain/cloud/turn-log");
        const page=task&&turnPage(detail.project,detail.plan,task,offset,limit);
        return page??invalid("Use the ID of a turn, its review or its output.");
      }
      if (feedback !== undefined) {
        authorize(ctx);
        if (taskId || [scope,offset,limit].some(v => v !== undefined)) invalid("Use feedback on its own with a project.");
        return feedbackLedger(detail.hierarchy,detail.project,feedback);
      }
      if(scope!==undefined) {
        authorize(ctx);
        if(taskId) invalid("Choose a scope or one task.");
        return level(detail.plan,detail.hierarchy,scope,offset,limit,detail.project);
      }
      if(offset!==undefined || limit!==undefined) invalid("Pagination requires a project scope.");
      if (taskId) {
        if (!Object.hasOwn(detail.project.work, taskId)) throw new RunError("not_found", "Task not found.");
        const { phase, attempt, until, runId, result, charged, route, joinedFrom, connection,begunAt } = detail.project.work[taskId];
        if(detail.plan.tasks.some(t=>t.id===taskId&&(t.signal||t.timed)))authorize(ctx);
        const votes = detail.project.work[taskId].votes;
        return { project, taskId, phase, attempt, until, runId, result, charged, route, ...(connection?{connection,begunAt}:{}), ...(joinedFrom ? {joinedFrom} : {}), ...(votes ? { votesReceived: votes.length } : {}) };
      }
      const children = Object.values(detail.project.work).flatMap((w) => w.phase === "waiting" && w.runId ? [w.runId] : []);
      const rounds = ctx.actorType !== "agent" || hasCapability(ctx.capabilities, "systems:read") ? feedbackScopes(detail.hierarchy).map(s => s.path) : [];
      return { ...progress(detail.info), ...(rounds.length ? {feedbackPaths:rounds}:{}), ...(detail.placement ? { placement: detail.placement } : {}), ...(detail.turns?{turns:detail.turns}:{}), ...(detail.measuring ? {measuring:detail.measuring}:{}), ...(detail.reviewing ? { reviewing:detail.reviewing } : {}), children };
    }),
  tool("project_queue", "Find available work", "Find work and due syncs. Match role, readOnly, toolkits and turn, signal, timed or measurement on claim. List supported toolkits for connected work. Keep filters on cursor.",
    "runs:read", { role: z.string().max(48).optional(), toolkits:supportedTools.optional(),readOnly: z.boolean().optional(), measurement:z.boolean().optional(), turn:z.boolean().optional(), signal:z.boolean().optional(), timed:z.boolean().optional(), limit, cursor:z.string().min(1).max(4096).optional() }, async ({ role, limit, readOnly, measurement, cursor, turn, signal, timed, toolkits }, { ctx, repos }) => {
      const q = await queue(repos, ctx, Date.now(), role, limit, readOnly, measurement, cursor, turn,toolkits??[],signal,timed);
      return { ...q, ready: q.ready.map(({ id, roles, rev }) => ({ id, roles, rev })) };
    }),
  tool("work_project", "Work on a project", "Claim, renew, report or sync. Retry with same key. On reservation, begin with taskId + attempt and new key. Act only on fresh work. Report taskId, attempt, success, result, costMicros, route only for work.routes. Measurement uses collect-measurements. Turn returns JSON ticket, lane, evidence. Signal uses confirm-signal-round. Timed uses observe-a-handoff.",
    "runs:write", { project, key, toolkits:supportedTools.optional(),op: z.enum(["claim", "begin", "renew", "report", "sync"]), taskId: key.optional(), role: key.optional(), measurement:z.boolean().optional(), turn:z.boolean().optional(), signal:z.boolean().optional(),signalGuard:signalGuard.optional(),timed:z.boolean().optional(),timedGuard:z.record(z.string(),z.unknown()).optional().describe("{version,expected,cap,review?,attempt?,before?}"),
      attempt: z.number().int().positive().optional(), readOnly: z.boolean().optional(), leaseSeconds: z.number().int().min(15).max(900).optional(), success: z.boolean().optional(),
      result: z.string().max(2048).optional(), route: z.string().max(48).optional(), costMicros: z.number().int().nonnegative().optional(), usage: usageSchema.optional() },
    async ({ project, key, ...command }, { ctx, jobs }) => jobs.execute(ctx, project, command, key)),
  tool("get_work_graph", "Explore connected work", "Read recent work by kind:id. Use depth 1 or 2, admetos for shared app links, or trace for sources and downstream dependencies. Needs runs:read and systems:read.",
    "runs:read", { focus: key, depth: z.union([z.literal(1), z.literal(2)]).optional(), limit, admetos: z.boolean().optional(),
      trace: z.record(z.string(),z.unknown()).optional().describe("Start {} or direction origins. Send expected for show list|path|losses, target, omit, rank, offset. See trace-dependencies.")
    }, async ({ focus, depth, limit, admetos, trace }, { ctx, repos }) => {
      const summary = await overview(repos, ctx);
      const graph = workGraph(summary);
      if (trace) {
        if (depth !== undefined || admetos !== undefined) throw new RunError("bad_request", "Use trace separately from depth or Admetos lookup.");
        return inspectLineage(summary, graph, focus, trace, limit);
      }
      const result = neighborhood(graph, focus, depth, limit);
      if (!result) throw new RunError("not_found", "Object not in the current graph window.");
      const organization = admetos ? await related(ctx, result.nodes[0], depth, limit) : undefined;
      return { ...result, ...(summary.studio?.more ? { partialHistory:true } : {}), ...(organization ? { admetos: organization } : {}),
        nodes: result.nodes.map(({ key, title, state, evidence, study }) => ({ key, title, state,
          ...(key===focus && evidence ? {evidence}:{}), ...(key===focus && study ? {trials:study.trials,coverage:study.coverage}: {}) })) };
    })
];
