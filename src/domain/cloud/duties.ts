import { timedPools } from "./timed/protocol";
import {offerAfter} from "./providers/check";
import type { Plan, Task } from "./plan";
import type { Project } from "./runtime";

// Internal to the scheduler. Store a principal once per opposing team even
// when it excludes many ready tasks. Never return this index in a work offer.
export type Restrictions = {
  pools: string[][];
  jobs: { role: string; toolkit?:string;after?:number;turn?:boolean;signal?:boolean;timed?:boolean; read: boolean; avoid: number[] }[];
};

export function dutyHistory(plan: Plan, p: Project) {
  const seats=timedPools(plan,p);
  const history = new Map<string, Set<string>>();
  for (const t of plan.tasks) {
    if (!t.duties) continue;
    const workers = p.work[t.id].workers;
    if (!workers?.length) continue;
    for (const { group, side } of t.duties) {
      const key = group + ":" + (side === "build" ? "review" : "build");
      const members = history.get(key) ?? new Set<string>();
      workers.forEach(worker => members.add(worker));
      history.set(key, members);
    }
  }
  return (task: Task) => seats.has(task.id)?[seats.get(task.id)!]:task.duties?.flatMap(d => {
    const members = history.get(d.group + ":" + d.side);
    return members ? [members] : [];
  }) ?? [];
}

export function restrictions(plan: Plan, p: Project, tasks: Task[]): Restrictions | undefined {
  const connected=tasks.some(t=>t.toolkit);
  if (!connected&&!tasks.some(t => t.duties||t.timed)) return;
  const opposite = dutyHistory(plan, p);
  const ids = new Map<Set<string>, number>();
  const jobs = tasks.map(t => ({
    ...(t.toolkit?{toolkit:t.toolkit,after:offerAfter(p.work[t.id].connection)}:{}),
    ...(t.turn?{turn:true}:{}), ...(t.signal?{signal:true}:{}), ...(t.timed?{timed:true}:{}), role: t.role, read: t.kind === "agent" && t.effect === "read",
    avoid: opposite(t).map(pool => {
      if (!ids.has(pool)) ids.set(pool, ids.size);
      return ids.get(pool)!;
    }),
  }));
  if (connected||ids.size) return { pools: [...ids.keys()].map(pool => [...pool]), jobs };
}
