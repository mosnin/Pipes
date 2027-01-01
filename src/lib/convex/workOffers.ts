import type { QueueEntry } from "@/domain/cloud/projects";

export const selector = (role: string | undefined, readOnly: boolean, measurement = false, turn=false,signal=false,timed=false) => (timed ? "timed:" : signal ? "signal:" : turn ? "turn:" : measurement ? "measure:" : readOnly ? "read:" : "any:") + (role || "");

/** The empty suffix is for workers that serve multiple roles. Role text is never interpreted. */
export function positions(entry: QueueEntry, closed: boolean) {
  const desired = new Map<string, number>();
  if (closed) return desired;
  desired.set("due", entry.nextCheck);
  if(entry.timedRoles?.length) {
    desired.set(selector(undefined,true,false,false,false,true),entry.updatedAt);
    for(const role of entry.timedRoles)desired.set(selector(role,true,false,false,false,true),entry.updatedAt);
  }
  if(entry.signalRoles?.length) {
    desired.set(selector(undefined,true,false,false,true),entry.updatedAt);
    for(const role of entry.signalRoles) desired.set(selector(role,true,false,false,true),entry.updatedAt);
  }
  if(entry.turnRoles?.length) {
    desired.set(selector(undefined,true,false,true),entry.updatedAt);
    for(const role of entry.turnRoles) desired.set(selector(role,true,false,true),entry.updatedAt);
  }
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

export function eligible(entry: QueueEntry, role?: string, readOnly = false, measurement = false, principal?: string, turn=false,toolkits?:string[],now=0,signal=false,timed=false) {
  if(timed&&(!readOnly||measurement||turn||signal||toolkits?.length))return null;
  if(measurement && turn || signal && (measurement||turn))return null;
  const { restrictions, ...visible } = entry;
  if (restrictions) {
    // A role remains visible if any of its jobs is available to this principal.
    // Never emit the restriction lists (even on the generic HTTP queue).
    const held = restrictions.pools.map(pool => !principal || pool.includes(principal));
    const capable=toolkits?new Set(toolkits):undefined;
    const available = restrictions.jobs.filter(t => t.avoid.every(i => held[i] === false)
      &&(!t.toolkit||((!capable||capable.has(t.toolkit))&&now>=(t.after??0))));
    const handoffs=new Set(available.filter(t=>t.timed).map(t=>t.role));
    if(visible.timedRoles)visible.timedRoles=visible.timedRoles.filter(r=>handoffs.has(r));
    const signals=new Set(available.filter(t=>t.signal).map(t=>t.role));
    if(visible.signalRoles)visible.signalRoles=visible.signalRoles.filter(r=>signals.has(r));
    const turns=new Set(available.filter(t=>t.turn).map(t=>t.role));
    if(visible.turnRoles)visible.turnRoles=visible.turnRoles.filter(r=>turns.has(r));
    const roles = new Set(available.filter(t=>!t.turn&&!t.signal&&!t.timed).map(t => t.role));
    const read = new Set(available.filter(t => !t.turn && !t.signal && !t.timed && t.read).map(t => t.role));
    visible.roles = visible.roles.filter(r => roles.has(r));
    visible.readRoles = visible.readRoles?.filter(r => read.has(r)) ?? [];
  }
  const matching = timed ? (visible.timedRoles??[]) : signal ? (visible.signalRoles??[]) : turn ? (visible.turnRoles??[]) : measurement ? (visible.measurementRoles ?? []) : readOnly ? (visible.readRoles ?? []) : visible.roles;
  return (role ? matching.includes(role) : matching.length > 0) ? { ...visible, roles: (signal||timed) && role ? [role] : matching } : null;
}
