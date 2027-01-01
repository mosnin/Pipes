import { z } from "zod";
import { RunError } from "@/domain/runs/engine";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { assessEnvelope } from "./envelope";
import { routeModel, screen } from "./evaluation";
import { composeSystems, parentPath, ports, projectComposition, type Projection, type Wiring } from "./hierarchy";
import { CLOUD_LIMITS, invalid, parse } from "./plan";
import { addresses, compareReach } from "./reach";
import type { Version } from "./records";

const reference = z.string().regex(/^bp_[a-f0-9]{20,32}$/);
const location = z.string().min(1).max(399).regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,23}(?:\.[a-zA-Z][a-zA-Z0-9_-]{0,23}){0,15}$/);
export const changeSchema = z.strictObject({ root: reference, path: location, replacement: reference });
export const saveChangeSchema = changeSchema.extend({ review: z.string().regex(/^[a-f0-9]{64}$/) });
export type ChangeSpec = z.infer<typeof changeSchema>;
export type SaveChange = z.infer<typeof saveChangeSchema>;
export type PriorStage = {
  path: string; published: string; evaluation?: string; at?: number; review: string;
  added: number; opens?: number; closes?: number; changed: number; heldBack: number; removedApprovals: number; toolkitChanges?:number;
};
export type ChangeOrigin = SaveChange & {
  previous?: PriorStage[];
  source: string; parent: string; stages: number; heldBack: number;
  added: number; opens?: number; closes?: number; changed: number; removed: number; removedApprovals: number; toolkitChanges?:number;
};
type Component = Version | Projection;
type Stage = ReturnType<typeof composeSystems>;
type Step = { parent: Version; part: string; path: string; source: Version; parts: Version[] };
type Transfer = { from: string; to: string; direction: "send" | "receive"; shared: number; heldBack: string[]; renumbered: number };
const check = (s: string): never => { throw new RunError("release_gate", s); };

function preserve(before: Component, after: Component, direction: Transfer["direction"], keys?: string[]) {
  const boundary = direction === "send" ? "outputs" : "inputs";
  const left = ports(before.plan)[boundary], right = ports(after.plan)[boundary];
  const oldNames = addresses(before), newNames = addresses(after);
  const byName = new Map(right.map((id) => [newNames.get(id)!, id]));
  let renumbered = 0;
  const mapped = (keys ?? left).map((id) => {
    if (!left.includes(id)) invalid("The source link is no longer a boundary port.");
    const name = oldNames.get(id)!;
    const key = byName.get(name);
    if (!key) return check("The replacement cannot preserve the " + direction + " port " + name + ". Reconnect this boundary in the composer.");
    if (key !== id) renumbered++;
    return key;
  });
  const heldBack = right.filter((id) => !mapped.includes(id)).map((id) => newNames.get(id)!);
  if (heldBack.length && mapped.length > CLOUD_LIMITS.dependencies)
    check("The explicit port list exceeds the sharing limit. Split this component.");
  // A full selection can remain implicit. A future upgrade resolves the old
  // set against this exact immutable plan before changing the pin.
  return { selected: heldBack.length ? mapped : undefined, heldBack, renumbered, shared: mapped.length };
}

function rewire(step: Step, replacement: Component) {
  const wiring = step.parent.hierarchy!.wiring!;
  const transfers: Transfer[] = [];
  const parts = wiring.parts.map((part) => part.id === step.part ? { ...part, version: replacement.id } : part);
  const links = wiring.links.map((link) => {
    if (link.mode === "wait" || (link.from !== step.part && link.to !== step.part)) return link;
    const direction = link.from === step.part ? "send" : "receive";
    const { selected, ...result } = preserve(step.source, replacement, direction, link[direction]);
    transfers.push({ from: link.from, to: link.to, direction, ...result });
    const next = { ...link };
    if (selected) next[direction] = selected;
    else delete next[direction];
    return next;
  });
  const { name, goal, policy } = step.parent.plan;
  return { spec: { name, goal, policy, wiring: { parts, links } satisfies Wiring }, transfers };
}

function limits(v: Component) {
  const assessment = assessEnvelope(v.plan, v.hierarchy);
  return { tasks: v.plan.tasks.length, routes: assessment.total, funded: assessment.funded,
    initial: assessment.initial.budgetMicros, reserve: assessment.reserve.budgetMicros, budget: v.plan.policy.budgetMicros,
    approvals: assessment.reserve.reviews, effects: assessment.reserve.actions, leases: assessment.reserve.leases };
}

function forecast(v: Component) {
  const r = screen(v.plan, 440122, 96);
  return { model: routeModel(v.plan), trials: r.samples, passed: r.passed, lower: r.interval.lower,
    p95Ms: r.p95Ms, meanCostMicros: r.meanCostMicros };
}

type Point = {
  version: string; name: string; path: string; instance: string; transfers: Transfer[];
  before: ReturnType<typeof limits>; after: ReturnType<typeof limits>;
};

type Fetch = (id: string) => Promise<Version>;
type Lookup = (ids: string[]) => Promise<{ id: string; rev: number; state: string }[]>;
/**
 * Project the change from the leaf up to the selected root. Only the first
 * rebuilt parent is saveable. All later levels use ephemeral projections.
 * A human must publish each parent before that version can be reused.
 */
export async function planChange(input: unknown, fetch: Fetch, headers?: Lookup) {
  const request = parse(changeSchema, input);
  const cache = new Map<string, Promise<Version>>();
  function load(id: string) {
    if (!cache.has(id)) cache.set(id, fetch(id).then((v) => {
      if (v.id !== id) throw new RunError("not_found", "A component is unavailable.");
      return v;
    }));
    return cache.get(id)!;
  }
  const [root, next] = await Promise.all([load(request.root), load(request.replacement)]);
  if (next.state !== "published") check("The replacement needs a published version.");
  const selected = root.hierarchy?.frames.find((f) => f.path === request.path);
  if (!selected) invalid("Choose an existing instance in this version.");
  if (selected.version === next.id) invalid("Choose a different replacement version.");
  const steps: Step[] = [];
  let parent = root, path = "";
  for (const part of request.path.split(".")) {
    const wiring = parent.hierarchy?.wiring;
    if (!wiring) return check("This version includes local edits or generated tasks. Rebuild it in the composer before replacing a nested instance.");
    const pinned = wiring.parts.find((p) => p.id === part);
    if (!pinned) invalid("The component path does not match its parent.");
    const parts = await Promise.all(wiring.parts.map((p) => load(p.version)));
    const source = await load(pinned.version);
    steps.unshift({ parent, part, path, source, parts });
    path = path ? path + "." + part : part;
    parent = source;
  }
  if (parent.id !== selected.version || selected.adapted) check("The selected component was adapted in this system. Open the saved plan to review it.");
  if (steps.some((step) => step.parent.id === next.id)) check("Cannot mount an ancestor as its own replacement.");
  const stages: Point[] = [];
  let component: Component = next;
  let first!: Stage;
  const hypothetical = new Set<string>();
  for (const [i, step] of steps.entries()) {
    const { spec, transfers } = rewire(step, component);
    const id: string = "bp_" + (await sha256Hex(canonicalJson(["projection", step.parent.id, component.id, step.part]))).slice(0, 32);
    hypothetical.add(id);
    const built: Stage = i === 0 ? composeSystems(spec, [...step.parts, next]) : projectComposition(spec, [...step.parts, component]);
    if (i === 0) first = built;
    component = { id, state: "projection", ...built };
    stages.push({ version: step.parent.id, name: step.parent.plan.name, path: step.path, instance: step.part,
      transfers, before: limits(step.parent), after: limits(component) });
  }
  const projection = component;
  const { changes, ...access } = compareReach(root, projection, request.path);
  if (changes.some((row) => (row.direct && ["added", "removed", "direct"].includes(row.change)) || row.change === "indirect"))
    check("An explicit result boundary moved. Reconnect it in the composer.");
  const uses = root.hierarchy!.frames.filter((f) => f.version === selected.version).map((f) => f.path);
  const labels = (v: Component, is: "approval" | "external") => {
    const names = addresses(v);
    return v.plan.tasks.filter((t) => is === "approval" ? t.kind === "approval" : t.effect === "external").map((t) => names.get(t.id)!);
  };
  const requirements=(v:Component)=>{
    const names=addresses(v);
    return new Map(v.plan.tasks.map(t=>[names.get(t.id)!,t.toolkit]));
  };
  const oldTools=requirements(root),newTools=requirements(projection);
  const connections=[...new Set([...oldTools.keys(),...newTools.keys()])].sort().flatMap(task=>{
    const before=oldTools.get(task),after=newTools.get(task);
    return before===after?[]:[{task,...(before?{before}:{}),...(after?{after}:{})}];
  });
  const approvals = new Set(labels(projection, "approval"));
  const actions = new Set(labels(root, "external"));
  const removedApprovals = labels(root, "approval").filter((k) => !approvals.has(k));
  const addedActions = labels(projection, "external").filter((k) => !actions.has(k));
  const workflows = [...new Set([...Object.keys(root.pins), ...Object.keys(projection.pins)])].filter((id) =>
    root.pins[id] !== projection.pins[id]).map((id) => ({ id, before: root.pins[id], after: projection.pins[id] }));
  // Every mounted version in the new tree must still be published. Old
  // projects retain their old snapshots. Only actual rows enter the guard.
  const dependencies = [...new Set(projection.hierarchy!.frames.map((f) => f.version).filter((id) => !hypothetical.has(id)))];
  const missing = dependencies.filter((id) => !cache.has(id));
  const values = await Promise.all(cache.values());
  const secondary = !missing.length ? [] : headers ? await headers(missing) : await Promise.all(missing.map(load));
  const revisions = [...values, ...secondary].map(({ id, rev, state }) => ({ id, rev, state }))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const current = new Map(revisions.map((v) => [v.id, v]));
  if (revisions.length !== current.size || dependencies.some((id) => current.get(id)?.state !== "published"))
    check("The proposed tree contains an unpublished or unavailable descendant. Review its dependency first.");
  const prior = next.upgrade;
  const previous = prior && prior.root === request.root && prior.parent === selected.version && parentPath(prior.path) === request.path
    ? [...(prior.previous ?? []), { path: prior.path, published: next.id, ...(next.evaluationId ? { evaluation: next.evaluationId } : {}),
      ...(next.reviewedAt ? { at: next.reviewedAt } : {}), review: prior.review, added: prior.added,
      opens: prior.opens ?? 0, closes: prior.closes ?? 0, changed: prior.changed, heldBack: prior.heldBack, removedApprovals: prior.removedApprovals, ...(prior.toolkitChanges?{toolkitChanges:prior.toolkitChanges}:{}) }]
    : undefined;
  // Recompute on the server before saving. Revisions include every inspected
  // sibling and ancestor. Input, identities, current authorization state and
  // the compiler model all contribute to the review ID.
  const review = await sha256Hex(canonicalJson(["fabric1.change.v2", request, revisions, routeModel(projection.plan), first, previous]));
  const heldBack = stages.flatMap((stage) => stage.transfers).reduce((n, t) => n + t.heldBack.length, 0);
  const origin: ChangeOrigin = { ...request, review, ...(previous ? { previous } : {}), source: selected.version, parent: steps[0].parent.id,
    stages: stages.length, heldBack, added: access.total.added, opens: access.total.opens, closes: access.total.closes, removed: access.total.removed,
    changed: access.total.recipient + access.total.source, removedApprovals: removedApprovals.length, ...(connections.length?{toolkitChanges:connections.length}:{}) };
  const study = { origin, dependencies: dependencies.length, old: parent.plan.name, proposed: next.plan.name, uses, stages, access, workflows, removedApprovals, addedActions,connections,
    forecast: { before: forecast(root), after: forecast(projection) } };
  return { study, changes, first, revisions };
}

export type ProjectionStudy = Awaited<ReturnType<typeof planChange>>;
export function pageChange({ study, changes }: ProjectionStudy, offset = 0, limit = 10) {
  const n = Math.min(30, Math.max(1, Math.floor(limit)));
  const start = Math.max(0, Math.floor(offset));
  return { ...study, cases: changes.slice(start, start + n), total: changes.length, offset: start, more: changes.length > start + n };
}
export type ChangePage = ReturnType<typeof pageChange>;

export function verifyChange(plan: ProjectionStudy, review: string) {
  if (plan.study.origin.review !== review) throw new RunError("conflict", "The reviewed versions changed. Review the replacement again.");
  return plan.study.origin;
}

/** The published immediate parent becomes the next child's proposed replacement.
 * No level is skipped. This link is only an invitation to inspect a new study. */
export function nextChange(change: ChangeOrigin, published: string): ChangeSpec | undefined {
  const path = parentPath(change.path);
  return path ? { root: change.root, path, replacement: published } : undefined;
}
