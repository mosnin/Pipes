import type { QueueEntry } from "@/domain/cloud/projects";

export const selector = (role: string | undefined, readOnly: boolean, measurement = false) => (measurement ? "measure:" : readOnly ? "read:" : "any:") + (role || "");

/** The empty suffix is for workers that serve multiple roles. Role text is never interpreted. */
export function positions(entry: QueueEntry, closed: boolean) {
  const desired = new Map<string, number>();
  if (closed) return desired;
  desired.set("due", entry.nextCheck);
  if(entry.measurementRoles?.length) {
    desired.set(selector(undefined,true,true),entry.updatedAt);
    for(const role of entry.measurementRoles) desired.set(selector(role,true,true),entry.updatedAt);
  }
  for (const read of [false, true]) {
    const roles = read ? entry.readRoles ?? [] : entry.roles;
    if (!roles.length) continue;
    desired.set(selector(undefined, read), entry.updatedAt);
    for (const role of roles) desired.set(selector(role, read), entry.updatedAt);
  }
  return desired;
}

export function eligible(entry: QueueEntry, role?: string, readOnly = false, measurement = false, principal?: string) {
  const { restrictions, ...visible } = entry;
  if (restrictions) {
    // A role remains visible if any of its jobs is available to this principal.
    // Never emit the restriction lists (even on the generic HTTP queue).
    const held = restrictions.pools.map(pool => !principal || pool.includes(principal));
    const available = restrictions.jobs.filter(t => t.avoid.every(i => held[i] === false));
    const roles = new Set(available.map(t => t.role));
    const read = new Set(available.filter(t => t.read).map(t => t.role));
    visible.roles = visible.roles.filter(r => roles.has(r));
    visible.readRoles = visible.readRoles?.filter(r => read.has(r)) ?? [];
  }
  const matching = measurement ? (visible.measurementRoles ?? []) : readOnly ? (visible.readRoles ?? []) : visible.roles;
  return (role ? matching.includes(role) : matching.length > 0) ? { ...visible, roles: matching } : null;
}
