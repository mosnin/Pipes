import { z } from "zod";
import { groups as handoffs, timedSchema } from "./timed/protocol";
import { toolkit } from "./providers/check";
import { groups as signalGroups, signalSchema, validateSignals } from "./signals/protocol";
import { turnSchema, validateTurns } from "./turns";
import { measurementRoutes, measurementSchema } from "./measurement";
import { ruleIssue, ruleSchema } from "./rule";
import { pathsOf } from "./paths";
import { RunError } from "@/domain/runs/engine";

/** The only executable input is this closed vocabulary. A brief is data, never code. */
export const CLOUD_LIMITS = { tasks: 128, dependencies: 32, concurrency: 32, attempts: 4, inputs: 16_384, result: 2_048, leaseSeconds: 900 } as const;
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/).refine((s) => !Object.hasOwn(Object.prototype, s));
const text = (max: number) => z.string().trim().min(1).max(max);
const count = (max: number) => z.number().int().min(1).max(max);
const money = z.number().int().min(0).max(1_000_000_000_000);
const taskSchema = z.strictObject({
  id: key,
  title: text(120),
  kind: z.enum(["agent", "workflow", "approval", "rule", "merge"]).default("agent"),
  rule: ruleSchema.optional(),
  measurement: measurementSchema.optional(),
  turn: turnSchema.optional(),
  signal: signalSchema.optional(),
  timed: timedSchema.optional(),
  needs: z.array(key).max(CLOUD_LIMITS.dependencies).default([]),
  /** A scheduling edge can delay a task without transferring a prior worker's answer. */
  waitOnly: z.array(key).max(CLOUD_LIMITS.dependencies).optional(),
  /** A read-only agent or a typed field comparison chooses exactly one named route. */
  routes: z.array(key).min(2).max(8).optional(),
  /** Upper bound on successful route samples. Every sample has a fresh lease. */
  voteLimit: z.union([z.literal(3), z.literal(5)]).optional(),
  when: z.strictObject({ task: key, route: key }).optional(),
  /** Exactly one of these alternatives must complete. Other prerequisites remain mandatory. */
  merge: z.array(key).min(1).max(CLOUD_LIMITS.dependencies).optional(),
  /** A one-source merge can require a final field check before it passes the value. */
  guard: ruleSchema.optional(),
  /** Anchored on a task ID so mounting two copies cannot join their staff histories. */
  duties: z.array(z.strictObject({group:key, side:z.enum(["build","review"])})).min(1).max(16).optional(),
  role: text(48).default("General"),
  instructions: text(2_000).optional(),
  doneWhen: text(500).optional(),
  workflowId: text(128).optional(),
  /** External effects are held after any ambiguous result. Only read work can retry automatically. */
  toolkit: toolkit.optional(),
  effect: z.enum(["read", "external"]).default("read"),
  costMicros: money.default(10_000),
  durationMs: count(86_400_000).default(30_000),
  /** Only a scheduling weight. A learned queue must never rewrite a release forecast. */
  priorityMs: count(86_400_000).optional(),
  failureRate: z.number().min(0).max(1).default(0.05),
  skills: z.array(text(96)).max(8).default([])
});
export const policySchema = z.strictObject({
  parallelism: count(CLOUD_LIMITS.concurrency).default(4),
  attempts: count(CLOUD_LIMITS.attempts).default(2),
  budgetMicros: money.default(1_000_000),
  deadlineMs: count(30 * 86_400_000).default(3_600_000),
  target: z.number().min(0).max(1).default(0.9)
});
const planSchema = z.strictObject({
  name: text(100),
  goal: text(1_200),
  tasks: z.array(taskSchema).min(1).max(CLOUD_LIMITS.tasks),
  policy: policySchema.prefault({})
});

export type Plan = z.infer<typeof planSchema>;
export type Task = Plan["tasks"][number];
export type Policy = Plan["policy"];
export type TaskInput = z.input<typeof taskSchema>;
export type PlanInput = z.input<typeof planSchema>;

export function invalid(message: string): never {
  throw new RunError("bad_request", message);
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    invalid(`${issue.path.join(".") || "Request"}: ${issue.message}`);
  }
  return result.data;
}

/** Stable topological order, independent of object key enumeration. */
export function planOf(raw: unknown): Plan {
  const plan = parse(planSchema, raw);
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  if (byId.size !== plan.tasks.length) invalid("Give every task a different id.");
  const ordered: Task[] = [];
  const active = new Set<string>();
  const seen = new Set<string>();
  const visit = (task: Task) => {
    if (seen.has(task.id)) return;
    if (active.has(task.id)) invalid(`Dependency cycle at ${task.title}. Use a bounded workflow loop inside a task.`);
    if ((task.kind === "workflow") !== Boolean(task.workflowId)) invalid("Only workflow tasks must name a workflowId.");
    if (task.toolkit && (task.kind !== "agent" || task.turn || task.measurement || task.voteLimit))
      invalid("Use a workspace connection on an ordinary agent task.");
    if (task.kind === "rule") {
      if (!task.rule || task.routes?.length !== 2 || task.voteLimit || task.effect !== "read" || task.skills.length)
        invalid("A field rule needs two routes, no votes, no skills and no external effects.");
      const { source } = task.rule;
      if (source && (!task.needs.includes(source) || task.waitOnly?.includes(source) || task.merge?.includes(source)))
        invalid("The rule source must be a required direct input.");
      const issue = ruleIssue(task.rule);
      if (issue) invalid(issue);
      Object.assign(task, { role: "Fabric1", costMicros: 0, failureRate: 0, durationMs: 1 });
    } else if (task.rule) invalid("Choose the rule performer for a field comparison.");
    if (task.guard && task.kind !== "merge") invalid("Only an automatic result can require a final check.");
    if (task.duties && (task.kind !== "agent" || task.effect !== "read" ||
      new Set(task.duties.map(d => d.group)).size !== task.duties.length ||
      task.duties.some(d => byId.get(d.group)?.kind !== "merge" && !(task.signal && byId.get(d.group)?.signal?.kind==="review")))) {
      invalid("Use distinct result anchors for read-only team duties.");
    }
    if (task.merge?.length === 1 && task.kind !== "merge") invalid("A single conditional result must be automatic.");
    if(task.kind==="merge") {
      if(!task.merge || task.routes || task.skills.length || task.effect!=="read")
        invalid("A result merge needs only its mutually exclusive inputs, all shared as results.");
      if (task.merge.length === 1) {
        const source = task.merge[0], checked = task.guard?.source;
        const sent = inputsFor(task);
        // A complete dispatch can release only its final transcript after
        // a separate human decision. validateTurns checks the whole chain.
        const transcript=!!byId.get(source)?.turn && !task.when && !task.guard;
        if (!sent.includes(source) || !transcript && !!task.when === !!task.guard)
          invalid("Select one result and either a route or a final review.");
        if (task.when && (sent.length !== 1 || task.needs.length !== 2 || task.waitOnly?.[0] !== task.when.task))
          invalid("Wait for the decision without forwarding it.");
        if (task.guard) {
          if (!checked || checked === source || sent.length !== 2 || !sent.includes(checked))
            invalid("The final review needs a direct, separate result to check.");
          const issue = ruleIssue(task.guard);
          if (issue) invalid(issue);
        }
      } else if (task.merge.length !== task.needs.length || task.waitOnly?.length || task.when || task.guard)
        invalid("A result merge needs only its mutually exclusive inputs, all shared as results.");
      Object.assign(task,{role:"Fabric1",costMicros:0,failureRate:0,durationMs:1});
    }
    if(task.measurement) {
      if(task.kind!=="agent" || task.effect!=="read" || task.voteLimit!==undefined || !task.routes)
        invalid("A measurement requires a single read-only agent and computed routes.");
      const routes=measurementRoutes(task.measurement);
      if(routes.length!==task.routes!.length || routes.some((s,i)=>s!==task.routes![i]))
        invalid("Use the model groups computed from the measurement bands.");
    }
    if (task.voteLimit && !task.routes) invalid("Use voting only on a read-only decision.");
    if (task.kind === "approval" && task.effect !== "read") invalid("Approval tasks record a decision only.");
    if (new Set(task.needs).size !== task.needs.length) invalid(`Duplicate dependency at ${task.id}.`);
    if (task.waitOnly?.some((id) => !task.needs.includes(id)) || new Set(task.waitOnly).size !== (task.waitOnly?.length ?? 0)) {
      invalid("Scheduling barriers must be distinct dependencies.");
    }
    active.add(task.id);
    for (const id of task.needs) {
      const source = byId.get(id);
      if (!source) invalid(`Task ${task.id} needs the missing task ${id}.`);
      visit(source);
    }
    active.delete(task.id);
    seen.add(task.id);
    ordered.push(task);
  };
  for (const task of plan.tasks) visit(task);
  if (ordered.some((t) => t.effect === "external" && !t.needs.some((id) => byId.get(id)?.kind === "approval"))) {
    invalid("Place an approval directly before each external action.");
  }
  if (new TextEncoder().encode(JSON.stringify(plan)).length > 240_000) invalid("Split this plan into smaller reusable systems.");
  const sorted = { ...plan, tasks: ordered };
  validateTurns(sorted);
  validateSignals(sorted);
  const paths=pathsOf(sorted);
  if(sorted.tasks.some(t=>t.signal))for(const g of signalGroups(sorted)){
    const members=[...g.samples,...g.controls,g.review];
    if(paths.some(p=>members.some(t=>p.skipped.includes(t.id)!==p.skipped.includes(g.review.id))))
      invalid("Activate or skip a complete signal round together on each path.");
  }
  for(const group of handoffs(sorted)){
    const members=group.stages.flatMap(s=>[...s.members,s.review]);
    if(paths.some(p=>members.some(t=>p.skipped.includes(t.id)!==p.skipped.includes(group.review.id))))
      invalid("Activate or skip a complete handoff on each path.");
  }
  const entries=sorted.tasks.flatMap(t=>t.turn?.agreement?.input.cells.map(c=>c.id)??[]);
  if(entries.length&&paths.some(p=>entries.some(id=>p.skipped.includes(id))))
    invalid("Each coordinated sequence must run on every path.");
  return sorted;
}

export function inputsFor(task: Task) {
  return task.needs.filter((id) => !task.waitOnly?.includes(id));
}

export function dependents(plan: Plan) {
  const children = new Map<string, Task[]>(plan.tasks.map((t) => [t.id, []]));
  for (const task of plan.tasks) for (const dep of task.needs) children.get(dep)!.push(task);
  return children;
}

/** Prioritize tasks on the longest remaining path when capacity is scarce. */
export function rankTasks(plan: Plan) {
  const children = dependents(plan);
  const depth = new Map<string, number>();
  for (const task of [...plan.tasks].reverse()) {
    depth.set(task.id, (task.priorityMs ?? task.durationMs) + Math.max(0, ...children.get(task.id)!.map((child) => depth.get(child.id)!)));
  }
  return depth;
}

export function linePlan(input: { name: string; goal: string; steps?: string; policy?: Partial<Policy> }): Plan {
  if (input.steps && input.steps.length > 24_000) invalid("Use a shorter procedure.");
  const lines = (input.steps?.trim() || input.goal).split(/\r?\n|\s+->\s+/).map((line) => line.trim()).filter(Boolean);
  const tasks: TaskInput[] = [];
  let previous: string[] = [];
  for (const line of lines) {
    const stage: string[] = [];
    for (const clause of line.split(/\s+\+\s+/)) {
      const id = `t${tasks.length + 1}`;
      const value = clause.replace(/^(?:[-*]|\d+[.)])\s+/, "").trim();
      const [tag, ...rest] = value.split(":");
      const prefix = rest.length ? tag.toLowerCase().trim() : "";
      const title = ["approve", "approval", "workflow", "external", "agent"].includes(prefix) ? rest.join(":").trim() : value;
      const base = { id, needs: previous, title: title.slice(0, 120), instructions: title };
      if (["approve", "approval"].includes(prefix)) {
        tasks.push({ ...base, kind: "approval", role: "Reviewer", costMicros: 0, failureRate: 0, durationMs: 120_000 });
      } else if (prefix === "workflow") {
        tasks.push({ ...base, kind: "workflow", workflowId: title, role: "Runner" });
      } else {
        const role = /^@([a-z][\w-]{0,46})\s+(.+)/i.exec(title);
        const instructions = role?.[2] ?? title;
        tasks.push({ ...base, title: instructions.slice(0, 120), role: role?.[1] ?? "General", instructions,
          effect: prefix === "external" ? "external" : "read", doneWhen: "Return a concise result and its supporting reference." });
      }
      stage.push(id);
    }
    previous = stage;
  }
  return planOf({ name: input.name, goal: input.goal, policy: input.policy, tasks });
}

/** A panel shares one retry allowance. Valid samples are never retries. */
export function failureLimit(task: Task, policy: Policy) {
  return task.kind === "agent" && task.effect === "read" ? policy.attempts : 1;
}

export function attemptsFor(task: Task, policy: Policy) {
  return failureLimit(task, policy) + (task.voteLimit ?? 1) - 1;
}

export const examples: Record<string, PlanInput> = {
  "Research review": {
    name: "Research review", goal: "Decide whether to reproduce a published result.",
    tasks: [
      { id: "scope", title: "Define the decision", role: "Planner", doneWhen: "Record a measurable threshold and a stop condition.", costMicros: 2_000 },
      { id: "evidence", title: "Collect primary sources", role: "Researcher", needs: ["scope"], durationMs: 85_000, failureRate: 0.12 },
      { id: "challenge", title: "Look for contrary results", role: "Reviewer", needs: ["scope"], durationMs: 70_000, failureRate: 0.08 },
      { id: "compare", title: "Compare methods", role: "Analyst", needs: ["evidence", "challenge"], doneWhen: "Identify common assumptions, unresolved evidence and costs." },
      { id: "decide", title: "Review the recommendation", kind: "approval", role: "Reviewer", needs: ["compare"], durationMs: 120_000, failureRate: 0, costMicros: 0 }
    ]
  },
  "Invoice policy": {
    name: "Invoice policy", goal: "Check invoice amounts in whole dollars and prepare a recommendation. Never initiate payment.",
    tasks: [
      { id: "threshold", title: "Check invoice amount", kind: "rule", routes: ["review", "standard"],
        rule: { field: "amount", op: "gte", value: 1000 } },
      { id: "review", title: "Request a second review", role: "Controller", needs: ["threshold"],
        when: { task: "threshold", route: "review" }, instructions: "Draft a review request. Identify any missing evidence and the reason for escalation. Do not send it.", costMicros: 2000, failureRate: 0 },
      { id: "standard", title: "Prepare a standard check", role: "Analyst", needs: ["threshold"],
        when: { task: "threshold", route: "standard" }, instructions: "Review the supplied invoice for missing information. Flag discrepancies. Do not pay it.", costMicros: 1000, failureRate: 0 },
      { id: "report", title: "Record the recommendation", role: "Reviewer", needs: ["review", "standard"], merge: ["review", "standard"],
        instructions: "Summarize the selected path, the rationale and any unanswered questions. Never initiate payment.", costMicros: 1000, failureRate: 0 }
    ]
  },
  "Support routing": {
    name: "Support routing", goal: "Use a source record to prepare a support reply without sending it.",
    tasks: [
      { id: "triage", title: "Identify the request", role: "Triage", routes: ["billing", "technical", "unclear"],
        instructions: "Choose billing for a charge, refund or invoice, technical for a product fault, and unclear if the evidence is insufficient or mixed.",
        doneWhen: "Give the evidence for the route. Never issue a refund or change an account.", durationMs: 12_000, costMicros: 1500, failureRate: 0.01 },
      { id: "policy", title: "Read billing policy", role: "Billing", needs: ["triage"], when: { task: "triage", route: "billing" },
        doneWhen: "Identify the relevant policy and any missing proof of payment.", durationMs: 32_000, costMicros: 5000, failureRate: 0.01 },
      { id: "diagnose", title: "Check the incident log", role: "Support", needs: ["triage"], when: { task: "triage", route: "technical" },
        doneWhen: "Cite a matching incident or request reproduction steps.", durationMs: 60_000, costMicros: 8000, failureRate: 0.02 },
      { id: "clarify", title: "Ask for missing details", role: "Support", needs: ["triage"], when: { task: "triage", route: "unclear" },
        doneWhen: "Draft one question. Exclude sensitive information.", durationMs: 10_000, costMicros: 1000, failureRate: 0.01 },
      { id: "reply", title: "Prepare the reply", role: "Writer", needs: ["policy", "diagnose", "clarify"], merge: ["policy", "diagnose", "clarify"],
        instructions: "Use the active branch only. Draft a response and identify any required review. Do not send it.", costMicros: 3000, durationMs: 19_000, failureRate: 0.01 }
    ]
  },
  "Release review": {
    name: "Release review", goal: "Check a release against its accepted change, test evidence and rollback plan.",
    tasks: [
      { id: "scope", title: "Pin the proposed revision", role: "Planner" },
      { id: "tests", title: "Check test receipts", role: "Engineer", needs: ["scope"] },
      { id: "impact", title: "Trace affected services", role: "Analyst", needs: ["scope"] },
      { id: "rollback", title: "Verify recovery steps", role: "Reviewer", needs: ["impact"] },
      { id: "approve", title: "Approve the release report", kind: "approval", role: "Reviewer", needs: ["tests", "rollback"], costMicros: 0, failureRate: 0 },
      { id: "report", title: "Prepare the approved report", needs: ["approve"], role: "Writer" }
    ]
  }
};
