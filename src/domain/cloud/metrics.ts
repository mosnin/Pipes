import { addDecision, eligible, exceeded, stages, type Decision, type Guards } from "./providers/guard-metrics";
import { matchesAuthority, type Authority } from "../../lib/convex/authority";
import type { RecordChange } from "../../lib/admetos/events-contract";

export const METRICS = "cloud_service_metrics";
export const WIDTH = 300_000;
export const HISTORY = 12;
export const MIN_CALLS = 20;
export const BUCKETS = [10, 25, 50, 100, 250, 500, 1000, 1500, 2000, 3000, 5000, 10_000, 30_000, 60_000, 120_000];
export const TARGETS = BUCKETS.slice(4, -1);
export const period = (time: number) => Math.floor(time / WIDTH) * WIDTH;
export const defaults = { enabled: false, share: false, alerts: true, errorPercent: 5, latencyMs: 2000 };
export type MetricPolicy = typeof defaults & {guardPercent?:number;shareGuards?:boolean};
export type Channel = "workspace" | "mcp";
export type Outcome = "ok" | "denied" | "conflicts" | "invalid" | "errors" | "limited";
export type Sample = { at: number; elapsed: number; channel: Channel; outcome: Outcome; replayed: boolean; guard?: Decision };
export type Condition = "insufficient" | "clear" | "errors" | "latency" | "holds";
type Counts = { calls: number; denied: number; conflicts: number; invalid: number; errors: number; limited: number; replays: number; mcp: number; guards?: Guards };
type Window = Counts & { start: number; peak: number; sum: number; histogram: number[] };
export type Reading = Counts & { start: number; peak: number; mean: number; p95: number; condition: Condition; partial: boolean };
export type Incident = { start: number; condition: Exclude<Condition, "insufficient"> };
export type Metrics = {
  rev: number; epoch: string; since: number; policy: MetricPolicy; authority?: Authority;
  open: Window | null; closed: Reading[]; incident: Incident | null;
};
export type Snapshot = Pick<Metrics, "since" | "epoch" | "policy" | "closed" | "incident"> & {
  current: Reading | null; paused: boolean; linked: boolean; configured: boolean; guardSchema?: 1;
};
export type MetricUpdate =
  | { op: "configure"; policy: MetricPolicy; userId: string; expected: string; epoch: string }
  | { op: "batch"; samples: Sample[] }
  | { op: "read" }
  | { op: "checkpoint"; epoch: string; start: number };
export type MetricRequest = { workspaceId: string; update: MetricUpdate };
export type MetricResult = Snapshot | "off" | "active" | "stale" | "denied" | "unavailable";

export function initialize(): Metrics {
  return { rev: -1, epoch: "", since: 0, policy: { ...defaults }, open: null, closed: [], incident: null };
}

function add(window: Window | null, sample: Sample, policy: MetricPolicy): Window {
  const w:Window = window ?? { start: period(sample.at), calls: 0, sum: 0, peak: 0, denied: 0, conflicts: 0, invalid: 0,
    errors: 0, limited: 0, replays: 0, mcp: 0, histogram: BUCKETS.map(() => 0) };
  const ms = Math.min(BUCKETS[BUCKETS.length - 1], Math.max(0, Math.round(sample.elapsed)));
  w.histogram[BUCKETS.findIndex((max) => ms <= max)]++;
  w.calls++;
  w.sum += ms;
  w.peak = Math.max(w.peak, ms);
  if (sample.channel === "mcp") w.mcp++;
  if (sample.replayed) w.replays++;
  if (sample.outcome !== "ok") w[sample.outcome]++;
  else if (policy.guardPercent && !sample.replayed && sample.guard) {
    const guards=w.guards??{};
    addDecision(guards,sample.guard);
    if(Object.keys(guards).length)w.guards=guards;
  }
  return w;
}

// An interval without enough data for the affected stage cannot signal
// recovery. Each stage stays open until its own next measurement or expiry.
export function activeHolds(rows:Reading[],limit?:number){
  if(!limit)return [];
  return stages.filter(stage=>{
    const t=rows.find(r=>!r.partial&&(r.guards?.[stage]?.commands??0)>=MIN_CALLS)?.guards?.[stage];
    return t&&exceeded(t,limit);
  });
}

export function summarize(w: Window, policy: MetricPolicy, since: number): Reading {
  const { sum, histogram, ...counts } = w;
  let remaining = Math.ceil(w.calls * .95);
  const p95 = BUCKETS[histogram.findIndex((n) => (remaining -= n) <= 0)] ?? BUCKETS[BUCKETS.length - 1];
  const partial = w.start < since;
  const held=policy.guardPercent&&stages.some(stage=>{
    const t=w.guards?.[stage];
    return t&&t.commands>=MIN_CALLS&&exceeded(t,policy.guardPercent!);
  });
  const condition = partial || w.calls < MIN_CALLS ? "insufficient" :
    w.errors * 100 >= policy.errorPercent * w.calls ? "errors" : p95 > policy.latencyMs ? "latency" : held ? "holds" : "clear";
  return { ...counts, mean: Math.round(sum / w.calls), p95, partial, condition };
}

export function metricEvent(epoch: string, r: Reading, shareGuards=false): RecordChange {
  const guards=shareGuards&&!r.partial?eligible(r.guards,MIN_CALLS):undefined;
  // The allowlist below is the entire metrics payload. Never spread an internal record here.
  return {
    change: "monitor.window_closed", kind: "monitor", id: epoch + "." + r.start, at: r.start + WIDTH,
    card: { is: "document", title: "Fabric1 service measurements" },
    data: { windowMs: WIDTH, start: r.start, calls: r.calls, mcp: r.mcp, denied: r.denied, conflicts: r.conflicts,
      invalid: r.invalid, errors: r.errors, limited: r.limited, replays: r.replays, meanMs: r.mean, peakMs: r.peak, p95UpperMs: r.p95, ...(guards?{guardedDispatch:guards}:{}) }
  };
}

/** Only a transaction with the current administrator's continuing grant may commit the result. */
export function checkpoint(state: Metrics, samples: Sample[], now: number) {
  const floor = period(now);
  const cutoff = floor - HISTORY * WIDTH;
  const events: RecordChange[] = [];
  let changed = state.closed.some((r) => r.start < cutoff) || !!(state.incident && state.incident.start < cutoff);
  state.closed = state.closed.filter((r) => r.start >= cutoff);
  if (state.incident && state.incident.start < cutoff) state.incident = null;
  if (state.open && state.open.start < floor) {
    const r = summarize(state.open, state.policy, state.since);
    if (r.start >= cutoff) {
      state.closed.unshift(r);
      const condition=r.condition==="clear"&&activeHolds(state.closed,state.policy.guardPercent).length?"holds":r.condition;
      if (state.policy.alerts && condition !== "insufficient" && state.incident?.condition !== condition) {
        state.incident = condition === "clear" && !state.incident ? null : { start: r.start, condition };
      }
      if (state.policy.share && !r.partial && r.calls >= MIN_CALLS) events.push(metricEvent(state.epoch, r, !!state.policy.guardPercent && state.policy.shareGuards===true));
    }
    state.open = null;
    changed = true;
  }
  let schedule = false;
  for (const s of samples) {
    // Drop late data, earlier consent periods and invalid clocks. Never reopen a sealed interval.
    if (!s || !["workspace","mcp"].includes(s.channel) || typeof s.replayed!=="boolean" ||
        !["ok","denied","conflicts","invalid","errors","limited"].includes(s.outcome) ||
        !Number.isSafeInteger(s.at) || !Number.isFinite(s.elapsed) || s.elapsed < 0 || s.at - s.elapsed < state.since ||
        s.at > now + 2_000 || period(s.at) !== floor || (state.open && state.open.start !== floor) ||
        (state.closed[0]?.start ?? -1) >= floor) continue;
    if (!state.open) schedule = true;
    state.open = add(state.open, s, state.policy);
    changed = true;
  }
  return { events, changed, schedule };
}

export function canDeliver(state: Metrics | undefined, live: Authority | null, subject: string, orgId: string, now: number) {
  if (!state?.policy.enabled || !state.policy.share || !state.authority || state.authority.organization !== orgId ||
      !matchesAuthority(live, state.authority)) return false;
  const prefix = "urn:admetos:pipes:monitor:" + state.epoch + ".";
  if (!subject.startsWith(prefix)) return false;
  const start = Number(subject.slice(prefix.length));
  return Number.isSafeInteger(start) && start >= state.since && start === period(start) &&
    start >= period(now) - HISTORY * WIDTH && start + WIDTH <= now;
}

export function snapshot(state: Metrics, live: boolean, linked: boolean, configured: boolean): Snapshot {
  const { epoch, since, policy, closed, incident } = state;
  const paused = policy.enabled && !live;
  return { epoch, since, policy, guardSchema: 1, closed: paused ? [] : closed, incident: paused ? null : incident,
    current: !paused && state.open ? summarize(state.open, policy, since) : null, paused, linked, configured };
}

export type MetricChange = { result: MetricResult; save?: Metrics; events?: RecordChange[]; schedule?: boolean; audit?: ReturnType<typeof policyAudit> };
function policyAudit(actorId: string, workspaceId: string, policy: MetricPolicy, now: number) {
  return { workspaceId, actorType: "user" as const, actorId, action: "monitor.configure", targetType: "workspace", targetId: workspaceId,
    outcome: "success" as const, createdAt: new Date(now).toISOString(), metadata: JSON.stringify(policy) };
}

export function principal(state: Metrics, update: MetricUpdate) {
  return update.op === "configure" ? update.userId : state.authority?.userId;
}

/** The storage adapter reads membership, the organization and the current epoch in the same transaction. */
export function reduceMetrics(request: MetricRequest, state: Metrics, grant: Authority | null, linked: boolean, configured: boolean, now: number): MetricChange {
  const { workspaceId, update } = request;
  if (update.op === "configure") {
    if (!grant || grant.level !== "Admin" || grant.userId !== update.userId) return { result: "denied" };
    if (state.epoch !== update.expected) return { result: "stale" };
    const policy = update.policy;
    if ((policy.guardPercent!==undefined && (!policy.enabled || !Number.isInteger(policy.guardPercent) || policy.guardPercent<1 || policy.guardPercent>100)) ||
        (policy.shareGuards && (!policy.guardPercent || !policy.share)))return {result:"unavailable"};
    if (policy.share && (!policy.enabled || !linked || !configured || !grant.organization)) return { result: "unavailable" };
    const save = { ...initialize(), rev: state.rev + 1, epoch: update.epoch, policy, since: now,
      ...(policy.enabled ? { authority: grant } : {}) };
    return { result: snapshot(save, true, linked, configured), save, audit: policyAudit(grant.userId, workspaceId, policy, now) };
  }
  const read = update.op === "read";
  if (!state.policy.enabled || (update.op === "checkpoint" && update.epoch !== state.epoch)) {
    return { result: read ? snapshot(state, false, linked, configured) : "off" };
  }
  if (!state.authority || !matchesAuthority(grant, state.authority)) {
    // A re-invitation must never resume an expired approval.
    const cleared = { ...initialize(), policy: state.policy, epoch: state.epoch, since: state.since, rev: state.rev + 1 };
    return { result: read ? snapshot(cleared, false, linked, configured) : "off", ...(state.authority ? { save: cleared } : {}) };
  }
  const { events, changed, schedule } = checkpoint(state, update.op === "batch" ? update.samples : [], now);
  const result = read ? snapshot(state, true, linked, configured) : "active";
  if (!changed) return { result };
  state.rev++;
  return { result, save: state, schedule, events: configured && linked ? events : [] };
}

/** Invalidate activity only when the incident changes. Updating every sample would
 * turn background reads into a stream of unnecessary dashboard requests. */
export const ALERTS = "cloud_monitor_summary";
export function signal(state: Metrics) {
  const incident = state.incident;
  if (!incident || !state.policy.alerts) return null;
  const { condition, start } = incident;
  const id = state.epoch + "." + start;
  return { id: "service." + id, at: start + WIDTH, href: "/monitor?tab=service&window=" + id,
    title: "Service monitoring", topic: condition === "clear" ? "completed" as const : "issue" as const,
    detail: condition === "clear" ? "Service returned within limits" : condition === "errors" ?
      "Service errors reached the alert threshold" : condition === "holds" ?
      "Connection holds reached the dispatch threshold" : "Response time exceeded the P95 target" };
}
