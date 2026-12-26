import type { Version } from "./records";
import type { Project } from "./runtime";
import { decide } from "./rule";

/** Bound the provider read even for a maximal project. An outcome includes
 * statuses only. The project input stays in the same database transaction. */
export const SHADOW_LIMIT = 10;
export function shadow(version: Version, projects: (Project | null)[], more = false) {
  const origin = version.threshold;
  if (!origin || !version.parent) return null;
  const task = version.plan.tasks.find((t) => t.id === origin.task);
  const rule = task?.rule;
  if (!rule || task?.kind !== "rule" || rule.source || rule.op !== origin.op || rule.field !== origin.field ||
      rule.value !== origin.value || task.routes?.length !== 2) return null;
  const exceptions: { project: string; observed: string; proposed?: string; error?: string; accepted: boolean }[] = [];
  let same = 0, changed = 0, stopped = 0, skipped = 0, newer = 0, accepted = 0, costMicros = 0;
  let tokens = 0, metered = true;
  const window = projects.slice(0, SHADOW_LIMIT);
  for (const p of window) {
    if (!p || p.trial || p.version !== version.parent || (p.state !== "completed" && p.state !== "failed")) {
      skipped++;
      continue;
    }
    const work = p.work[origin.task];
    const observed = work?.route;
    if (work?.phase !== "done" || !observed || !task.routes.includes(observed)) {
      skipped++;
      continue;
    }
    if (p.createdAt > version.createdAt) newer++;
    costMicros += work.charged;
    if (work.usage?.receipts === work.attempt) tokens += work.usage.inputTokens + work.usage.outputTokens;
    else metered = false;
    const decision = decide(rule, p.input);
    const approved = p.assessment?.outcome === "accepted";
    if ("error" in decision) {
      stopped++;
      exceptions.push({ project: p.id, observed, error: decision.error, accepted: approved });
    } else {
      const proposed = task.routes[decision.matches ? 0 : 1];
      if (proposed === observed) { same++; continue; }
      changed++;
      exceptions.push({ project: p.id, observed, proposed, accepted: approved });
    }
    if (approved) accepted++;
  }
  const compared = same + changed + stopped;
  return { version: version.id, parent: version.parent, task: origin.task, more: more || projects.length > SHADOW_LIMIT,
    scanned: window.length, compared, skipped, newer, same, changed, stopped, accepted, costMicros,
    tokens: metered && compared ? tokens : null, exceptions };
}
export type Shadow = NonNullable<ReturnType<typeof shadow>>;
