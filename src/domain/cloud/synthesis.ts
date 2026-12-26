import { z } from "zod";
import { composedHierarchy,namespaceTask,pinnedNames } from "./hierarchy";
import { pathsOf } from "./paths";
import { objectiveLoss, objectives, screen } from "./evaluation";
import { attemptsFor, CLOUD_LIMITS, dependents, invalid, parse, planOf, policySchema, type Plan, type TaskInput } from "./plan";
import type { Version } from "./records";

const label = (n: number) => z.string().trim().min(1).max(n);
const unique = (values: string[]) => new Set(values).size === values.length;
export const challenge = z.strictObject({
  name: label(100), goal: label(1200),
  checks: z.array(label(240)).min(1).max(12).refine(unique, "Remove duplicate checks.").optional(),
  systems: z.array(z.string().regex(/^bp_[a-f0-9]{20,32}$/)).max(6).refine(unique).optional(),
  workflows: z.array(label(128)).max(6).refine(unique).optional(),
  depth: z.number().int().min(0).max(3).default(1),
  objective: z.enum(objectives).default("balanced"),
  trials: z.number().int().min(48).max(384).default(192),
  seed: z.number().int().min(0).max(0xffffffff).default(20261226),
  policy: policySchema.partial().optional()
});
export type Goal = z.input<typeof challenge>;
type Spec = z.output<typeof challenge>;
type Evidence = {
  width: number; lower: number; passed: number; p95Ms: number; costMicros: number | null; failures: number;
};
export type Study = {
  algorithm: "fabric-composer-v1"; objective: Spec["objective"]; seed: number;
  trials: number; checks: string[]; depth: number; selected: number; candidates: Evidence[];
  inputs: { version: string; name: string; tasks: number }[]; warnings: string[];
};

/** Defaults are explicit review questions that can be edited. No claim of model-generated evidence. */
export function suggestedChecks(goal: string): string[] {
  if (/deploy|release|rollout|migration|incident|uptime|software|code\b/i.test(goal)) {
    return ["Collect the test results for this revision", "Check the failure and rollback paths", "Compare latency and error rates with the baseline"];
  }
  if (/support|triage|billing|ticket|refund|customer/i.test(goal)) {
    return ["Establish the request from the source record", "Check the account history and open cases", "Check the applicable policy and escalation rules"];
  }
  if (/research|literature|paper|reproduc|evidence|experiment|hypothesis/i.test(goal)) {
    return ["Collect primary sources and dates", "Find a contradicting result", "Audit measurement methods and sample selection"];
  }
  if (/sales|launch|market|lead|prospect|pipeline/i.test(goal)) {
    return ["Verify the audience and eligibility rules", "Check the current baseline and expected impact", "Review consent, risks and stopping conditions"];
  }
  return ["Find primary evidence for the proposed outcome", "Identify constraints and missing inputs", "Look for a counterexample or alternative"];
}

export function diagnose(plan: Plan) {
  const warnings: string[] = [];
  const floor = plan.tasks.reduce((n, t) => n + t.costMicros, 0);
  const reserve = plan.tasks.reduce((n, t) => n + t.costMicros * attemptsFor(t, plan.policy), 0);
  if (floor > plan.policy.budgetMicros) warnings.push("The modeled one-pass cost exceeds the budget.");
  else if (reserve > plan.policy.budgetMicros) warnings.push("The budget does not cover every retry at its cost limit.");
  const end = new Map<string, number>();
  for (const t of plan.tasks) end.set(t.id, t.durationMs + Math.max(0, ...t.needs.map((id) => end.get(id)!)));
  if (Math.max(...end.values()) > plan.policy.deadlineMs) warnings.push("The nominal critical path exceeds the deadline.");
  if (plan.tasks.some((t) => t.effect === "external")) warnings.push("Review external actions in the reused steps. Uncertain outcomes require reconciliation.");
  return warnings;
}

/** Import a reviewed version by value. Preserve all original edges, approvals, effects and task caps. */
function expand(source: Version, part: number, needs: string[], tasks: TaskInput[]) {
  if (source.state !== "published") invalid("Only published versions can be reused.");
  const children = dependents(source.plan);
  const ids=pinnedNames(source,part);
  for(const task of source.plan.tasks) {
    const mounted=namespaceTask(task,ids);
    if(!task.needs.length) mounted.needs=needs;
    tasks.push(mounted);
  }
  const exits = source.plan.tasks.filter((t) => !children.get(t.id)?.length);
  if (pathsOf(source.plan).some((p) => exits.some((t) => p.skipped.includes(t.id)))) {
    invalid("Merge conditional exits in the reusable system before attaching another stage.");
  }
  return exits.map((t) => ids.get(t.id)!);
}

function build(spec: Spec, modules: Version[], checks: string[], width: number) {
  const tasks: TaskInput[] = [{
    id: "scope", title: "Define the acceptance test", role: "Planner", instructions: spec.goal,
    doneWhen: "State the success threshold, evidence required, time limit and exclusions. Do not authorize changes.",
    costMicros: 2000, durationMs: 15000
  }];
  let needs = ["scope"];
  for (const [i, source] of modules.entries()) needs = expand(source, i + 1, needs, tasks);
  for (const [i, workflowId] of (spec.workflows ?? []).entries()) {
    const id = "flow" + (i + 1);
    tasks.push({ id, needs, kind: "workflow", workflowId, title: "Run workflow " + (i + 1), role: "Runner" });
    needs = [id];
  }
  const evidence: string[] = [];
  for (let i = 0; i < checks.length; i++) {
    const id = "check" + (i + 1);
    const title = checks[i];
    const barrier = i < width ? [] : [evidence[i - width]];
    tasks.push({ id, title: title.slice(0, 120), needs: [...needs, ...barrier], ...(barrier.length ? { waitOnly: barrier } : {}), role: "Analyst",
      instructions: spec.goal + "\nCheck independently. " + title + ". Use read-only sources and state any gaps.",
      doneWhen: "Return the finding, a source reference and whether the acceptance test can be met. Flag missing evidence.",
      costMicros: 8000, durationMs: 45000 });
    evidence.push(id);
  }
  tasks.push({ id: "synthesis", title: "Combine the findings", role: "Writer", needs: evidence,
    instructions: spec.goal, doneWhen: "Address each check. Keep unsupported claims separate and link to the supporting evidence." });
  needs = ["synthesis"];
  for (let n = 1; n <= spec.depth; n++) {
    const review = "audit" + n;
    const revision = "revision" + n;
    tasks.push({
      id: review, title: "Challenge the result " + n, role: "Critic", needs: [...evidence, ...needs],
      instructions: "Compare the draft with the evidence. Identify the strongest unresolved objection to this goal. " + spec.goal,
      doneWhen: "Report each discrepancy with a source, or return the checks that passed.", costMicros: 5000
    }, {
      id: revision, title: "Revise the draft " + n, role: "Writer", needs: [...needs, review],
      instructions: "Incorporate supported corrections. Record any residual uncertainty. Do not take external action.",
      doneWhen: "Deliver a candidate with a short change log and its unresolved objections.", costMicros: 7000
    });
    needs = [revision];
  }
  tasks.push({ id: "review", title: "Review the final evidence", kind: "approval", needs: [...needs, ...evidence],
    role: "Reviewer", instructions: spec.goal, doneWhen: "A person verifies the evidence against the stated acceptance test.",
    costMicros: 0, failureRate: 0, durationMs: 120000 });
  if (tasks.length > CLOUD_LIMITS.tasks) invalid("The assembled system exceeds 128 tasks. Split it into two projects.");
  return planOf({ name: spec.name, goal: spec.goal, tasks, policy: spec.policy });
}

/** Bounded scheduling search over the same obligations. Never drop a check to make the score look better. */
export function compose(input: unknown, modules: Version[]) {
  const spec = parse(challenge, input);
  if (modules.length !== (spec.systems?.length ?? 0) || modules.some((v, i) => v.id !== spec.systems?.[i])) invalid("The selected components changed.");
  if(modules.length) {
    const limit=Math.min(...modules.map(m=>m.plan.policy.attempts));
    if((spec.policy?.attempts??1)>limit) invalid("Retry limit exceeds a component allowance. Use at most "+limit+" attempts.");
    if(spec.policy?.attempts===undefined && limit<2) spec.policy={...spec.policy,attempts:limit};
  }
  const checks = spec.checks ?? suggestedChecks(spec.goal);
  const maxWidth = Math.min(spec.policy?.parallelism ?? 4, checks.length);
  const widths = [...new Set([maxWidth, Math.ceil(maxWidth / 2), 1])];
  const screening = Math.min(128, spec.trials);
  const scores = widths.map((width) => {
    const plan = build(spec, modules, checks, width);
    const score = screen(plan, spec.seed, screening);
    const meets = score.passed > 0 && score.interval.lower >= plan.policy.target;
    return { width, plan, score, meets, loss: objectiveLoss(score, spec.objective) };
  });
  const best = [...scores].sort((a,b) => Number(b.meets) - Number(a.meets) ||
    (!a.meets ? b.score.passed - a.score.passed : 0) || a.loss - b.loss ||
    b.score.passed - a.score.passed || a.score.p95Ms - b.score.p95Ms || b.width - a.width)[0];
  const pinned = new Map<string, string>();
  for (const source of modules) for (const [flow, revision] of Object.entries(source.pins)) {
    if (pinned.has(flow) && pinned.get(flow) !== revision) invalid("The selected systems require different revisions of a workflow.");
    pinned.set(flow, revision);
  }
  const warnings = diagnose(best.plan);
  if (!best.meets) warnings.push("No structure met the reliability target in screening. Inspect the separate confirmation report.");
  const study: Study = {
    algorithm: "fabric-composer-v1", objective: spec.objective, seed: spec.seed, trials: screening,
    checks, depth: spec.depth, selected: best.width, warnings,
    candidates: scores.map(({ width, score }) => ({ width, lower: score.interval.lower, p95Ms: score.p95Ms,
      costMicros: score.perSuccessMicros, passed: score.passed, failures: screening - score.passed })),
    inputs: modules.map((v) => ({ version: v.id, name: v.plan.name, tasks: v.plan.tasks.length }))
  };
  return { plan: best.plan, study, hierarchy:composedHierarchy(modules), pins: Object.fromEntries(pinned), confirmation: {
    seed: (spec.seed + 0x9e3779b9) >>> 0, trials: spec.trials, objective: spec.objective, rounds: 8
  } };
}
