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

export function eligible(entry: QueueEntry, role?: string, readOnly = false, measurement = false) {
  const matching = measurement ? (entry.measurementRoles ?? []) : readOnly ? (entry.readRoles ?? []) : entry.roles;
  return (role ? matching.includes(role) : matching.length > 0) ? { ...entry, roles: matching } : null;
}
