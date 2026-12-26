import { MAX_LINKS, objectUrn, type AdmetosEnvelope, type Link, type RecordChange } from "../../lib/admetos/events-contract";
import { matchesAuthority, type Authority } from "../../lib/convex/authority";
import type { Plan } from "./plan";
import type { Change, Project, WorkState } from "./runtime";

export const DIRECTORY = "cloud_task_directory";
type Receipt = { at: number; status: "sent" | "dead"; state?: string };
export type Directory = {
  rev: number; grant: Authority; generation: number; enabled: boolean; at: number; related?: boolean;
  receipts: Record<string, Receipt>;
};

export const isTaskEvent = (type: string) => type === "com.admetos.pipes.task.changed" || type === "com.admetos.pipes.task.deleted";

export function reference(env: AdmetosEnvelope) {
  if (!isTaskEvent(env.type)) return;
  const match = /^urn:admetos:pipes:(task|task_links|project_ref):(prj_[0-9a-f]{32})\.([1-9][0-9]{0,12})\.([1-9][0-9]{0,2})$/.exec(env.subject);
  if (!match || Number(match[4]) > 128) return;
  return { key: match[1] + "." + match[4], project: match[2], generation: Number(match[3]), removal: env.type.endsWith(".deleted") };
}

/** A new grant uses fresh subjects. Old deletions remain useful even after reconnecting. */
export function permits(directory: Directory | undefined, live: Authority | null, env: AdmetosEnvelope, orgId?: string) {
  const ref = reference(env);
  if (!ref || !directory || !orgId || orgId !== env.orgid) return false;
  if (ref.removal) return ref.generation < directory.generation || (!directory.enabled && directory.generation === ref.generation);
  return directory.enabled && directory.generation === ref.generation && directory.grant.organization === orgId &&
    matchesAuthority(live, directory.grant);
}

/** Ignore old deliveries racing with a new state, withdrawal, or a different sharing lifetime. */
export function acknowledge(directory: Directory, env: AdmetosEnvelope, status: Receipt["status"]): Directory | undefined {
  const ref = reference(env);
  if (!ref || ref.generation !== directory.generation || ref.removal === directory.enabled) return;
  const at = Date.parse(env.time);
  const old = directory.receipts[ref.key];
  if (!Number.isFinite(at) || at < directory.at || (old && (old.at > at || (old.at === at && old.status === "sent")))) return;
  const state = env.data.object?.is === "work" ? env.data.object.state : undefined;
  const receipt = { at, status, ...(state ? { state } : {}) };
  return { ...directory, receipts: { ...directory.receipts, [ref.key]: receipt } };
}

function cardState(p: Project, item: WorkState) {
  if (item.phase === "done") return "done";
  if (item.phase === "skipped") return "canceled";
  if (p.state === "canceled" || p.state === "failed") return "canceled";
  return item.phase === "pending" ? "open" : "active";
}

export function taskReference(project: string, generation: number, slot: number) {
  return objectUrn("task", project + "." + generation + "." + slot);
}

export function cardCount(plan: Plan) {
  return plan.tasks.length + plan.tasks.filter((t) => t.needs.length > MAX_LINKS - 1).length;
}

/**
 * Stable ordinal slots refer to the immutable task order. Nothing here depends on a
 * task's user-supplied ID, title or content except to look up its position or state.
 * A prerequisite page handles fan-in 20..32 without truncating a single dependency.
 */
export function taskCards(p: Project, plan: Plan, changes?: Change[]): RecordChange[] {
  const sharing = p.sharing;
  if (!sharing || (changes && !sharing.enabled) || p.trial) return [];
  const { generation, enabled, at } = sharing;
  const slots = new Map(plan.tasks.map((t, i) => [t.id, i + 1]));
  const updated = new Set(changes?.filter((c) => c.type !== "renewed").map((c) => c.taskId));
  const stopped = p.state === "canceled" || p.state === "failed";
  const events: RecordChange[] = [];
  for (const [i, task] of plan.tasks.entries()) {
    const item = p.work[task.id];
    if (changes && !updated.has(task.id) && !(stopped && item.phase !== "done")) continue;
    const slot = i + 1;
    const id = p.id + "." + generation + "." + slot;
    const change = enabled ? "task.changed" : "task.deleted";
    const title = "Task " + String(slot).padStart(3, "0");
    const links: Link[] = [{ rel: "part_of", urn: objectUrn("project", p.id) }];
    const deps: Link[] = task.needs.map((parent) => ({ rel: "from", urn: taskReference(p.id, generation, slots.get(parent)!) }));
    if (deps.length > MAX_LINKS - 1) {
      links.push({ rel: "from", urn: objectUrn("task_links", id) });
      if (!changes) events.push({ id, at, version: p.rev, change, kind: "task_links",
        card: { is: "document", title: title + " prerequisites" }, links: deps.slice(MAX_LINKS - 2) });
    }
    links.push(...deps.slice(0, MAX_LINKS - links.length));
    events.push({ id, at, version: p.rev, change, kind: "task",
      card: { is: "work", title, state: cardState(p, item) }, links });
  }
  return events;
}

/** Deliberately separate from the project event. Revocation removes the cross-application edge as well. */
export function projectReference(p: Project, related?: string): RecordChange {
  const { generation, enabled, at } = p.sharing!;
  return {
    id: p.id + "." + generation + ".1", kind: "project_ref", at, version: p.rev,
    change: enabled ? "task.changed" : "task.deleted", card: { is: "document", title: "Related work" },
    links: [{ rel: "part_of", urn: objectUrn("project", p.id) }, ...(related ? [{ rel: "about" as const, urn: related }] : [])]
  };
}

export function delivery(p: Project, plan: Plan, directory?: Directory) {
  const total = cardCount(plan) + Number(!!directory?.related);
  const related = directory?.related && directory.receipts["project_ref.1"];
  let sent = Number(!!related && related.status === "sent");
  let failed = Number(!!related && related.status === "dead");
  if (directory) for (const [i, task] of plan.tasks.entries()) {
    const slot = i + 1;
    const main = directory.receipts["task." + slot];
    if (main?.status === "dead") failed++;
    else if (main && (!directory.enabled || main.state === cardState(p, p.work[task.id]))) sent++;
    if (task.needs.length > MAX_LINKS - 1) {
      const more = directory.receipts["task_links." + slot];
      if (more?.status === "dead") failed++;
      else if (more?.status === "sent") sent++;
    }
  }
  return { total, sent, failed, pending: directory ? total - sent - failed : 0 };
}
