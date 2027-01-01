import { plants,incoming } from "./plants";
import { checkedJson } from "@/domain/cloud/rule";
import { canReviewSignals, spec as signalSpec,groups as signalGroups } from "@/domain/cloud/signals/protocol";
import { sourceSpec as timedSpec,canReviewTimed,groups as timedGroups } from "@/domain/cloud/timed/protocol";
import { canReviewTurns } from "@/domain/cloud/turns";
import type { Session } from "@/components/studio/library";
import { canonicalJson } from "@/domain/runs/version";
import { shadow } from "@/domain/cloud/shadow";
import { invoiceCases, invoiceChoice, invoicePlan, invoiceThresholds } from "./invoice-fixture";
import { decisionChange } from "@/domain/cloud/decision-change";
import { registerRetest } from "@/domain/cloud/stress/retest";
import { ticketChoice, tickets } from "./vote-fixture";
import { authorizeStart, testWindow, type TestRequest } from "@/domain/cloud/testing";
import { assignment, benchmarkResult, observeTrial, prepareBenchmark, retestSource, trialOf, validateBenchmark, type Benchmark, type Trial } from "@/domain/cloud/benchmark";
import type { RequestBody } from "@/components/cloud/data";
import { examplePlan, incidentSeries } from "./replay-example";
import { learn, replayCheck } from "@/domain/cloud/learning";
import { measure, outcomeOf } from "@/domain/cloud/evidence";
import { evaluate, type EvalOptions } from "@/domain/cloud/evaluation";
import type { Overview } from "@/domain/cloud/overview";
import { dispatchNetwork, dispatchReply, sampleShipment, shipmentCases } from "./dispatch-example";
import { researchNetwork } from "./research";
import { recoveryNetwork } from "./operating-mix";
import { pageChange, planChange, saveChangeSchema, verifyChange } from "@/domain/cloud/upgrade";
import { usagePage, mounts } from "@/domain/cloud/mounts";
import { feedbackSources, readRefinement, refineSystems } from "@/domain/cloud/feedback";
import { composeSystems,parseComposition,revisedHierarchy } from "@/domain/cloud/hierarchy";
import { compose } from "@/domain/cloud/synthesis";
import {deliveryNetwork,exampleTools} from "./delivery";
import {snapshot as connectionSnapshot} from "@/domain/cloud/providers/impact";
import {toolkit,type Observation} from "@/domain/cloud/providers/check";
import { examples, planOf, type PlanInput } from "@/domain/cloud/plan";
import type { ProjectEvent } from "@/domain/cloud/projects";
import { projectInfo, versionInfo, reportInfo, response, retainedPool, retainedTurns, retainedMeasurement, retainedPlacement, placementSummary, type Report, type Version } from "@/domain/cloud/records";
import { advanceClock, attachedRun, commandSchema, finalize, finishChild, startProject, transition,
  type Change, type Project, type Identity } from "@/domain/cloud/runtime";
import { sampleSystemId } from "@/lib/convex/mockData";
import type { Walk } from "@/domain/simulation/paths";
import { createWorkflow, type Simulation } from "./workflow";

const person: Identity = { id: "guest", type: "user" };
const base: PlanInput = {
  name: "Escalation review",
  goal: "Prepare a support decision with an independent policy check and a human release.",
  tasks: [
    { id: "intake", title: "Extract the request", role: "Triage", doneWhen: "The product and issue are recorded." },
    { id: "context", title: "Check account history", role: "Analyst", needs: ["intake"], instructions: "Identify previous incidents and known workarounds." },
    { id: "policy", title: "Verify support policy", role: "Reviewer", needs: ["intake"], doneWhen: "Reference the applicable support agreement." },
    { id: "reply", title: "Draft a response", role: "Writer", needs: ["context", "policy"], instructions: "Include the next step, its owner and the proposed response time." },
    { id: "signoff", title: "Approve response", role: "Support lead", needs: ["reply"], kind: "approval" }
  ]
};
const sampleOutputs = new Map([
  ["intake", "A workspace manager reported the same billing error on two invoices."],
  ["context", "The account has one resolved billing case. The earlier charge was reversed."],
  ["policy", "The support agreement calls for a response within one business day. Finance must confirm any adjustment."],
  ["reply", "We’ll review both invoices with Finance and send an update within one business day."]
]);
function lookup<T>(rows: Map<string, T>, id: string) {
  const value = rows.get(id);
  if (!value) throw new Error("This sample is no longer in this tab. Open a current record from the sidebar.");
  return value;
}
const newest = <T>(rows: Map<string, T>) => Array.from(rows.values()).reverse();
const uid = (prefix: string) => prefix + "_" + crypto.randomUUID().replaceAll("-", "");

/** Self-contained and disposable. No network transport, secrets, identities or browser storage. */
export type Seed = "support" | "research" | "empty";
export function createSample(options: { id: string; name: string; seed: Seed } = { id: "demo", name: "Sample workspace", seed: "support" }, workflow = createWorkflow(), studio?: Pick<Session, "study" | "catalog" | "check"> & Partial<Pick<Session,"find"|"save"|"archive">>) {
  const runs = new Map<string, Simulation>();
  const suites = new Map<string, Benchmark>();
  const classifiers = new Map<string, (input: string) => string>();
  let example: string | undefined;
  let incidentVersion: string | undefined;
  let invoiceExample: string | undefined;
  let invoiceVersion: string | undefined;
  let voteExample: string | undefined;
  const ticketVersions = new Set<string>();
  const replayed = new Map<string, { version: string; report: string }>();
  const versions = new Map<string, Version>();
  const reports = new Map<string, Report>();
  const projects = new Map<string, Project>();
  const log = new Map<string, ProjectEvent[]>();
  const requests = new Map<string, {operation:string;value:unknown}>();
  const summaries: Overview["runs"] = [];
  const version = (id: string) => lookup(versions, id);
  const report = (id: string) => lookup(reports, id);
  const project = (id: string) => lookup(projects, id);
  function draft(input: PlanInput, parent?: string, inherited?:Record<string,string>) {
    const plan = planOf(input);
    const pins: Record<string, string> = {};
    for (const task of plan.tasks) {
      if (task.workflowId && task.workflowId !== sampleSystemId) throw new Error("Select the workflow in this workspace.");
      if (task.workflowId) pins[task.workflowId] = inherited?.[task.workflowId] ?? workflow.pin();
    }
    const base = parent ? version(parent) : null;
    const v: Version = { ...retainedPool(base,plan,pins), ...retainedTurns(base,plan), ...retainedPlacement(base,plan),
      ...retainedMeasurement(base,plan), plan, parent, pins, rev: 0, id: uid("bp"), state: "draft", createdAt: Date.now(), createdBy: person.id };
    versions.set(v.id, v);
    return v;
  }
  function test(id: string, options: EvalOptions) {
    const entry: Report = { version: id, id: uid("ev"), createdAt: Date.now(), rev: 0, report: evaluate(version(id).plan, options) };
    reports.set(entry.id, entry);
    return entry;
  }
  function review(id: string, decision: "test" | "publish" | "retire", evaluationId?: string, request?: TestRequest) {
    const v = version(id);
    if (decision !== "retire") {
      if(feedbackSources(v.hierarchy).some(id => versions.get(id)?.state !== "published"))
        throw new Error("A feedback team is unavailable. Choose published versions and repeat the evaluation.");
      const score = evaluationId && report(evaluationId);
      if (!score || score.version !== id || !score.report.control.passed || score.report.byPath?.some((p) => !p.control.meets) || score.report.control.interval.lower < v.plan.policy.target) {
        throw new Error("Evaluate this exact version and meet the reliability target before publishing.");
      }
    }
    const at = Date.now();
    const { testing: _priorWindow, ...original } = v;
    const next: Version = { ...original, evaluationId: evaluationId ?? v.evaluationId, rev: v.rev + 1,
      state: decision === "publish" ? "published" : decision === "test" ? "testing" : "retired",
      ...(decision === "test" ? { testing: testWindow(v, request, at) } : {}), reviewedBy: person.id, reviewedAt: at };
    versions.set(id, next);
    return versionInfo(next);
  }
  function record(p: Project, actor: Identity, changes: Change[]) {
    projects.set(p.id, p);
    const event = { projectId: p.id, rev: p.rev, at: p.updatedAt, actor: actor.id, actorType: actor.type, changes, state: p.state };
    log.set(p.id, [event, ...log.get(p.id) ?? []].slice(0, 120));
  }
  // Optional synthetic values are confined to standalone sample systems.
  // A composed project can use project input for another purpose.
  function sampleValues(v:Version,text:string) {
    const result=new Map<string,number>();
    if(text.trim()&&v.plan.tasks.every(t=>t.timed)){
      const groups=timedGroups(v.plan);
      if(groups.length!==1)return result;
      const jobs=groups[0].program.stages.flatMap(s=>s.jobs);
      const values=checkedJson(text,true);
      if(!values||typeof values!=="object"||Array.isArray(values))throw Error("Use a JSON object of sample durations or leave the input blank.");
      for(const [name,ticks] of Object.entries(values)){
        const job=jobs.find(j=>j.path===name);
        if(!job)throw Error("Choose an installed setting from the handoff.");
        if(typeof ticks!=="number"||!Number.isSafeInteger(ticks)||ticks<job.min||ticks>job.max)
          throw Error("Use a whole duration between "+job.min+" and "+job.max+" for "+name+".");
        result.set(name,ticks);
      }
      return result;
    }
    if(!text.trim()||!v.plan.tasks.every(t=>t.signal))return result;
    const rounds=signalGroups(v.plan);
    if(rounds.length!==1)return result;
    const value=checkedJson(text,true);
    if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Use a JSON object of sample readings or leave the input blank.");
    for(const [key,reading] of Object.entries(value)){
      const task=rounds[0].samples.find(t=>t.signal.path===key);
      if(!task)throw new Error("Use only the signal names shown in Signals.");
      if(typeof reading!=="number"||reading<task.signal.lo||reading>task.signal.hi)
        throw new Error("Set "+key+" between "+task.signal.lo+" and "+task.signal.hi+".");
      result.set(key,reading);
    }
    return result;
  }
  function launch(id: string, input: string, trial?: Trial, at = Date.now()) {
    const v = version(id);
    sampleValues(v,input);
    const charged = authorizeStart(v, trial, at);
    const started: Change[] = [{ type: "started" }];
    const p = startProject({ id: uid("prj"), input, version: id }, { at, actor: person, plan: v.plan }, started);
    if (trial) {
      if (charged) versions.set(id, charged);
      p.trial = trial;
      p.name = v.plan.name + " / Test " + (trial.slot + 1);
    }
    record(p, person, started);
    return projectInfo(p, v.plan, at);
  }
  const connected=new Set(exampleTools);
  let installed=true;
  const setExampleInstallation=(value:boolean)=>{installed=value;};
  const observe=(version:string,at:number):Observation=>installed?
    {workspace:options.id,version,at,result:"checked",usable:[...connected]}:
    {workspace:options.id,version,at,result:"unknown",block:"denied",usable:[]};
  function setExampleTools(tools:{name:string;available:boolean}[]){
    for(const {name,available} of tools){
      toolkit.parse(name);
      if(available)connected.add(name);
      else connected.delete(name);
    }
  }
  function execute(id: string, command: unknown, actor = person, at = Date.now()) {
    const p = structuredClone(project(id));
    const plan = version(p.version).plan;
    const context = { actor, plan, at,providers:{sample:observe(p.version,at)} };
    const cmd = commandSchema.parse(command);
    const changes = advanceClock(p, context);
    finalize(p, plan, changes, at);
    const change = changes.length && p.state === "failed" ? changes.at(-1)! : transition(p, cmd, context, changes);
    if (!["idle", "busy", "sync"].includes(change.type) && !changes.includes(change)) changes.push(change);
    const task = change.type === "claimed" && plan.tasks.find((t) => t.id === change.taskId);
    if (task && task.kind === "workflow") {
      const runId = uid("sample");
      const pinned = version(p.version).pins[sampleSystemId];
      if (!pinned) throw new Error("This task needs a pinned workflow version.");
      const execution = workflow.simulate(undefined, pinned);
      runs.set(runId, execution);
      const { trace: sim, snapshot } = execution;
      const status = sim.status === "success" ? "completed" : "failed";
      attachedRun(p, task, runId);
      finishChild(p, task, plan, at, { id: runId, status });
      changes.push({ type: "child_" + status, taskId: task.id });
      summaries.unshift({ id: runId, systemId: sampleSystemId, systemName: snapshot.name, status, stepCount: sim.steps.length,
        costMicros: 0, updatedAt: new Date(at).toISOString(), durationMs: 0, startedAt: new Date(at).toISOString(),
        endedAt: new Date(at).toISOString(), startedBy: actor, rev: 1, projectId: p.id, versionId: snapshot.id, trigger: "manual" });
    }
    if (changes.length) {
      finalize(p, plan, changes, at);
      p.rev++;
      p.updatedAt = at;
      record(p, actor, changes);
    }
    return response(p, plan, change, at,false,version(p.version).hierarchy);
  }
  function team(id: string, max = 128,selected?:string) {
    let count = 0;
    const held=new Set<string>();
    for (; count < max && project(id).state === "running"; count++) {
      const p = project(id);
      const plan = version(p.version).plan;
      const info = projectInfo(p, plan, Date.now());
      const task = plan.tasks.find((t) => !held.has(t.id)&&(!selected||selected===t.id&&(t.turn||t.signal||t.timed))&&info.ready.includes(t.id) && t.effect === "read" && t.costMicros <= info.remaining);
      if (!task || info.active >= plan.policy.parallelism) break;
      const agent: Identity = { type: "agent", id: task.timed?"sample-observer-"+task.id:"sample-" + task.role +
        (task.duties?.length ? "-" + task.duties.map(d=>d.side).join("-") : "") };
      const job = execute(id, { op: "claim", taskId: task.id, ...(task.timed?{timed:true,readOnly:true}:{}), ...(task.signal?{signal:true}:{}), ...(task.turn?{turn:true}:{}), ...(task.measurement?{measurement:true}:{}) }, agent);
      if(job.change.type==="connection_hold")held.add(task.id);
      if (!job.work) continue;
      if(job.work.timed){
        const {path,ticket,unit,issued,value,earliest}=job.work.timed,attempt=job.work.attempt;
        const length=sampleValues(version(p.version),p.input).get(path)??(earliest-issued);
        const result=JSON.stringify({ticket,unit,issued,value,arrived:issued+length,evidence:"sample_"+task.id+"_"+attempt});
        execute(id,{op:"report",taskId:task.id,attempt,result,success:true,costMicros:Math.floor(task.costMicros*.6)},agent);
        continue;
      }
      if(job.work.signal) {
        const q=job.work.signal,attempt=job.work.attempt;
        const value=q.kind==="collect"?sampleValues(version(p.version),p.input).get(q.path)??(q.lo/2+q.hi/2):undefined;
        const proof=q.kind==="collect"?{value,atMs:q.issuedAt,unit:q.unit}:{key:q.key,exact:q.exact};
        const result=JSON.stringify({ticket:q.ticket,evidence:"sample_"+task.id+"_"+attempt,...proof});
        execute(id,{op:"report",taskId:task.id,attempt,result,success:true,
          costMicros:Math.floor(task.costMicros*.6)},agent);
        continue;
      }
      if(job.work.turn) {
        const {ticket,turn,owner,choices}=job.work.turn;
        // A short sample input such as A??B supplies outside requests
        // only. The dispatcher never reads a future request.
        const letter=owner!=="outside"?undefined:/^[ABCD?]{1,12}$/.test(p.input.trim())?p.input.trim()[turn-1]:
          plantVersions.has(p.version)?incoming(job.work.instance?.path,turn):undefined;
        const choice=letter && letter!=="?"?choices.find(t=>"ABCD"[t.lane]===letter):
          choices.reduce((b,t)=>t.kept>b.kept?t:b);
        const result=choice?JSON.stringify({ticket,lane:choice.lane,evidence:"sample_"+task.id+"_"+job.work.attempt}):
          "The supplied outside stream does not exist.";
        execute(id,{op:"report",taskId:task.id,attempt:job.work.attempt,result,
          success:!!choice,costMicros:Math.floor(task.costMicros*.6)},agent);
        continue;
      }
      if(task.measurement && job.work.measurement) {
        // Synthetic observation from the first surviving model only. This
        // sample action never reads evidence or contacts an instrument.
        const {ticket,unit,timeUnit,at}=job.work.measurement;
        const [,low,high]=task.measurement.bands[0];
        const trial="sample_"+task.id+"_"+job.work.attempt;
        const result=JSON.stringify({ticket,at,unit,timeUnit,trial,evidence:"sim_"+trial,value:low+(high-low)/2});
        execute(id,{op:"report",taskId:task.id,attempt:job.work.attempt,result,
          success:true,costMicros:Math.floor(task.costMicros*.6)},agent);
        continue;
      }
      if (dispatch && (dispatch.versions.includes(p.version) || isDispatch(p.version) ||
          (job.work.instance && dispatch.versions.includes(job.work.instance.version)))) {
        const reply = dispatchReply(task.role,p.input,job.work.inputs.map(r=>r.output??""));
        if (reply) {
          execute(id,{op:"report",taskId:task.id,attempt:job.work.attempt,result:reply,
            success:true,costMicros:Math.floor(task.costMicros*.6)},agent);
          continue;
        }
      }
      // Demonstration only. Never infer an outcome from the held-back answer.
      const words = new Set(p.input.toLowerCase().split(/[^a-z0-9_-]+/));
      const sample = p.trial && !task.voteLimit ? assignment(lookup(suites, p.trial.benchmark).info, p.trial.slot).repetition : job.work.attempt;
      const route = task.routes && p.version === invoiceVersion ? invoiceChoice(p.input) :
        task.routes && ticketVersions.has(p.version) ? ticketChoice(p.input, sample) :
        task.routes?.find((r) => words.has(r.toLowerCase())) ??
        task.routes?.find((r) => r === "unclear") ?? task.routes?.[0];
      const result = route ? "Sample decision / " + route : classifiers.get(p.version)?.(p.input) || (plan.name === base.name && sampleOutputs.get(task.id)) || "Simulation completed for “" + task.title + "”. No external action taken.";
      execute(id, { op: "report", taskId: task.id, attempt: job.work.attempt, result, ...(route ? { route } : {}),
        success: true, costMicros: Math.floor(task.costMicros * 0.6) }, agent);
    }
    return count;
  }
  function register(input: unknown) {
    const spec = validateBenchmark(input);
    const source = retestSource(spec, version(spec.version));
    const suite = prepareBenchmark(spec, { id: uid("bench"), source: "user", createdAt: Date.now() },
      version(spec.version), spec.baseline ? version(spec.baseline) : undefined, source ? lookup(suites, source) : undefined);
    suites.set(suite.info.id, suite);
    return suite.info;
  }
  function trials(benchmark: string, start: number, count: number, maxCostMicros: number) {
    const { info, cases } = lookup(suites, benchmark);
    if (maxCostMicros < info.maxCostMicros || count > 4 || count < 1 || start < 0 || start + count > info.trials) {
      throw new Error("Check the test range and budget.");
    }
    const items = [];
    for (let slot = start; slot < start + count; slot++) {
      const previous = newest(projects).find((p) => p.trial?.benchmark === benchmark && p.trial.slot === slot);
      const a = assignment(info, slot);
      const p = previous ?? launch(a.version, cases[a.index].input, trialOf(info, slot));
      if (!previous) team(p.id);
      items.push({ slot, project: p.id, state: project(p.id).state });
    }
    return { benchmark, items };
  }
  function exampleReplay() {
    if (incidentVersion && version(incidentVersion).state === "published") return incidentVersion;
    const v = draft(examplePlan);
    const start = Date.now();
    v.createdAt = start - 7600000;
    const grade = test(v.id, { trials: 256, seed: 63 });
    grade.createdAt = v.createdAt + 1000;
    review(v.id, "publish", grade.id);
    version(v.id).reviewedAt = v.createdAt + 2000;
    incidentSeries((index, at) => launch(v.id, "Simulated incident " + index, undefined, at).id, execute, start);
    incidentVersion = v.id;
    return v.id;
  }
  function outcomes(v: Version) {
    const rows = newest(projects).filter((p) => !p.trial && p.version === v.id && !["running", "paused"].includes(p.state))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return { outcomes: rows.slice(0, 150).map((p) => outcomeOf(p, v.plan)), more: rows.length > 150 };
  }
  function replay(id: string) {
    const v = version(id);
    const rows = outcomes(v);
    return learn(v, rows.outcomes, rows.more);
  }
  function score(id: string) {
    const suite = lookup(suites, id);
    return benchmarkResult(suite.info, newest(projects).filter((p) => p.trial?.benchmark === id)
      .map((p) => observeTrial(p, version(p.version).plan, suite, version(p.version).hierarchy)), suite.retest, suite);
  }
  let comparedInvoices = false;
  function exampleShadow(id: string) {
    const v = version(id);
    if (!invoiceVersion || v.parent !== invoiceVersion || comparedInvoices || version(invoiceVersion).state !== "published")
      throw new Error("Choose the draft from the invoice example.");
    comparedInvoices = true;
    for (const amount of [712, 813, 907, 951, 1011, 1085, 1101, 1321, 1588, undefined]) {
      const p = launch(invoiceVersion, JSON.stringify({ amount }));
      team(p.id);
    }
  }
  function exampleThreshold() {
    if (invoiceExample) return invoiceExample;
    const v = draft(invoicePlan);
    review(v.id, "publish", test(v.id, { trials: 256, seed: 701 }).id);
    invoiceVersion = v.id;
    const info = register({ name: "Invoice review threshold", version: v.id, output: "threshold",
      grader: "route", repetitions: 1, thresholds: invoiceThresholds, cases: invoiceCases });
    for (let i = 0; i < info.trials; i += 4) trials(info.id, i, Math.min(4, info.trials - i), info.maxCostMicros);
    invoiceExample = info.id;
    return info.id;
  }
  function exampleVotes() {
    if (voteExample) return voteExample;
    const v = draft({ ...examples["Support routing"], name: "Support intake" });
    const check = test(v.id, { trials: 256, seed: 734 });
    review(v.id, "publish", check.id);
    ticketVersions.add(v.id);
    const info = register({ name: "Support ticket decisions", version: v.id, output: "triage",
      grader: "route", repetitions: 5, cases: tickets });
    for (let i = 0; i < info.trials; i += 4) trials(info.id, i, Math.min(4, info.trials - i), info.maxCostMicros);
    voteExample = info.id;
    return info.id;
  }
  let groupedExample: string | undefined;
  function exampleBenchmark(grouped=false) {
    const previous=grouped ? groupedExample : example;
    if (previous) return previous;
    function classifier(name: string, instructions: string, classify: (s: string) => string) {
      const plan = draft({ name, goal: "Route support tickets to Billing, Access or Support.",
        tasks: [{ id: "route", role: "Triage", title: "Classify the request", instructions, failureRate: 0, costMicros: 1500 }] });
      review(plan.id, "publish", test(plan.id, { trials: 96, seed: 31 }).id);
      classifiers.set(plan.id, classify);
      return plan.id;
    }
    const baseline = classifier("Keyword routing", "Route invoices to Billing and passwords to Access. Otherwise return Support.",
      (s) => /invoice/i.test(s) ? "Billing" : /password/i.test(s) ? "Access" : "Support");
    const version = classifier("Expanded routing", "Route invoices and charges to Billing. Route passwords and sign-in errors to Access. Otherwise return Support.",
      (s) => /invoice|charg/i.test(s) ? "Billing" : /password|sign in/i.test(s) ? "Access" : "Support");
    if (grouped) {
      const registerCase = (family:string,expected:string,...inputs:string[]) => inputs.map(input => ({ input, expected, family }));
      const info=register({ name:"Support routing by incident", baseline, version, output:"route", baselineOutput:"route",
        grader:"label", repetitions:2, agreement:{reference:"registered",minimum:60}, cases:[
          ...registerCase("order-dispute", "Billing",
            "My card was charged twice", "Two charges for the same order", "The charge went through twice",
            "I see a second charge for one item", "Why was I charged again?", "I have duplicate charges",
            "Please reverse the extra charge", "Check this double charge", "My statement has another charge",
            "Can you explain the repeated charge?", "Two charges and one delivery", "An extra charge appeared today"),
          ...registerCase("missing-accessory", "Support", "The charger is missing"),
          ...registerCase("power-loss", "Support", "It stops charging after a minute"),
          ...registerCase("compatibility", "Support", "Is the wireless charger compatible?"),
          ...registerCase("safety", "Support", "The cable gets hot when charging"),
          ...registerCase("tax", "Billing", "My invoice shows the wrong tax"),
          ...registerCase("receipt", "Billing", "Please resend my invoice"),
          ...registerCase("address", "Billing", "How do I change the invoice address?"),
          ...registerCase("lockout", "Access", "I forgot my password"),
          ...registerCase("rotation", "Access", "Update my password"),
          ...registerCase("delivery", "Support", "Where is my package?"),
          ...registerCase("return", "Support", "Can I return the item?"),
          ...registerCase("hours", "Support", "When is the store open?")
        ] });
      for(let slot=0;slot<info.trials;slot+=4) trials(info.id,slot,4,info.maxCostMicros);
      groupedExample=info.id;
      return info.id;
    }
    const info = register({ name: "Support routing accuracy", baseline, version, output: "route", baselineOutput: "route",
      grader: "label", repetitions: 2, cases: [
        { input: "My invoice shows the wrong tax", expected: "Billing" },
        { input: "I was charged twice", expected: "Billing" },
        { input: "I cannot sign in", expected: "Access" },
        { input: "The charger is missing", expected: "Support" }
      ] });
    for (let slot = 0; slot < info.trials; slot += 4) trials(info.id, slot, 4, info.maxCostMicros);
    example = info.id;
    return info.id;
  }
  function simulate(walk?: Walk) {
    const at = new Date().toISOString();
    const execution = workflow.simulate(walk);
    const { trace: result, snapshot } = execution;
    const id = uid("sample");
    runs.set(id, execution);
    summaries.unshift({ id, systemId: sampleSystemId, systemName: snapshot.name,
      status: result.status === "success" ? "completed" : "failed", stepCount: result.steps.length,
      costMicros: 0, updatedAt: at, durationMs: 0, startedAt: at, endedAt: at, startedBy: person, projectId: undefined,
      rev: 1, versionId: snapshot.id, trigger: "manual" });
    return result;
  }

  let dispatch:ReturnType<typeof dispatchNetwork>|undefined;
  const dispatchTests=new Map<string,string>();
  function isDispatch(id:string) {
    const f=versions.get(id)?.hierarchy?.feedback;
    return !!dispatch && !!f && f.build.version===dispatch.build && f.review.version===dispatch.review;
  }
  function compareDispatch(id:string) {
    if (!dispatch || !isDispatch(id)) throw new Error("Choose a dispatch desk and arrival check.");
    const prior=dispatchTests.get(id);
    if(prior) return prior;
    const v=version(id);
    if (v.state!=="published" && v.state!=="testing") throw new Error("Allow tests on this version first.");
    const f=v.hierarchy!.feedback!;
    const alternative=v.cutoff;
    const suite=register(alternative ? {
      name:"Delivery promise / 12 new shipments", version:id, output:alternative.output,
      baseline:alternative.parent, baselineOutput:alternative.output, grader:"label",
      repetitions:1, cases:shipmentCases(true)
    } : {
      name:"Delivery promise / 12 shipments", version:id,
      output:f.rounds===1?"finalCheck":"accepted",
      baseline:dispatch.build,baselineOutput:"part2_t1",grader:"label",repetitions:1,cases:shipmentCases(),
      ...(f.accept.field==="margin" && f.accept.op==="gte" ?
        {cutoffs:[-10,-5,-3,-2,-1,0,1,2,4,6].filter(t=>t!==f.accept.value)}:{})});
    for (let first=0;first<suite.trials;first+=4) trials(suite.id,first,Math.min(4,suite.trials-first),suite.maxCostMicros);
    dispatchTests.set(id,suite.id);
    return suite.id;
  }
  function exampleDispatch() {
    if(!dispatch || [...dispatch.versions,dispatch.system].some(id=>version(id).state!=="published")) {
      dispatch=dispatchNetwork((plan,origin)=>{
        const v=draft(plan);
        if(origin) Object.assign(v,{sources:origin.sources,hierarchy:origin.hierarchy});
        const grade=test(v.id,{trials:128,rounds:1,seed:47023});
        review(v.id,"publish",grade.id);
        return version(v.id);
      });
    }
    compareDispatch(dispatch.system);
    return dispatch.system;
  }

  let traceProject:string|undefined;
  function exampleTrace(){
    const v=exampleDispatch();
    if(!traceProject || project(traceProject).version!==v){
      const p=launch(v,sampleShipment(3));
      team(p.id);
      traceProject=p.id;
    }
    return {
      focus:"system:"+dispatch!.versions[0],target:"benchmark:"+compareDispatch(v),
      project:"project:"+traceProject
    };
  }

  // Reservations change the policy or the planning slots, never the
  // outside requests. Keep the original fixture even after retirement.
  const plantVersions=new Set<string>();
  let plantId:string|undefined,pending:Promise<string>|undefined;
  function examplePlants(){
    if(plantId&&version(plantId).state==="published")return Promise.resolve(plantId);
    if(!studio?.save||!studio.archive)throw new Error("The example requires a sample library.");
    return pending??=plants({save:studio.save,archive:studio.archive,check:studio.check},({plan,...origin})=>{
      const v=draft(plan);
      Object.assign(v,origin);
      const grade=test(v.id,{trials:256,rounds:1,seed:4121});
      review(v.id,"publish",grade.id);
      return version(v.id);
    }).then(v=>{plantVersions.add(v.id);return plantId=v.id;}).finally(()=>{pending=undefined;});
  }
  let recovery:string|undefined;
  function exampleStress(){
    if(recovery)return recovery;
    const network=recoveryNetwork((plan,origin,root)=>{
      const v=draft(plan);
      if(origin)Object.assign(v,origin);
      if(!root){
        const grade=test(v.id,{trials:256,rounds:1,seed:73231});
        review(v.id,"publish",grade.id);
      }
      return version(v.id);
    });
    recovery=test(network.id,{trials:256,rounds:8,seed:73231}).id;
    return recovery;
  }
  let releaseDesk:string|undefined;
  function exampleDelivery(){
    if(releaseDesk&&version(releaseDesk).state==="published")return releaseDesk;
    const system=deliveryNetwork((plan,origin)=>{
      const v=draft(plan);
      if(origin)Object.assign(v,origin);
      const grade=test(v.id,{trials:128,rounds:1,seed:8451});
      review(v.id,"publish",grade.id);
      return version(v.id);
    });
    return releaseDesk=system.id;
  }
  let network:string|undefined;
  function exampleNetwork() {
    if(network && version(network).state==="published") return network;
    const system=researchNetwork((plan,origin)=>{
      const v=draft(plan);
      if(origin) Object.assign(v,origin);
      const grade=test(v.id,{trials:128,rounds:1,seed:402});
      review(v.id,"publish",grade.id);
      return version(v.id);
    });
    network=system.id;
    return network;
  }

  if (options.seed !== "empty") {
    const research = options.seed === "research";
    const first = draft(research ? examples["Research review"] : base);
    const grade = test(first.id, { trials: 256, seed: 42 });
    review(first.id, "publish", grade.id);
    const started = launch(first.id, research ? "Compare two approaches to verifying research citations." : "A customer found duplicate invoice charges.");
    team(started.id, research ? 4 : 1);
  }
  function snapshot(): Overview {
    return {
      workspace: { id: options.id, name: options.name, role: "Owner", plan: "Builder" },
      window: 80, versions: newest(versions).map(versionInfo), projects: newest(projects).filter((p) => !p.trial || p.state === "running" || p.state === "paused").map((p) => projectInfo(p, version(p.version).plan, Date.now())),
      benchmarks: newest(suites).map(({ info: { id, name, version, baseline, retestOf } }) => ({ id, name, version, baseline, ...(retestOf ? {retestOf} : {}) })),
      reports: newest(reports).map(reportInfo), loops: [], runs: summaries.slice(),
      workflows: [{ id: sampleSystemId, name: workflow.read().name, updatedAt: workflow.read().updatedAt }]
    };
  }
  async function write(body: RequestBody): Promise<unknown> {
    switch (body.action) {
      case "register": return register(body.spec);
      case "trials": return trials(body.batch.benchmark, body.batch.start, body.batch.count, body.batch.maxCostMicros);
      case "placement": {
        const { request } = await import("@/domain/studio/placement/record");
        const { placementPlan } = await import("@/domain/cloud/placement-plan");
        const input = request.parse(body.request);
        const release = studio?.find?.(input.source);
        if (!release) throw new Error("Save this system in this workspace first.");
        const { plan, placement } = await placementPlan(release, input, body.policy);
        const repeat = Array.from(versions.values()).find((v) =>
          v.placement?.expected === placement.expected && canonicalJson(v.plan) === canonicalJson(plan));
        if (repeat) return repeat;
        const saved = draft(plan);
        saved.placement = placement;
        return saved;
      }
      case "coordinate": {
        const {coordinateSchema,coordinateVersion}=await import("@/domain/cloud/coordinated/draft");
        const request=coordinateSchema.parse(body.request),original=version(request.version);
        const {plan,pins,sources,hierarchy}=await coordinateVersion(original,request);
        const repeat=Array.from(versions.values()).find(v=>v.parent===original.id &&
          v.state!=="retired"&&canonicalJson(v.plan)===canonicalJson(plan));
        if(repeat)return repeat;
        const next=draft(plan,original.id,pins);
        Object.assign(next,{sources,hierarchy});
        if(plantVersions.has(original.id))plantVersions.add(next.id);
        return next;
      }
      case "reserve": {
        const {reservationSchema,reserveVersion}=await import("@/domain/cloud/reservations/draft");
        const request=reservationSchema.parse(body.request);
        const original=version(request.version);
        const {plan,pool,sources,hierarchy,pins}=await reserveVersion(original,request);
        const repeat=Array.from(versions.values()).find(v=>v.pool?.expected===pool.expected && v.parent===original.id && v.state!=="retired");
        if(repeat)return repeat;
        const next=draft(plan,original.id,pins);
        Object.assign(next,{pool,sources,hierarchy});
        if(plantVersions.has(original.id))plantVersions.add(next.id);
        return next;
      }
      case "turns": {
        const { compileTurns, turnSpec } = await import("@/domain/cloud/turn-plan");
        const input=turnSpec.parse(body.request);
        const record=studio?.study(input.study),release=record&&studio?.find?.(record.release);
        if(!studio || !record || !release || (await studio.check(input.study)).status!=="matched")
          throw new Error("Save and record a reproducible schedule test in this tab first.");
        const {plan,turns}=await compileTurns(record,release,input,body.policy);
        const repeat=Array.from(versions.values()).find(v=>!v.parent && v.turns &&
          canonicalJson([v.turns,v.plan])===canonicalJson([turns,plan]));
        if(repeat)return repeat;
        const next=draft(plan);
        next.turns=turns;
        return next;
      }
      case "timed": {
        const { compileTimed } = await import("@/domain/cloud/timed/compile");
        const input=timedSpec.parse(body.request);
        const release=studio?.find?.(input.source);
        if(!release)throw new Error("Save this system in this workspace first.");
        const plan=await compileTimed(release,input,body.policy);
        const repeat=Array.from(versions.values()).find(v=>!v.parent&&canonicalJson(v.plan)===canonicalJson(plan));
        return repeat??draft(plan);
      }
      case "signals": {
        const { compileRound } = await import("@/domain/cloud/signals/compile");
        const input=signalSpec.parse(body.request);
        const release=studio?.find?.(input.source);
        if(!release)throw new Error("Save this system in this workspace first.");
        const plan=await compileRound(release,input,body.policy);
        const repeat=Array.from(versions.values()).find(v=>!v.parent&&canonicalJson(v.plan)===canonicalJson(plan));
        return repeat??draft(plan);
      }
      case "measurements": {
        const { dispatchPlan, dispatchSpec } = await import("@/domain/cloud/measurement-plan");
        const input=dispatchSpec.parse(body.request);
        const release=studio?.find?.(input.source);
        if(!studio || !release)throw new Error("Save this system in this workspace first.");
        const study=input.study?studio.study(input.study):undefined;
        if(input.study && (!study || (await studio.check(input.study)).status!=="matched"))
          throw new Error("The calibration does not reproduce.");
        const {plan,measuring,measurementSpec}=await dispatchPlan(release,input,body.policy,study);
        const repeat=Array.from(versions.values()).find(v=>!v.parent && v.measuring &&
          canonicalJson([v.measuring,v.plan])===canonicalJson([measuring,plan]));
        if(repeat)return repeat;
        const next=draft(plan);
        next.measuring=measuring;
        next.measurementSpec=measurementSpec;
        return next;
      }
      case "commission": {
        const { prepareReview } = await import("@/domain/cloud/study-review");
        const record = studio?.study(body.experiment);
        if (!record || !studio) throw new Error("Save the experiment in this workspace first.");
        const checked = await studio.check(record.id);
        const { reviewing, plan } = await prepareReview(record, checked, studio.catalog().experiments, body.policy);
        const repeat = Array.from(versions.values()).find(v => !v.parent && v.reviewing &&
          canonicalJson([v.reviewing, v.plan]) === canonicalJson([reviewing, plan]));
        if (repeat) return repeat;
        const next = draft(plan);
        next.reviewing = reviewing;
        return next;
      }
      case "upgrade": {
        const { review: proof, ...change } = saveChangeSchema.parse(body.change);
        const inspected = await planChange(change, async (id) => version(id));
        const upgrade = verifyChange(inspected, proof);
        const { plan, pins, hierarchy, sources } = inspected.first;
        const next = newest(versions).find((v) => v.upgrade?.review === proof) ?? draft(plan, upgrade.parent, pins);
        Object.assign(next, { upgrade, hierarchy, sources });
        const result = newest(reports).find((r) => r.version === next.id) ?? test(next.id, { trials:128, rounds:1, seed:440293 });
        return { version: versionInfo(next), evaluation: reportInfo(result) };
      }
      case "feedback": {
        if (body.parent) version(body.parent);
        const spec = readRefinement(body.spec);
        const { plan, pins, hierarchy, sources } = refineSystems(spec, [
          version(spec.feedback.build.version), version(spec.feedback.review.version),
        ]);
        return Object.assign(draft(plan, body.parent, pins), { hierarchy, sources });
      }
      case "combine": {
        if(body.parent) version(body.parent);
        const data=parseComposition(body.spec);
        const built=composeSystems(data,data.wiring.parts.map(part=>version(part.version)));
        const next=draft(built.plan,body.parent,built.pins);
        next.sources=built.sources;
        next.hierarchy=built.hierarchy;
        return next;
      }
      case "design": {
        const proposal = compose(body.intent, (body.intent.systems ?? []).map(version));
        const next = draft(proposal.plan,undefined,proposal.pins);
        next.hierarchy=proposal.hierarchy;
        next.sources = body.intent.systems;
        next.study = proposal.study;
        const grade = test(next.id, proposal.confirmation);
        return { version: versionInfo(next), evaluation: reportInfo(grade), study: next.study };
      }
      case "draft": {
        const plan=planOf(body.plan);
        if(plan.tasks.some(t=>t.timed)){
          const { verifyTimed } = await import("@/domain/cloud/timed/compile");
          await verifyTimed(plan,async id=>{
            const saved=studio?.find?.(id);
            if(!saved)throw new Error("Save this handoff source in this workspace first.");
            return saved;
          });
        }
        if(plan.tasks.some(t=>t.signal)){
          const { verifySources } = await import("@/domain/cloud/signals/compile");
          await verifySources(plan,async id=>{
            const saved=studio?.find?.(id);
            if(!saved)throw new Error("Save this signal source in this workspace first.");
            return saved;
          });
        }
        return draft(plan,body.parent);
      }
      case "evaluate": return test(body.version, body.options);
      case "review": {
        const v = version(body.version);
        if (body.decision !== "retire" && v.upgrade) {
          const { root, path, replacement, review: proof } = v.upgrade;
          verifyChange(await planChange({ root, path, replacement }, async (id) => version(id)), proof);
        }
        if (body.decision !== "retire" && v.replay) {
          const result = await replay(v.replay.source);
          if (JSON.stringify(result.proposal?.tasks.map((t) => t.priorityMs)) !== JSON.stringify(v.plan.tasks.map((t) => t.priorityMs)))
            throw new Error("The latest projects no longer support this schedule.");
        }
        if(body.decision!=="retire"&&body.report&&v.stress?.retest)
          await (await import("@/domain/cloud/stress/server")).verifyRetest(v,report(body.report));
        return review(body.version, body.decision, body.report, body.testing);
      }
      case "decisionDraft":
      case "voteDraft": {
        const result = score(body.benchmark);
        const current = version(result.info.version);
        const origin = result.voting?.origin ?? result.threshold?.origin ?? result.cutoffs?.origin;
        if ((current.state !== "published" && current.state !== "testing") || !origin) throw new Error("Choose a qualifying test on a published version.");
        const existing = replayed.get(body.benchmark);
        if (existing) return { version: versionInfo(version(existing.version)), evaluation: reportInfo(report(existing.report)) };
        const { plan, provenance } = decisionChange(current, origin);
        const next = Object.assign(draft(plan,current.id,current.pins), provenance, {sources:current.sources});
        if (ticketVersions.has(current.id)) ticketVersions.add(next.id);
        const grade = test(next.id, { trials: 256, rounds: 1, seed: parseInt(body.benchmark.slice(-8), 16) });
        replayed.set(body.benchmark, { version: next.id, report: grade.id });
        return { version: versionInfo(next), evaluation: reportInfo(grade) };
      }
      case "reprioritize": {
        const { study, proposal } = await replay(body.version);
        if (!study.origin || study.origin.snapshot !== body.snapshot || !proposal) throw new Error("Refresh the schedule replay.");
        const existing = replayed.get(body.snapshot);
        if (existing) return { version: versionInfo(version(existing.version)), evaluation: reportInfo(report(existing.report)) };
        const previous=version(body.version);
        const next = draft(proposal, body.version,previous.pins);
        next.hierarchy=revisedHierarchy(previous,next.plan);
        next.sources=previous.sources;
        if (previous.reviewing) next.reviewing=previous.reviewing;
        next.replay = study.origin;
        const grade = test(next.id, replayCheck(body.snapshot));
        replayed.set(body.snapshot, { version: next.id, report: grade.id });
        return { version: versionInfo(next), evaluation: reportInfo(grade) };
      }
      case "launch": return launch(body.version, body.input);
      case "command": {
        // The tab is a sandbox with one guest. A guest who played a
        // worker can explicitly role-play the independent reviewer.
        if(body.command.op==="decide"){
          const p=project(body.project),plan=version(p.version).plan;
          const {taskId}=body.command;
          const task=plan.tasks.find(t=>t.id===taskId);
          if(task && (!canReviewTurns(plan,p,task,person.id)||!canReviewSignals(plan,p,task,person.id)||!canReviewTimed(plan,p,task,person.id)))
            return execute(body.project,body.command,{id:"sample-reviewer",type:"user"});
        }
        return execute(body.project, body.command);
      }
      case "refine": {
        const entry = report(body.report);
        if (entry.report.verdict !== "review") throw new Error("No qualifying policy was found.");
        const { selected, seed, trials, objective } = entry.report;
        const previous=version(entry.version);
        const stress=body.stress===undefined?undefined:
          await (await import("@/domain/cloud/stress/server")).verifyStress(previous,entry,body.stress);
        const plan = previous.plan;
        const next = draft({ ...plan, policy: { ...plan.policy, ...selected } }, entry.version,previous.pins);
        next.sources=previous.sources;
        if(stress)next.stress=registerRetest(stress,entry);
        if (previous.reviewing) next.reviewing=previous.reviewing;
        next.hierarchy=previous.hierarchy;
        const grade = test(next.id, { seed: (seed + 0x9e3779b9) >>> 0, trials, objective, rounds: 1 });
        return { version: versionInfo(next), evaluation: reportInfo(grade) };
      }
    }
  }
  return {
    get sampleInvoices() { return !comparedInvoices && invoiceVersion && version(invoiceVersion).state === "published" ? invoiceVersion : undefined; },
    exampleShadow,
    get sampleReplay() { return incidentVersion && version(incidentVersion).state === "published" ? incidentVersion : undefined; },
    team, snapshot, exampleDelivery,setExampleTools,setExampleInstallation,exampleStress, examplePlants, exampleDispatch, exampleTrace, compareDispatch, dispatchInput:(id:string)=>isDispatch(id)?sampleShipment(0):undefined, exampleNetwork, exampleReplay, exampleBenchmark, exampleVotes, exampleThreshold, simulate, workflow, simulation: (id: string) => runs.get(id),
    async read(url: string) {
      const q = new URL(url, "https://preview.invalid").searchParams;
      if(q.has("connections")){
        const p=q.has("project")?project(q.get("project")!):undefined;
        const v=version(p?.version??q.get("version")!);
        const now=Date.now();
        return connectionSnapshot({plan:v.plan,version:v.id,project:p},observe(v.id,now),now);
      }
      if (q.has("benchmarks")) return newest(suites).map((s) => s.info);
      if (q.has("benchmark")) return score(q.get("benchmark")!);
      if (q.has("usages")) {
        const id = version(q.get("usages")!).id;
        const rows = newest(versions).flatMap((v) => mounts("guest", v).filter((r) => r.refId === id).map((r) => r.data));
        return usagePage(rows.slice(0, 50), rows.length > 50, false);
      }
      if (q.has("impact")) {
        const change = { root: q.get("impact"), path: q.get("path"), replacement: q.get("replacement") };
        return pageChange(await planChange(change, async (id) => version(id)), Number(q.get("offset")) || 0, 12);
      }
      if (q.has("version")) return version(q.get("version")!);
      if (q.has("report")) return report(q.get("report")!);
      if (q.has("shadow")) {
        const v = version(q.get("shadow")!);
        const parents = newest(projects).filter((p) => !p.trial && p.version === v.parent && ["completed", "failed", "canceled"].includes(p.state))
          .sort((a, b) => b.updatedAt - a.updatedAt);
        return shadow(v, parents);
      }
      if (q.has("learning")) return (await replay(q.get("learning")!)).study;
      if (q.has("evidence")) {
        const v = version(q.get("evidence")!);
        const rows = outcomes(v);
        return measure(v, rows.outcomes, v.evaluationId ? report(v.evaluationId) : undefined, rows.more);
      }
      if (q.has("project")) {
        const p = project(q.get("project")!);
        const plan = version(p.version).plan;
        return { info: projectInfo(p, plan, Date.now()), project: p, plan, hierarchy:version(p.version).hierarchy,
          ...(version(p.version).placement ? { placement: placementSummary(version(p.version).placement!) } : {}), pool:version(p.version).pool,turns:version(p.version).turns, measuring:version(p.version).measuring, reviewing:version(p.version).reviewing, events: log.get(p.id) ?? [] };
      }
      return snapshot();
    },
    async write(body: RequestBody) {
      const operation=JSON.stringify(body);
      const replay=body.key&&requests.get(body.key);
      if(replay){
        if(operation!==replay.operation)throw new Error("Choose a new key for a different operation.");
        if(body.action!=="command")return replay.value;
        const ack=replay.value as ReturnType<typeof response>;
        const p=project(body.project),v=version(p.version);
        return response(p,v.plan,ack.change,Date.now(),true,v.hierarchy);
      }
      const value = await write(body);
      if (body.key) requests.set(body.key,{operation,value});
      return value;
    }
  };
}
