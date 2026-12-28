import { z } from "zod";
import { registerRetest } from "./stress/retest";
import { retainedPool, retainedTurns } from "./records";
import { checkSharedText } from "./shared-text";
import { assertCan, type Permission } from "@/domain/permissions";
import { findStartNode, RunError } from "@/domain/runs/engine";
import type { RunService } from "@/domain/runs/service";
import type { WorkflowSnapshot } from "@/domain/runs/types";
import { canonicalJson, sha256Hex, snapshotVersionId } from "@/domain/runs/version";
import { drainSoon } from "@/lib/admetos/events";
import { objectUrn } from "@/lib/admetos/events-contract";
import { hasCapability, type AgentCapability } from "@/lib/protocol/capabilities";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { testWindow, type TestRequest } from "./testing";
import { outcomes, recent } from "./window";
import { pageChange, planChange, saveChangeSchema, verifyChange, type ProjectionStudy } from "./upgrade";
import { mounts, usagePage, type Mount } from "./mounts";
import { learn, replayCheck, type ReplayOrigin } from "./learning";
import { evaluate, routeModel, objectives } from "./evaluation";
import { evaluationEvent } from "./events";
import { MOUNT_KIND, EVAL_KIND, PIN_KIND, RELEASE_KIND, REPORT_SUMMARY, VERSION_SUMMARY } from "./kinds";
import {reservationSchema,reserveVersion} from "./reservations/draft";
import { prepareReview } from "./study-review";
import { invalid, linePlan, parse, planOf, policySchema } from "./plan";

import { feedbackSources, readRefinement, refineSystems } from "./feedback";
import { composeSystems,parseComposition,revisedHierarchy,type Hierarchy } from "./hierarchy";
import { challenge, compose, type Study } from "./synthesis";
import { reportInfo, versionInfo, retainedMeasurement, retainedPlacement, type Version, type VersionInfo, type Report } from "./records";
export { checkSharedText };
export { reportInfo, versionInfo, type Version, type Report, type VersionInfo, type ReportInfo } from "./records";
export type Runtime = { repos: RepositorySet; runs: RunService; now: () => number; readProviders?: import("./providers/check").ReadProviders };
export type Pin = { workflowId: string; versionId: string; snapshot: WorkflowSnapshot };

const briefSchema = z.strictObject({
  name: z.string().trim().min(1).max(100), goal: z.string().trim().min(1).max(1200),
  steps: z.string().max(24000).optional(), policy: policySchema.partial().optional()
});
const settingsSchema = z.strictObject({
  objective: z.enum(objectives).optional(),
  seed: z.number().int().min(0).max(0xffffffff).optional(),
  trials: z.number().int().min(24).max(512).optional(), rounds: z.number().int().min(1).max(16).optional()
});

import { designGuard } from "./design-access";

export const absent = () => new RunError("not_found", "This record is unavailable in the current workspace.");
export const conflict = (message: string) => new RunError("conflict", message);
export const uniqueId = async (prefix: string, parts: unknown) => prefix + "_" + (await sha256Hex(canonicalJson(parts))).slice(0, 32);
export const pinId = (workspace: string, workflow: string, version: string) => uniqueId("pin", [workspace, workflow, version]);
export function authorize(ctx: AppContext, permission: Permission = "workflows.view", capability: AgentCapability = "systems:read") {
  assertCan(ctx, permission);
  if (ctx.systemScope || (ctx.actorType === "agent" && !hasCapability(ctx.capabilities, capability))) {
    throw new RunError("not_allowed", "This operation needs a workspace grant with " + capability + ".");
  }
}

export async function record(repos: RepositorySet, ctx: AppContext, targetType: string, targetId: string, action: string) {
  void drainSoon();
  // The transition journal and bus change already committed. An unavailable secondary index cannot replay a command.
  await repos.audits.add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId,
    action, targetType, targetId, outcome: "success" }).catch(() => undefined);
}

export async function read<T>(repo: RepositorySet, ctx: AppContext, kind: string, id: string): Promise<T> {
  const item = await repo.documents.get<T>(kind, id);
  if (!item || item.workspaceId !== ctx.workspaceId) throw absent();
  return item.data;
}

/** Immutable content, mutable release status. A decision is scoped to exactly one version. */
export function catalog({ repos, runs, now }: Runtime) {
  const version = (ctx: AppContext, id: string) => read<Version>(repos, ctx, RELEASE_KIND, id);
  const report = (ctx: AppContext, id: string) => read<Report>(repos, ctx, EVAL_KIND, id);

  async function pin(ctx: AppContext, workflowId: string, expected?: string) {
    if (!expected) throw absent();
    const stored = await read<Pin>(repos, ctx, PIN_KIND, await pinId(ctx.workspaceId, workflowId, expected));
    if (stored.workflowId !== workflowId || stored.versionId !== expected || await snapshotVersionId(stored.snapshot) !== expected) throw absent();
    return stored;
  }

  async function usages(ctx: AppContext, id: string) {
    authorize(ctx);
    await version(ctx, id);
    const [indexed, history] = await Promise.all([
      recent<Mount>(repos, ctx, MOUNT_KIND, 51, id),
      recent<VersionInfo>(repos, ctx, VERSION_SUMMARY, 151)
    ]);
    const items = indexed.filter((row) => row.data.child === id && row.id === row.data.parent + "." + id).map((row) => row.data);
    // Versions saved before mount indexing retain their immediate sources.
    // Recover candidate parents from a bounded window, then check the real frames.
    const candidates = new Set([id, ...items.map((row) => row.parent)]);
    for (let i = 0; i < 16; i++) {
      const count = candidates.size;
      for (const { data } of history) if (data.sources?.some((v) => candidates.has(v))) candidates.add(data.id);
      if (candidates.size === count) break;
    }
    const missing = [...candidates].filter((k) => k !== id && !items.some((r) => r.parent === k));
    for (const key of missing.slice(0, Math.min(12, Math.max(0, 51 - items.length)))) {
      const parent = await version(ctx, key);
      const match = mounts(ctx.workspaceId, parent).find((r) => r.refId === id);
      if (match) items.push(match.data);
    }
    return usagePage(items.slice(0, 50), items.length > 50 || missing.length > 12, history.length > 150);
  }

  async function inspect(ctx: AppContext, input: unknown) {
    authorize(ctx);
    return planChange(input, (id) => version(ctx, id), repos.documents.releaseHeaders ?
      (ids) => repos.documents.releaseHeaders!(ctx.workspaceId, ids) : undefined);
  }

  async function changeGuard(ctx: AppContext, analysis: ProjectionStudy, requiresOpen: boolean) {
    const parent = analysis.revisions.find((v) => v.id === analysis.study.origin.parent)!;
    return releaseGuard(ctx, parent, analysis.revisions, requiresOpen);
  }

  async function releaseGuard(ctx: AppContext, parent: { id:string; rev:number },
    versions: { id: string; state: string; rev: number }[], requiresOpen:boolean) {
    const authority = await repos.memberships.authority(ctx.workspaceId, "Editor", ctx.userId);
    if (!authority) throw new RunError("not_allowed", "This action needs current editor access.");
    return {
      guard: { kind: RELEASE_KIND, id: parent.id, expectedRev: parent.rev, authority,
        releases: { kind: VERSION_SUMMARY, versions } },
      dispatch: { workspaceId: ctx.workspaceId, userId: ctx.userId, actorType: ctx.actorType, actorId: ctx.actorId, ...(ctx.mcpTool?{mcpTool:ctx.mcpTool}:{}), requiresOpen }
    };
  }

  async function upgrade(ctx: AppContext, raw: unknown) {
    authorize(ctx, "workflows.edit", "systems:design");
    const { review, ...input } = parse(saveChangeSchema, raw);
    const analysis = await inspect(ctx, input);
    const upgrade = verifyChange(analysis, review);
    const { plan, ...origin } = analysis.first;
    const edited = await draft(ctx, { plan, parent: upgrade.parent }, { ...origin, upgrade }, analysis);
    const confirmation = await evaluateVersion(ctx, edited.id, { trials: 128, rounds: 1, seed: 440293 });
    return { version: versionInfo(edited), evaluation: reportInfo(confirmation) };
  }

  async function draft(ctx: AppContext, input: { plan?: unknown; brief?: unknown; parent?: string },
    origin?: { pins: Record<string, string>; upgrade?: Version["upgrade"]; stress?:Version["stress"]; placement?: Version["placement"]; pool?:Version["pool"]; reviewing?:Version["reviewing"]; turns?:Version["turns"]; measuring?:Version["measuring"]; measurementSpec?:Version["measurementSpec"]; sources?: string[]; hierarchy?:Hierarchy; study?: Study; replay?: ReplayOrigin; voting?: Version["voting"]; cutoff?: Version["cutoff"]; threshold?: Version["threshold"] }, reviewed?: ProjectionStudy) {
    authorize(ctx, "workflows.edit", "systems:design");
    if ((input.plan == null) === (input.brief == null)) invalid("Supply one structured plan or one brief.");
    const plan = input.plan ? planOf(input.plan) : linePlan(parse(briefSchema, input.brief));
    checkSharedText(plan);
    if(plan.tasks.some(t=>t.timed)){
      authorize(ctx);
      const {verifyTimed}=await import("./timed/compile");
      const {studioService,asRequestError}=await import("@/domain/studio/service");
      const service=studioService(repos);
      try{await verifyTimed(plan,id=>service.version(ctx,id));}catch(error){return asRequestError(error);}
    }
    if(plan.tasks.some(t=>t.signal)){
      authorize(ctx);
      const {verifySources}=await import("./signals/compile");
      const {studioService,asRequestError}=await import("@/domain/studio/service");
      const service=studioService(repos);
      try{await verifySources(plan,id=>service.version(ctx,id));}catch(error){return asRequestError(error);}
    }
    const previous = input.parent ? await version(ctx, input.parent) : null;
    const pins: Record<string, string> = {};
    const workflows = [...new Set(plan.tasks.flatMap((task) => task.workflowId ? [task.workflowId] : []))];
    if (workflows.length > 16) invalid("A system can reference at most 16 distinct workflows.");
    const inserts = [];
    let totalBytes = 0;
    for (const workflowId of workflows) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(workflowId) || Object.hasOwn(Object.prototype, workflowId)) throw absent();
      if (origin && Object.hasOwn(origin.pins, workflowId)) {
        const frozen = await pin(ctx, workflowId, origin.pins[workflowId]);
        totalBytes += new TextEncoder().encode(JSON.stringify(frozen)).length;
        if (totalBytes > 640_000) invalid("Split the referenced workflows into smaller systems.");
        pins[workflowId] = frozen.versionId;
        continue;
      }
      const frozen = await runs.snapshot(workflowId).catch(() => null);
      if (!frozen || frozen.workspaceId !== ctx.workspaceId) throw absent();
      findStartNode(frozen.snapshot);
      pins[workflowId] = frozen.versionId;
      const id = await pinId(ctx.workspaceId, workflowId, frozen.versionId);
      const data: Pin = { workflowId, versionId: frozen.versionId, snapshot: frozen.snapshot };
      totalBytes += new TextEncoder().encode(JSON.stringify(data)).length;
      if (totalBytes > 640_000) invalid("Split the referenced workflows into smaller systems.");
      inserts.push({ kind: PIN_KIND, id, workspaceId: ctx.workspaceId, refId: workflowId, data });
    }
    const provenance = { ...(origin?.stress ? {stress:origin.stress} : {}), ...(origin?.pool ? {pool:origin.pool} : retainedPool(previous, plan, pins)),...(origin?.turns?{turns:origin.turns}:retainedTurns(previous,plan)),
      ...(origin?.placement ? { placement: origin.placement } : retainedPlacement(previous,plan)), ...(origin?.upgrade ? { upgrade: origin.upgrade } : {}), ...(origin?.measuring?{measuring:origin.measuring,measurementSpec:origin.measurementSpec}:retainedMeasurement(previous,plan)), ...(origin?.reviewing?{reviewing:origin.reviewing}:{}), ...(origin?.hierarchy?{hierarchy:origin.hierarchy}:{}), ...(origin?.cutoff ? { cutoff: origin.cutoff } : {}), ...(origin?.threshold ? { threshold: origin.threshold } : {}), ...(origin?.voting ? { voting: origin.voting } : {}), ...(origin?.replay ? { replay: origin.replay } : {}), ...(origin?.study ? { study: origin.study } : {}),
      ...(origin?.sources?.length ? { sources: origin.sources } : {}) };
    const id = await uniqueId("bp", [ctx.workspaceId, plan, pins, ...(Object.keys(provenance).length ? [provenance] : [])]);
    const value: Version = { id, plan, pins, ...provenance, ...(previous && previous.id !== id ? { parent: previous.id } : {}),
      createdAt: now(), createdBy: ctx.actorId, rev: 0, state: "draft" };
    const committed = await repos.documents.commit({
      put: { kind: RELEASE_KIND, id, workspaceId: ctx.workspaceId, data: value, expectedRev: -1 },
      ...(reviewed ? await changeGuard(ctx, reviewed, false) : designGuard(ctx)),
      inserts: [...inserts, ...mounts(ctx.workspaceId, value), { kind: VERSION_SUMMARY, id, workspaceId: ctx.workspaceId, data: versionInfo(value) }]
    });
    if (!committed.ok) {
      if (reviewed && committed.currentRev === -1) throw conflict("The release or access changed. Check the replacement again.");
      return version(ctx, id);
    }
    await record(repos, ctx, "blueprint", id, "blueprint.created");
    return value;
  }

  async function evaluateVersion(ctx: AppContext, id: string, options: unknown = {}) {
    authorize(ctx, "workflows.edit", "systems:design");
    const current = await version(ctx, id);
    const settings = parse(settingsSchema, options);
    const key = await uniqueId("ev", [ctx.workspaceId, id, routeModel(current.plan), settings]);
    const saved = await repos.documents.get<Report>(EVAL_KIND, key);
    if (saved?.workspaceId === ctx.workspaceId) return saved.data;
    const data: Report = { id: key, version: id, createdAt: now(), report: evaluate(current.plan, settings), rev: 0 };
    const committed = await repos.documents.commit({
      ...designGuard(ctx),
      put: { kind: EVAL_KIND, id: key, workspaceId: ctx.workspaceId, refId: id, data, expectedRev: -1 },
      inserts: [{ kind: REPORT_SUMMARY, id: key, workspaceId: ctx.workspaceId, refId: id, data: reportInfo(data) }],
      events: [evaluationEvent(key, id, data.report, data.createdAt)]
    });
    if (!committed.ok) return report(ctx, key);
    await record(repos, ctx, "evaluation", key, "evaluation.recorded");
    return data;
  }

  async function feedback(ctx: AppContext, input: unknown, parent?: string) {
    authorize(ctx, "workflows.edit", "systems:design");
    authorize(ctx);
    const spec = readRefinement(input);
    const refs = [...new Set([spec.feedback.build.version, spec.feedback.review.version])];
    const teams = await Promise.all(refs.map(id => version(ctx, id)));
    const { plan, ...origin } = refineSystems(spec, teams);
    return draft(ctx, { plan, parent }, origin);
  }

  async function combine(ctx:AppContext,input:unknown,parent?:string) {
    authorize(ctx,"workflows.edit","systems:design");
    const spec=parseComposition(input);
    const refs=[...new Set(spec.wiring.parts.map(part=>part.version))];
    const versions=await Promise.all(refs.map(id=>version(ctx,id)));
    const { plan, ...origin }=composeSystems(spec,versions);
    return draft(ctx,{plan,parent},origin);
  }

  async function design(ctx: AppContext, intent: unknown) {
    authorize(ctx, "workflows.edit", "systems:design");
    const spec = parse(challenge, intent);
    checkSharedText(spec);
    const modules = await Promise.all((spec.systems ?? []).map((id) => version(ctx, id)));
    const proposal = compose(spec, modules);
    const next = await draft(ctx, { plan: proposal.plan }, { sources: spec.systems, pins: proposal.pins, hierarchy:proposal.hierarchy, study: proposal.study });
    const assessment = await evaluateVersion(ctx, next.id, proposal.confirmation);
    return { version: versionInfo(next), evaluation: reportInfo(assessment), study: proposal.study };
  }

  async function replay(ctx: AppContext, id: string) {
    authorize(ctx);
    authorize(ctx, "workflows.view", "runs:read");
    // Preserve legacy systems:write delegation elsewhere. Reading traces to learn weights requires explicit data scopes.
    if (ctx.actorType === "agent" && (!ctx.capabilities?.includes("runs:read") || !ctx.capabilities.includes("systems:read"))) {
      throw new RunError("not_allowed", "Schedule replay needs explicit runs:read and systems:read grants.");
    }
    const source = await version(ctx, id);
    const { rows, more } = await outcomes(repos, ctx, id);
    const { study, proposal } = await learn(source, rows, more);
    return { source, study, proposal };
  }

  async function reprioritize(ctx: AppContext, id: string, snapshot: string) {
    authorize(ctx, "workflows.edit", "systems:design");
    const { source, study, proposal } = await replay(ctx, id);
    if (!proposal || !study.origin || study.origin.snapshot !== snapshot) {
      throw conflict("This replay has changed or no longer qualifies. Check the latest timings.");
    }
    const next = await draft(ctx, { plan: proposal, parent: source.id },
      { pins: source.pins, sources: source.sources, hierarchy:revisedHierarchy(source,proposal), reviewing:source.reviewing, replay: study.origin });
    const confirmation = await evaluateVersion(ctx, next.id, replayCheck(snapshot));
    return { version: versionInfo(next), evaluation: reportInfo(confirmation) };
  }

  async function refine(ctx: AppContext, evaluationId: string, claim?: unknown) {
    authorize(ctx, "workflows.edit", "systems:design");
    const run = await report(ctx, evaluationId);
    const original = await version(ctx, run.version);
    if (run.report.verdict !== "review") throw new RunError("release_gate", "The candidate missed the reliability target or regressed on held-out cases.");
    const stress = claim===undefined ? undefined :
      registerRetest(await (await import("./stress/server")).verifyStress(original,run,claim),run);
    const plan = { ...original.plan, policy: { ...original.plan.policy, ...run.report.selected } };
    const candidate = await draft(ctx, { plan, parent: original.id }, { pins: original.pins, sources: original.sources, hierarchy:original.hierarchy, reviewing: original.reviewing, stress });
    if (canonicalJson(candidate.pins) !== canonicalJson(original.pins)) throw conflict("A workflow changed. Inspect and evaluate the new draft.");
    const confirmation = await evaluateVersion(ctx, candidate.id, {
      seed: (run.report.seed + 0x9e3779b9) >>> 0, trials: run.report.trials, rounds: 1, objective: run.report.objective
    });
    return { version: versionInfo(candidate), evaluation: reportInfo(confirmation) };
  }

  async function review(ctx: AppContext, id: string, action: "publish" | "retire" | "test", evaluationId?: string, request?: TestRequest) {
    authorize(ctx, "workflows.edit", "systems:write");
    if (ctx.actorType !== "user") throw new RunError("not_allowed", "An authorized person reviews each system version.");
    const previous = await version(ctx, id);
    const state = action === "publish" ? "published" : action === "test" ? "testing" : "retired";
    if (previous.state === state) {
      if (state === "testing" && (!request || !previous.testing || request.revision + 1 !== previous.testing.revision ||
          request.projects !== previous.testing.limit || evaluationId !== previous.evaluationId))
        throw conflict("A test authorization already exists. Refresh to see the remaining allowance.");
      return versionInfo(previous);
    }
    if (state !== "retired") {
      if (!evaluationId) invalid("Choose an evaluation for this version.");
      if (previous.replay) {
        const { study, proposal } = await replay(ctx, previous.replay.source);
        if (!proposal || !study.origin || canonicalJson(proposal) !== canonicalJson(previous.plan)) {
          throw new RunError("release_gate", "The latest outcomes no longer support these priorities. Run a new schedule replay.");
        }
      }
      const run = await report(ctx, evaluationId);
      // Control measures this exact version. A better proposed policy needs its own version and fresh check.
      if (run.version !== id || run.report.control.interval.lower < previous.plan.policy.target || !run.report.control.passed ||
          (previous.plan.tasks.some((t) => t.routes) && (!run.report.byPath?.length || run.report.byPath.some((p) => !p.control.meets)))) {
        throw new RunError("release_gate", "The simulation for this version does not meet its reliability target.");
      }
      if(previous.stress?.retest)await (await import("./stress/server")).verifyRetest(previous,run);
    }
    let checked: ProjectionStudy | undefined;
    if (state !== "retired" && previous.upgrade) {
      const { root, path, replacement, review } = previous.upgrade;
      checked = await inspect(ctx, { root, path, replacement });
      verifyChange(checked, review);
      if (canonicalJson([checked.first.plan, checked.first.pins, checked.first.hierarchy]) !==
          canonicalJson([previous.plan, previous.pins, previous.hierarchy]))
        throw conflict("The draft no longer matches the reviewed composition.");
    }
    // Recheck all pinned reviewers and authors when a person opts into testing
    // or publication. The commit binds the same revisions to the approval.
    const feedbackIds = state === "retired" || checked ? [] : feedbackSources(previous.hierarchy);
    let feedbackGuard;
    if (feedbackIds.length) {
      const headers = repos.documents.releaseHeaders
        ? await repos.documents.releaseHeaders(ctx.workspaceId, feedbackIds)
        : await Promise.all(feedbackIds.map(async id => {
          const row = await version(ctx, id);
          return { id, rev: row.rev, state: row.state };
        }));
      if (headers.length !== feedbackIds.length || headers.some(v => v.state !== "published"))
        throw new RunError("release_gate", "A feedback team is unavailable. Choose published versions and repeat the evaluation.");
      feedbackGuard = await releaseGuard(ctx, headers[0], headers, state === "testing");
    }
    const { testing: _priorWindow, ...rest } = previous;
    const at = now();
    const testing = state === "testing" ? testWindow(previous, request, at) : undefined;
    const data: Version = { ...rest, rev: previous.rev + 1, state, reviewedAt: at, reviewedBy: ctx.actorId,
      ...(testing ? { testing } : {}), ...(state !== "retired" ? { evaluationId } : {}) };
    const change = state === "published" ? "blueprint.published" : state === "testing" ? "blueprint.testing" : "blueprint.retired";
    const committed = await repos.documents.commit({
      put: { kind: RELEASE_KIND, id, workspaceId: ctx.workspaceId, data, expectedRev: previous.rev },
      ...(testing ? { dispatch: { workspaceId: ctx.workspaceId, userId: ctx.userId,
        actorType: ctx.actorType, actorId: ctx.actorId, requiresOpen: true } } : {}),
      ...(checked ? await changeGuard(ctx, checked, !!testing) : feedbackGuard ?? {}),
      inserts: [...mounts(ctx.workspaceId, data), { kind: VERSION_SUMMARY, id, workspaceId: ctx.workspaceId, data: versionInfo(data) }],
      events: [{ change, kind: "blueprint", id, at: data.reviewedAt!, version: data.rev, card: { is: "document", title: "System version" },
        ...(testing ? { data: { projects: testing.limit, expiresAt: testing.expiresAt, maxCostMicros: testing.maxCostMicros } } : {}),
        links: [...Object.keys(data.pins).map((workflowId) => ({ rel: "from" as const, urn: objectUrn("workflow", workflowId) })),
          ...(data.placement ? [{ rel:"about" as const, urn:objectUrn("assembly",await (await import("@/domain/studio/ledger")).subjectId(ctx.workspaceId,data.placement.source)) }] : []),
          ...await Promise.all([...new Set(data.plan.tasks.flatMap(t=>t.signal?.kind==="review"?[t.signal.request.source]:t.timed?.kind==="review"&&t.timed.program?[t.timed.program.request.source]:[]))]
            .map(async source=>({rel:"about" as const,urn:objectUrn("assembly",await (await import("@/domain/studio/ledger")).subjectId(ctx.workspaceId,source))}))),
          ...(data.turns ? [
            {rel:"about" as const,urn:objectUrn("assembly",await (await import("@/domain/studio/ledger")).subjectId(ctx.workspaceId,data.turns.source))},
            {rel:"about" as const,urn:objectUrn("experiment",data.turns.study)}
          ]:[]),
          ...(data.measuring ? [{rel:"about" as const,urn:objectUrn("assembly",await (await import("@/domain/studio/ledger")).subjectId(ctx.workspaceId,data.measuring.source))}] : []),
          ...(data.measuring?.study ? [{rel:"about" as const,urn:objectUrn("experiment",data.measuring.study)}] : []),
          ...(data.reviewing ? [{ rel: "about" as const, urn: objectUrn("experiment", data.reviewing.id) }] : [])] }]
    });
    if (!committed.ok) throw conflict("Another reviewer changed this version. Refresh before deciding.");
    await record(repos, ctx, "blueprint", id, change);
    return versionInfo(data);
  }

  async function commission(ctx: AppContext, experiment: string, policy?: unknown) {
    authorize(ctx, "workflows.edit", "systems:design");
    authorize(ctx);
    if (policy !== undefined) parse(policySchema.partial(), policy);
    const { studioService } = await import("@/domain/studio/service");
    const studio = studioService(repos);
    const record = await studio.result(ctx, experiment);
    const proof = await studio.replay(ctx, record.id);
    const history = await studio.history(ctx, record.release);
    const { reviewing, plan } = await prepareReview(record, proof, history, policy);
    return draft(ctx, { plan }, { pins: {}, reviewing });
  }

  async function timed(ctx:AppContext,raw:unknown,policy?:unknown){
    authorize(ctx,"workflows.edit","systems:design");
    authorize(ctx);
    const {sourceSpec}=await import("./timed/protocol");
    const {compileTimed}=await import("./timed/compile");
    const {studioService,asRequestError}=await import("@/domain/studio/service");
    const request=parse(sourceSpec,raw);
    const source=await studioService(repos).version(ctx,request.source);
    try{
      const plan=await compileTimed(source,request,policy);
      return draft(ctx,{plan},{pins:{}});
    }catch(error){return asRequestError(error);}
  }

  async function signals(ctx:AppContext,raw:unknown,policy?:unknown){
    authorize(ctx,"workflows.edit","systems:design");
    authorize(ctx);
    const {spec}=await import("./signals/protocol");
    const {compileRound}=await import("./signals/compile");
    const {studioService,asRequestError}=await import("@/domain/studio/service");
    const request=parse(spec,raw);
    const source=await studioService(repos).version(ctx,request.source);
    try{
      const plan=await compileRound(source,request,policy);
      return draft(ctx,{plan},{pins:{}});
    }catch(error){return asRequestError(error);}
  }

  async function turns(ctx:AppContext,raw:unknown,policy?:unknown) {
    authorize(ctx,"workflows.edit","systems:design");
    authorize(ctx);
    const {turnSpec,compileTurns}=await import("./turn-plan");
    const {studioService,asRequestError}=await import("@/domain/studio/service");
    const input=parse(turnSpec,raw),studio=studioService(repos);
    const record=await studio.result(ctx,input.study);
    const release=await studio.version(ctx,record.release);
    if(!record.study.schedules || (await studio.replay(ctx,record.id)).status!=="matched")
      invalid("Use a schedule study that reproduces on this engine.");
    try{
      const {plan,turns}=await compileTurns(record,release,input,policy);
      return draft(ctx,{plan},{pins:{},turns});
    }catch(e){return asRequestError(e);}
  }

  async function measurements(ctx:AppContext,raw:unknown,policy?:unknown) {
    authorize(ctx,"workflows.edit","systems:design");
    authorize(ctx);
    const {dispatchPlan,dispatchSpec}=await import("./measurement-plan");
    const {studioService,asRequestError}=await import("@/domain/studio/service");
    const input=parse(dispatchSpec,raw);
    const studio=studioService(repos);
    const release=await studio.version(ctx,input.source);
    const study=input.study?await studio.result(ctx,input.study):undefined;
    if(study && (await studio.replay(ctx,study.id)).status!=="matched")invalid("The calibration does not reproduce.");
    try{
      const {plan,measuring,measurementSpec}=await dispatchPlan(release,input,policy,study);
      return draft(ctx,{plan},{pins:{},measuring,measurementSpec});
    }catch(e){return asRequestError(e);}
  }

  async function placement(ctx: AppContext, raw: unknown, policy?: unknown) {
    authorize(ctx, "workflows.edit", "systems:design");
    authorize(ctx);
    const { request } = await import("@/domain/studio/placement/record");
    const { placementPlan } = await import("./placement-plan");
    const { studioService, asRequestError } = await import("@/domain/studio/service");
    const input = parse(request, raw);
    const release = await studioService(repos).version(ctx, input.source);
    try {
      const { plan, placement } = await placementPlan(release, input, policy);
      checkSharedText(placement);
      return draft(ctx, { plan }, { pins: {}, placement });
    } catch (e) { return asRequestError(e); }
  }

  async function coordinate(ctx:AppContext,raw:unknown) {
    authorize(ctx,"workflows.edit","systems:design");
    authorize(ctx);
    const {coordinateSchema,coordinateVersion}=await import("./coordinated/draft");
    const request=parse(coordinateSchema,raw);
    const parent=await version(ctx,request.version);
    const {plan,...origin}=await coordinateVersion(parent,request);
    return draft(ctx,{parent:parent.id,plan},origin);
  }

  async function reserve(ctx:AppContext,raw:unknown) {
    authorize(ctx,"workflows.edit","systems:design");
    authorize(ctx);
    const request=parse(reservationSchema,raw);
    const parent=await version(ctx,request.version);
    const {plan,...origin}=await reserveVersion(parent,request);
    return draft(ctx,{parent:parent.id,plan},origin);
  }

  return { draft, reserve, coordinate, commission, turns, timed, signals, measurements, placement, feedback, combine, design, evaluateVersion, refine, review, reprioritize, upgrade, usages,
    async impact(ctx: AppContext, input: unknown, offset?: number, limit?: number) { return pageChange(await inspect(ctx, input), offset, limit); },
    async learning(ctx: AppContext, id: string) { return (await replay(ctx, id)).study; },
    async version(ctx: AppContext, id: string) { authorize(ctx); return version(ctx, id); },
    async report(ctx: AppContext, id: string) { authorize(ctx); return report(ctx, id); },
    async pin(ctx: AppContext, release: Version, workflowId: string) {
      return pin(ctx, workflowId, release.pins[workflowId]);
    }
  };
}
