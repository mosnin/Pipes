import { invalid, planOf, type Plan, type TaskInput } from "./plan";

/** Add or rename a decision as one validated edit. Replace an existing consumer's
 * dependency by the joined result, preserving data barriers and grouping. */
export function branch(plan: Plan, source: string, labels: string[]): Plan {
  const task = plan.tasks.find((t) => t.id === source);
  if (!task || (task.kind !== "agent" && task.kind !== "rule") || task.effect !== "read") invalid("Select a read-only agent task.");
  if (task.routes) {
    const prior = task.routes;
    if (labels.length !== prior.length) invalid("Rename each existing route or change the branches in the definition.");
    return planOf({ ...plan, tasks: plan.tasks.map((t) => {
      if (t.id === source) return { ...t, routes: labels };
      if (t.when?.task === source) return { ...t, when: { task: source, route: labels[prior.indexOf(t.when.route)] } };
      return t;
    }) });
  }
  if (labels.length < 2 || labels.length > 8) invalid("Enter two to eight route names.");
  const taken = new Set(plan.tasks.map((t) => t.id));
  let seq = 1;
  const next = () => {
    while (taken.has("t" + seq)) seq++;
    return "t" + seq++;
  };
  const branches: TaskInput[] = labels.map((route) => ({
    id: next(), title: "Handle " + route, needs: [source], when: { task: source, route }
  }));
  const merge = branches.map((t) => t.id);
  const join: TaskInput = { id: next(), title: "Combine the selected result", needs: merge, merge };
  const replace = (id: string) => id === source ? join.id : id;
  const tasks = plan.tasks.flatMap((t): TaskInput[] => {
    if (t.id === source) return [{ ...t, routes: labels }, ...branches, join];
    if (!t.needs.includes(source)) return [t];
    return [{ ...t, needs: t.needs.map(replace), ...(t.merge ? { merge: t.merge.map(replace) } : {}),
      ...(t.waitOnly ? { waitOnly: t.waitOnly.map(replace) } : {}) }];
  });
  return planOf({ ...plan, tasks });
}
