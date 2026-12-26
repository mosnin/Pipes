import type { RequestBody } from "@/components/cloud/data";
import { measure, outcomeOf } from "@/domain/cloud/evidence";
import { evaluate, type EvalOptions } from "@/domain/cloud/evaluation";
import type { Overview } from "@/domain/cloud/overview";
import { compose } from "@/domain/cloud/synthesis";
import { planOf, type PlanInput } from "@/domain/cloud/plan";
import type { ProjectEvent } from "@/domain/cloud/projects";
import { projectInfo, versionInfo, reportInfo, response, type Report, type Version } from "@/domain/cloud/records";
import { advanceClock, attachedRun, commandSchema, finalize, finishChild, startProject, transition,
  type Change, type Project, type Identity } from "@/domain/cloud/runtime";
import { sampleData, sampleSystem, sampleSystemId } from "@/lib/convex/mockData";
import { simulateSystem } from "@/domain/simulation";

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
const uid = (prefix: string) => prefix + "_" + crypto.randomUUID().replaceAll("-", "").slice(0, 20);

/** Self-contained and disposable. No network transport, secrets, identities or browser storage. */
export function createSample() {
  const versions = new Map<string, Version>();
  const reports = new Map<string, Report>();
  const projects = new Map<string, Project>();
  const log = new Map<string, ProjectEvent[]>();
  const requests = new Map<string, unknown>();
  const summaries: Overview["runs"] = [];
  const version = (id: string) => lookup(versions, id);
  const report = (id: string) => lookup(reports, id);
  const project = (id: string) => lookup(projects, id);
  function draft(input: PlanInput, parent?: string) {
    const plan = planOf(input);
    const pins: Record<string, string> = {};
    for (const task of plan.tasks) {
      if (task.workflowId && task.workflowId !== sampleSystemId) throw new Error("Only Support triage router is available in this sample.");
      if (task.workflowId) pins[task.workflowId] = "sample-v1";
    }
    const v: Version = { plan, parent, pins, rev: 0, id: uid("bp"), state: "draft", createdAt: Date.now(), createdBy: person.id };
    versions.set(v.id, v);
    return v;
  }
  function test(id: string, options: EvalOptions) {
    const entry: Report = { version: id, id: uid("ev"), createdAt: Date.now(), rev: 0, report: evaluate(version(id).plan, options) };
    reports.set(entry.id, entry);
    return entry;
  }
  function review(id: string, decision: "publish" | "retire", evaluationId?: string) {
    const v = version(id);
    if (decision === "publish") {
      const score = evaluationId && report(evaluationId);
      if (!score || score.version !== id || !score.report.control.passed || score.report.control.interval.lower < v.plan.policy.target) {
        throw new Error("Evaluate this exact version and meet the reliability target before publishing.");
      }
    }
    const next: Version = { ...v, evaluationId, rev: v.rev + 1, state: decision === "publish" ? "published" : "retired",
      reviewedBy: person.id, reviewedAt: Date.now() };
    versions.set(id, next);
    return versionInfo(next);
  }
  function record(p: Project, actor: Identity, changes: Change[]) {
    projects.set(p.id, p);
    const event = { projectId: p.id, rev: p.rev, at: p.updatedAt, actor: actor.id, actorType: actor.type, changes, state: p.state };
    log.set(p.id, [event, ...log.get(p.id) ?? []].slice(0, 120));
  }
  function launch(id: string, input: string) {
    const v = version(id);
    if (v.state !== "published") throw new Error("Publish the version first.");
    const at = Date.now();
    const p = startProject({ id: uid("prj"), input, version: id }, { at, actor: person, plan: v.plan });
    record(p, person, [{ type: "started" }]);
    return projectInfo(p, v.plan, at);
  }
  function execute(id: string, command: unknown, actor = person) {
    const p = structuredClone(project(id));
    const plan = version(p.version).plan;
    const at = Date.now();
    const context = { actor, plan, at };
    const cmd = commandSchema.parse(command);
    const changes = advanceClock(p, context);
    finalize(p, plan);
    const change = changes.length && p.state === "failed" ? changes.at(-1)! : transition(p, cmd, context);
    if (!["idle", "busy", "sync"].includes(change.type) && !changes.includes(change)) changes.push(change);
    const task = change.type === "claimed" && plan.tasks.find((t) => t.id === change.taskId);
    if (task && task.kind === "workflow") {
      const runId = uid("sample");
      const sim = simulateSystem(sampleSystem, sampleData.nodes, sampleData.ports, sampleData.pipes, {});
      const status = sim.status === "success" ? "completed" : "failed";
      attachedRun(p, task, runId);
      finishChild(p, task, plan, at, { id: runId, status });
      changes.push({ type: "child_" + status, taskId: task.id });
      summaries.unshift({ id: runId, systemId: sampleSystemId, systemName: sampleSystem.name, status, stepCount: sim.steps.length,
        costMicros: 0, updatedAt: new Date(at).toISOString(), durationMs: 0, startedAt: new Date(at).toISOString(),
        endedAt: new Date(at).toISOString(), startedBy: actor, rev: 1, projectId: p.id, versionId: "sample-v1", trigger: "manual" });
    }
    if (changes.length) {
      finalize(p, plan);
      p.rev++;
      p.updatedAt = at;
      record(p, actor, changes);
    }
    return response(p, plan, change, at);
  }
  function team(id: string, max = 128) {
    let count = 0;
    for (; count < max && project(id).state === "running"; count++) {
      const p = project(id);
      const plan = version(p.version).plan;
      const info = projectInfo(p, plan, Date.now());
      const task = plan.tasks.find((t) => info.ready.includes(t.id) && t.effect === "read" && t.costMicros <= info.remaining);
      if (!task || info.active >= plan.policy.parallelism) break;
      const agent: Identity = { type: "agent", id: "sample-" + task.role };
      const job = execute(id, { op: "claim", taskId: task.id }, agent);
      if (!job.work) continue;
      const result = (plan.name === base.name && sampleOutputs.get(task.id)) || "Simulation completed for “" + task.title + "”. No external action taken.";
      execute(id, { op: "report", taskId: task.id, attempt: job.work.attempt, result,
        success: true, costMicros: Math.floor(task.costMicros * 0.6) }, agent);
    }
    return count;
  }
  const first = draft(base);
  const grade = test(first.id, { trials: 256, seed: 42 });
  review(first.id, "publish", grade.id);
  const started = launch(first.id, "A customer found duplicate invoice charges.");
  team(started.id, 1);
  function snapshot(): Overview {
    return {
      workspace: { id: "demo", name: "Sample workspace", role: "Owner", plan: "Builder" },
      window: 80, versions: newest(versions).map(versionInfo), projects: newest(projects).map((p) => projectInfo(p, version(p.version).plan, Date.now())),
      reports: newest(reports).map(reportInfo), loops: [], runs: summaries.slice(),
      workflows: [{ id: sampleSystemId, name: sampleSystem.name, updatedAt: new Date(first.createdAt).toISOString() }]
    };
  }
  function write(body: RequestBody): unknown {
    switch (body.action) {
      case "design": {
        const proposal = compose(body.intent, (body.intent.systems ?? []).map(version));
        const next = draft(proposal.plan);
        next.sources = body.intent.systems;
        next.study = proposal.study;
        const grade = test(next.id, proposal.confirmation);
        return { version: versionInfo(next), evaluation: reportInfo(grade), study: next.study };
      }
      case "draft": return draft(body.plan, body.parent);
      case "evaluate": return test(body.version, body.options);
      case "review": return review(body.version, body.decision, body.report);
      case "launch": return launch(body.version, body.input);
      case "command": return execute(body.project, body.command);
      case "refine": {
        const entry = report(body.report);
        if (entry.report.verdict !== "review") throw new Error("No qualifying policy was found.");
        const { selected, seed, trials, objective } = entry.report;
        const plan = version(entry.version).plan;
        const next = draft({ ...plan, policy: { ...plan.policy, ...selected } }, entry.version);
        const grade = test(next.id, { seed: (seed + 0x9e3779b9) >>> 0, trials, objective, rounds: 1 });
        return { version: versionInfo(next), evaluation: reportInfo(grade) };
      }
    }
  }
  return {
    team, snapshot,
    async read(url: string) {
      const q = new URL(url, "https://preview.invalid").searchParams;
      if (q.has("version")) return version(q.get("version")!);
      if (q.has("report")) return report(q.get("report")!);
      if (q.has("evidence")) {
        const v = version(q.get("evidence")!);
        const rows = newest(projects).filter((p) => p.version === v.id && !["running", "paused"].includes(p.state))
          .sort((a, b) => b.updatedAt - a.updatedAt);
        return measure(v, rows.slice(0, 150).map((p) => outcomeOf(p, v.plan)), v.evaluationId ? report(v.evaluationId) : undefined, rows.length > 150);
      }
      if (q.has("project")) {
        const p = project(q.get("project")!);
        const plan = version(p.version).plan;
        return { info: projectInfo(p, plan, Date.now()), project: p, plan, events: log.get(p.id) ?? [] };
      }
      return snapshot();
    },
    async write(body: RequestBody) {
      if (body.key && requests.has(body.key)) return requests.get(body.key);
      const value = write(body);
      if (body.key) requests.set(body.key, value);
      return value;
    }
  };
}
