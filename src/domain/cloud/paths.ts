import { RunError } from "@/domain/runs/engine";
import type { Plan, Task } from "./plan";

/** Complete reachable paths, not the Cartesian product of every decision. */
export const MAX_PATHS = 32;
export type Decision = { task: string; route: string };
export type Path = { decisions: Decision[]; skipped: string[] };
type Step = { phase: string; route?: string };
const reject = (message: string): never => { throw new RunError("bad_request", message); };

/** Used by the static checker and the live scheduler. Normal dependencies are
 * all required. Only an explicit merge can accept an inactive prerequisite. */
export function gate(task: Task, work: Record<string, Step>): "ready" | "skipped" | "pending" {
  if (task.when) {
    const source = work[task.when.task];
    if (source.phase === "done" && source.route !== task.when.route) return "skipped";
  }
  let unresolved = false;
  let chosen = 0;
  for (const id of task.needs) {
    const phase = work[id].phase;
    const alternative = task.merge?.includes(id);
    if (phase === "skipped") {
      if (!alternative) return "skipped";
    } else if (phase !== "done") unresolved = true;
    else if (alternative) chosen++;
  }
  if (unresolved) return "pending";
  if (task.merge && !chosen) return "skipped";
  if (chosen > 1) reject("Competing inputs at " + task.id + ". Merge only mutually exclusive tasks.");
  return "ready";
}

/** Plans are already in topological order. Exhaustive symbolic execution makes an
 * ambiguous merge or an approval that can be skipped a draft-time error. */
export function pathsOf(plan: Plan): Path[] {
  const { tasks } = plan;
  if (!tasks.some((t) => t.routes || t.when || t.merge)) return [{ decisions: [], skipped: [] }];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const task of tasks) {
    const { id, when, needs, routes, merge } = task;
    if (routes && ((task.kind !== "agent" && task.kind !== "rule") || task.effect !== "read" || new Set(routes).size !== routes.length)) {
      reject("Use distinct route labels on a read-only agent or rule at " + id + ".");
    }
    if (when && (!needs.includes(when.task) || !byId.get(when.task)?.routes?.includes(when.route))) {
      reject("Select a declared route from a direct dependency at " + id + ".");
    }
    if (merge && (new Set(merge).size !== merge.length || merge.some((key) => !needs.includes(key) || key === when?.task))) {
      reject("Merge only distinct direct dependencies other than the decision at " + id + ".");
    }
    if (routes?.some((route) => !tasks.some((t) => t.when?.task === id && t.when.route === route))) {
      reject("Connect every route from " + id + " to at least one task.");
    }
  }
  const paths: Path[] = [];
  const reached = new Set<string>();
  const work: Record<string, Step> = Object.create(null);
  const decisions: Decision[] = [];
  function walk(index: number) {
    if (paths.length === MAX_PATHS) reject("Split this plan into systems with up to 32 reachable paths each.");
    for (let i = index; i < tasks.length; i++) {
      const task = tasks[i];
      if (gate(task, work) === "skipped") {
        work[task.id] = { phase: "skipped" };
        continue;
      }
      reached.add(task.id);
      if (task.effect === "external" && !task.needs.some((id) => byId.get(id)?.kind === "approval" && work[id].phase === "done")) {
        reject("Every active path to " + task.id + " needs its own direct human approval.");
      }
      if (task.routes) {
        for (const route of task.routes) {
          work[task.id] = { phase: "done", route };
          decisions.push({ task: task.id, route });
          walk(i + 1);
          decisions.pop();
        }
        return;
      }
      work[task.id] = { phase: "done" };
    }
    paths.push({ decisions: decisions.slice(), skipped: tasks.filter((t) => work[t.id].phase === "skipped").map((t) => t.id) });
  }
  walk(0);
  const impossible = tasks.find((t) => !reached.has(t.id));
  if (impossible) reject("No path reaches " + impossible.id + ". Merge alternatives explicitly or change the condition.");
  return paths;
}

/** Project a partial observation onto all compatible paths. Keep undecided branches visible. */
export function matchingPath(paths: Path[], probe: Decision): Path | undefined {
  const candidates = paths.filter((p) => p.decisions.some((d) => d.task === probe.task && d.route === probe.route));
  const first = candidates[0];
  if (!first || candidates.length === 1) return first;
  return {
    decisions: first.decisions.filter((d) => candidates.every((p) => p.decisions.some((x) => x.task === d.task && x.route === d.route))),
    skipped: first.skipped.filter((id) => candidates.every((p) => p.skipped.includes(id)))
  };
}
