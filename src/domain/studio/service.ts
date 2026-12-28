import { z } from "zod";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { objectUrn } from "@/lib/admetos/events-contract";
import { absent, authorize, conflict, read, record } from "@/domain/cloud/catalog";
import { recent } from "@/domain/cloud/window";
import { invalid, parse } from "@/domain/cloud/plan";
import { checkTransfer } from "@/domain/cloud/shared-text";
import { assemble } from "./assemble";
import { BOUNDS, ModelError } from "./format";
import { study, studySchema } from "./study";
import { snapshot, summary, type Release, type IndexEntry, type StudyRecord } from "./release";

import { INDEX,LOG,subjectId,engineFor,experimentId,recheck,summarizeStudy,catalog,type LogEntry } from "./ledger";
export { STUDY_ENGINE } from "./ledger";

import { ASSEMBLY_KIND as ASSEMBLY, STUDY_KIND as STUDY, designGuard } from "@/domain/cloud/design-access";
export const releaseKey = z.string().regex(/^fs_[0-9a-f]{64}$/);
export const studioId = z.union([releaseKey, z.string().regex(/^sr_[0-9a-f]{32}$/)]);
export const studyId = z.string().regex(/^sx_[0-9a-f]{32}$/);

// A content digest is portable between workspaces. Bus subjects and storage
// keys are tenant-specific, including when both teams use the same example.
const keyFor = (ctx: AppContext, digest: string) => subjectId(ctx.workspaceId,digest);

export function asRequestError(err: unknown): never {
  if (err instanceof ModelError) invalid(err.message);
  throw err;
}

export function studioService(repos: RepositorySet) {
  async function version(ctx: AppContext, input: string): Promise<Release> {
    authorize(ctx);
    const id = parse(studioId, input);
    const key = id.startsWith("sr_") ? id : await keyFor(ctx, id);
    const stored = await read<Release>(repos, ctx, ASSEMBLY, key);
    if (await keyFor(ctx, stored.id) !== key || (id !== key && stored.id !== id)) throw absent();
    return stored;
  }

  async function list(ctx: AppContext, limit = 150) {
    authorize(ctx);
    return (await recent<IndexEntry>(repos, ctx, INDEX, Math.min(150, limit))).map((r) => r.data);
  }

  async function save(ctx: AppContext, value: unknown, parent?: string) {
    authorize(ctx, "workflows.edit", "systems:design");
    let a;
    try { a = assemble(value); } catch (error) { return asRequestError(error); }
    checkTransfer(a.book);
    const previous = parent && (await version(ctx, parent)).id;
    const release = await snapshot(a, previous || undefined);
    const info = summary(release);
    const id = await keyFor(ctx, info.id), workspaceId = ctx.workspaceId;
    const event = {
      change: "assembly.saved" as const, kind: "assembly" as const, id, at: Date.parse(info.created),
      card: { is: "document" as const, title: "System version" },
      links: info.parent ? [{ rel: "from" as const, urn: objectUrn("assembly", await keyFor(ctx, info.parent)) }] : [],
      data: { systems: info.systems, linksCount: info.links, variables: info.variables, measurements: a.goals.length }
    };
    const result = await repos.documents.commit({
      ...designGuard(ctx),
      put: { kind: ASSEMBLY, workspaceId, id, data: release, expectedRev: -1 },
      inserts: [{ kind: INDEX, workspaceId, id, data: info }], events: [event]
    });
    if (!result.ok) return { ...summary(await version(ctx, info.id)), replayed: true };
    await record(repos, ctx, "assembly", id, "assembly.saved");
    return info;
  }

  async function result(ctx: AppContext, input: string) {
    authorize(ctx);
    return read<StudyRecord>(repos, ctx, STUDY, parse(studyId, input));
  }

  async function history(ctx: AppContext, release?: string) {
    authorize(ctx);
    const ref = release && await keyFor(ctx, (await version(ctx, release)).id);
    const entries = await recent<LogEntry>(repos,ctx,LOG,100,ref||undefined);
    if(ref && entries.some(row=>row.data.conditions?.scheduleSeries)) {
      const nearby=await recent<LogEntry>(repos,ctx,LOG,100);
      const ids=new Set(entries.map(v=>v.data.id));
      return catalog([],[...entries,...nearby].map(r=>r.data)).experiments.filter(e=>ids.has(e.id));
    }
    return catalog([],entries.map(r=>r.data)).experiments;
  }

  /** Persist only server-computed evidence. Idempotency covers the exact
   * engine, model, grid, design split, objective and validation cases. */
  async function run(ctx: AppContext, release: string, input: unknown, expected?:string, guard?:import("@/lib/convex/authority").DocumentGuard) {
    authorize(ctx, "workflows.edit", "systems:design");
    const source = await version(ctx, release);
    const spec = parse(studySchema, input);
    const engine = engineFor(spec), workspaceId = ctx.workspaceId, refId = await keyFor(ctx, source.id);
    const id = await experimentId(workspaceId,source.id,engine,spec);
    if (expected !== undefined && expected !== id) invalid("The study or source changed. Inspect the plan again.");
    const existing = await repos.documents.get<StudyRecord>(STUDY, id);
    if (existing) {
      if (existing.workspaceId !== workspaceId) throw absent();
      return { ...existing.data, replayed: true };
    }
    let evaluated;
    try {
      const a=assemble(source.book);
      evaluated=await summarizeStudy(workspaceId,source.id,a,study(a,spec));
    } catch (error) { return asRequestError(error); }
    const {record:data,log}=evaluated;
    const {confirmed,safe,improved,study:analysis}=data;
    if (new TextEncoder().encode(JSON.stringify(data)).length > 2 * BOUNDS.bytes)
      invalid("Reduce the experiment size to store the complete results.");
    const committed = await repos.documents.commit({
      ...designGuard(ctx),
      ...(guard ? {guard} : {}),
      put: { kind: STUDY, id, refId, workspaceId, data, expectedRev: -1 },
      inserts: [{ kind: LOG, workspaceId, id, refId, data: log }],
      events: [{
        change: "experiment.recorded", kind: "experiment", id, at: Date.parse(data.created),
        links: [{ rel: "result_of", urn: objectUrn("assembly", refId) }],
        card: { is: "run", title: data.schedules ? "Schedule comparison" : data.challenge ? "Resilience search" : "Simulation study", state: analysis.trials.every((t) => t.error) ? "failed" : "succeeded" },
        data: { confirmed, safe, improved, candidates: data.candidates, trials: data.trials, errors: analysis.trials.filter((t) => t.error).length,
          ...(data.challenge?{simulations:data.challenge.simulations, challengeRounds:data.challenge.rounds,
            additionalCases:data.challenge.generated,reservedDirections:data.challenge.families,
            counterexamples:analysis.resilience!.history.filter(x=>x.counterexample).length}:{}) }
      }]
    });
    if (!committed.ok && guard) {
      const winner=await repos.documents.get<StudyRecord>(STUDY,id);
      if(!winner || winner.workspaceId!==workspaceId) throw conflict("The verification lease ended. Refresh the search.");
    }
    if (!committed.ok) return { ...await result(ctx, id), replayed: true };
    await record(repos, ctx, "experiment", id, "experiment.recorded");
    return data;
  }

  async function replay(ctx:AppContext,input:string) {
    const data=await result(ctx,input);
    const source=await version(ctx,data.release);
    try { return await recheck(ctx.workspaceId,source,data); }
    catch(error) {return asRequestError(error);}
  }

  return { list, save, version, run, result, history, replay };
}
