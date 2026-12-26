import { seededUniform } from "@/domain/evals/estimators";
import { planOf } from "@/domain/cloud/plan";
import type { response } from "@/domain/cloud/records";
import type { Command, Identity } from "@/domain/cloud/runtime";

export const examplePlan = planOf({
  name: "Incident review", goal: "Compare customer impact with operational history and prepare a response.",
  tasks: [
    { id: "account", title: "Check account tier", durationMs: 55000 },
    { id: "agreement", title: "Find response target", durationMs: 49000 },
    { id: "incidents", title: "Trace related incidents", durationMs: 12000 },
    { id: "impact", title: "Estimate customer impact", durationMs: 22000, needs: ["incidents"] },
    { id: "summary", title: "Prepare incident summary", durationMs: 11000, needs: ["account", "agreement", "impact"] }
  ],
  policy: { parallelism: 2, attempts: 3 }
});
const times: Record<string, number> = { account: 16000, agreement: 19000, incidents: 68000, impact: 21000, summary: 11300 };
export const cases = 24;

/** Drive the same lease/report protocol as interactive work, with two simulated workers and a virtual clock. */
export function incidentSeries(start: (index: number, at: number) => string,
  act: (id: string, command: Command, actor: Identity, at: number) => ReturnType<typeof response>, until: number) {
  const draw = seededUniform(1776);
  for (let i = cases; i > 0; i--) {
    let at = until - i * 300000;
    const id = start(cases - i + 1, at);
    const speed = 0.9 + draw() * 0.2;
    let active: { actor: Identity; taskId: string; attempt: number; end: number }[] = [];
    const free: Identity[] = [{ type: "agent", id: "sample-A" }, { type: "agent", id: "sample-B" }];
    let completed = 0;
    while (completed < examplePlan.tasks.length) {
      while (free.length) {
        const actor = free[0];
        const { work } = act(id, { op: "claim", leaseSeconds: 180 }, actor, at);
        if (!work) break;
        const elapsed = Math.round(times[work.taskId] * (0.85 + draw() * 0.3) * speed);
        active.push({ actor, taskId: work.taskId, attempt: work.attempt, end: at + elapsed });
        free.shift();
      }
      if (!active.length) throw new Error("This example expects two available workers.");
      at = Math.min(...active.map((item) => item.end));
      for (const { actor, taskId, attempt } of active.filter((a) => a.end === at)) {
        act(id, { op: "report", taskId, attempt, success: true, costMicros: 1500,
          result: "Sample receipt for " + taskId, usage: { inputTokens: 210, outputTokens: 30 } }, actor, at);
        free.push(actor);
        completed++;
      }
      active = active.filter((a) => a.end > at);
    }
  }
}
