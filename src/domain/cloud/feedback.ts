import { z } from "zod";
import { hierarchy, mount, namespaceTask, pinnedNames, ports, type Frame, type Hierarchy } from "./hierarchy";
import { attemptsFor, CLOUD_LIMITS, inputsFor, invalid, parse, planOf, policySchema, type Plan, type TaskInput } from "./plan";
import { pathsOf } from "./paths";
import type { Version } from "./records";
import { ruleSchema, ruleIssue } from "./rule";
import { checkSharedText } from "./shared-text";

const port = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/);
const endpoint = z.strictObject({
  version: z.string().regex(/^bp_[a-f0-9]{20,32}$/),
  input: port,
  output: port,
});
export const feedbackSchema = z.strictObject({
  build: endpoint, review: endpoint,
  accept: ruleSchema.omit({ source: true }),
  rounds: z.number().int().min(1).max(8),
  separate: z.boolean().default(true),
});
export const refinementSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  goal: z.string().trim().min(1).max(1200),
  feedback: feedbackSchema,
  policy: policySchema.partial().optional(),
});
export type Feedback = z.output<typeof feedbackSchema>;
export type Refinement = z.input<typeof refinementSchema>;
export type Side = "build" | "review";

export function readRefinement(raw: unknown) {
  const spec = parse(refinementSchema, raw);
  checkSharedText(spec);
  const issue = ruleIssue(spec.feedback.accept);
  if (issue) invalid(issue);
  return spec;
}

/** An adoption check covers both a feedback team and all teams inside it. */
export function feedbackSources(h?: Hierarchy) {
  if (!h) return [];
  const roots = h.frames.filter(frame => frame.feedback).map(frame => frame.path);
  return [...new Set(h.frames.filter(f => h.feedback || roots.some(path => f.path === path || f.path.startsWith(path + ".")))
    .map(f => f.version))];
}

export function feedbackPorts(plan: Plan) {
  const { inputs, outputs } = ports(plan);
  const paths = pathsOf(plan);
  const skipped = new Set(paths.flatMap(p => p.skipped));
  const answers = outputs.filter(id => plan.tasks.some(t => t.id === id && (t.kind === "agent" || t.kind === "merge")));
  // A scheduling dependency alone cannot deliver a proposed revision.
  // Whitelist ports with a data path on *every* operative branch.
  const receivers = Object.fromEntries(answers.map(out => [out, inputs.filter(input =>
    plan.tasks.some(t => t.id === input && t.kind === "agent") && paths.every(path => {
      const seen = new Set([input]);
      for (const t of plan.tasks) {
        if (path.skipped.includes(t.id)) continue;
        const read = t.merge ?? (t.rule ? (t.rule.source ? [t.rule.source] : []) : inputsFor(t));
        if (read.some(id => seen.has(id))) seen.add(t.id);
      }
      return seen.has(out);
    }))]));
  const issue = plan.tasks.some(t => t.effect !== "read" || t.measurement || t.kind === "approval" || t.kind === "workflow")
    ? "Use read-only teams without approvals, workflows or measurements."
    : !plan.tasks.some(t => t.kind === "agent") ? "Each team needs at least one agent."
    : outputs.some(id => skipped.has(id)) ? "Merge conditional exits before reusing this team."
    : answers.length === 0 ? "Expose an agent answer or a merged result."
    : !answers.some(a => receivers[a].length) ? "Expose a shared input that reaches the answer on every route."
    : undefined;
  return { inputs, outputs, answers: answers.filter(a => receivers[a].length), receivers, issue };
}

export function roundKeys(recipe: Feedback, round: number) {
  return {
    build: "build" + round, review: "review" + round, check: "check" + round,
    result: round === recipe.rounds ? "finalCheck" : "accept" + round,
  };
}
export const feedbackExit = (r: Feedback) => r.rounds === 1 ? "finalCheck" : "accepted";

/** Expand a finite feedback contract to the same checked task graph that
 * controls live leases, conditional result access and resource accounting.
 * Versions are resolved by the caller inside the signed workspace. */
export function refineSystems(input: unknown, versions: Version[]) {
  const spec = readRefinement(input);
  const { feedback: f } = spec;
  const teams = (["build", "review"] as const).map(side => {
    const e = f[side], team = versions.find(v => v.id === e.version);
    if (!team || team.state !== "published") invalid("Select two published teams in this workspace.");
    const boundary = feedbackPorts(team.plan);
    if (boundary.issue) invalid(boundary.issue);
    if (!boundary.answers.includes(e.output) || !boundary.receivers[e.output].includes(e.input))
      invalid("Choose an agent entry that can reach the answer on every route for the " + side + " team.");
    return { team, side, ...boundary };
  });
  const size = (teams[0].team.plan.tasks.length + teams[1].team.plan.tasks.length + 2) * f.rounds - Number(f.rounds === 1);
  if (size > CLOUD_LIMITS.tasks) invalid("Reduce the round limit or team size to fit 128 tasks.");
  const attempts = Math.min(...teams.map(v => v.team.plan.policy.attempts));
  if (spec.policy?.attempts && spec.policy.attempts > attempts) invalid("The teams allow at most " + attempts + " attempts.");
  const frames: Frame[] = [], tasks: TaskInput[] = [], accepted: string[] = [];
  const group = "accepted";
  type Output = { primary: string; all: string[] };
  let last: { answer: Output; critique: Output; check: string } | undefined;
  for (let round = 1; round <= f.rounds; round++) {
    const keys = roundKeys(f, round);
    const instance = (index: number, dependencies: string[], shared: string[], after?: string): Output => {
      const { side, team, inputs, outputs } = teams[index];
      const names = pinnedNames(team, 2 * round + index - 1);
      const ref = f[side];
      const label = (round + " · " + (side === "build" ? "Build" : "Review") + " · " + team.plan.name).slice(0, 80);
      frames.push(...mount({ id: keys[side], version: team.id, label }, team, names));
      for (const t of team.plan.tasks) {
        const task = namespaceTask(t, names);
        if (task.kind === "agent" && f.separate) {
          task.duties = [...(task.duties ?? []), { group: feedbackExit(f), side }];
        }
        if (inputs.includes(t.id) && dependencies.length) {
          task.needs = dependencies.slice();
          const wait = dependencies.filter(id => ref.input !== t.id || !shared.includes(id));
          if (wait.length) task.waitOnly = wait;
          if (after) task.when = { task: after, route: "revise" };
        }
        tasks.push(task);
      }
      return { primary: names.get(ref.output)!, all: outputs.map(id => names.get(id)!) };
    };
    const carry = last ? [last.answer.primary, last.critique.primary] : [];
    const answer = instance(0, last ? [...carry, last.check] : [], carry, last?.check);
    const critique = instance(1, answer.all, [answer.primary]);
    const wait = critique.all.filter(id => id !== critique.primary);
    const rule = { ...f.accept, source: critique.primary };
    if (round < f.rounds) {
      tasks.push({ id: keys.check, kind: "rule", title: "Review round " + round, needs: critique.all,
        ...(wait.length ? { waitOnly: wait } : {}), rule, routes: ["accept", "revise"] });
      tasks.push({ id: keys.result, kind: "merge", title: "Accept round " + round, needs: [answer.primary, keys.check],
        when: { task: keys.check, route: "accept" }, waitOnly: [keys.check], merge: [answer.primary] });
      last = { answer, critique, check: keys.check };
    } else {
      // There is no fallback from an unsuccessful final review. Its signal
      // is checked even on a single-round project and never becomes the output.
      tasks.push({ id: keys.result, kind: "merge", title: "Require final review", needs: [answer.primary, ...critique.all],
        ...(wait.length ? { waitOnly: wait } : {}), guard: rule, merge: [answer.primary] });
    }
    accepted.push(keys.result);
  }
  if (f.rounds > 1) tasks.push({ id: group, title: "Accepted answer", kind: "merge", needs: accepted, merge: accepted });
  const plan = planOf({ name: spec.name, goal: spec.goal, tasks,
    policy: { ...spec.policy, attempts: spec.policy?.attempts ?? Math.min(2, attempts) } });
  checkSharedText(plan);
  return { plan, pins: {}, sources: [...new Set(teams.map(t => t.team.id))], hierarchy: { ...hierarchy(frames), feedback: f } };
}

export function feedbackCosts(plan: Plan) {
  return pathsOf(plan).map(({ skipped }) => {
    const live = plan.tasks.filter(t => !skipped.includes(t.id));
    return { first: live.reduce((sum, t) => sum + t.costMicros, 0),
      reserve: live.reduce((sum, t) => sum + attemptsFor(t, plan.policy) * t.costMicros, 0) };
  });
}
