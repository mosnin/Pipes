import { z } from "zod";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { objectUrn } from "@/lib/admetos/events-contract";
import { absent, authorize, read, record, uniqueId } from "@/domain/cloud/catalog";
import { recent } from "@/domain/cloud/window";
import { invalid, parse } from "@/domain/cloud/plan";
import { checkTransfer } from "@/domain/cloud/shared-text";
import { assemble } from "./assemble";
import { BOUNDS, ModelError } from "./format";
import { study, studySchema } from "./study";
import { snapshot, studyInfo, summary, type Release, type IndexEntry, type StudyRecord, type StudyInfo } from "./release";

const ASSEMBLY = "studio_assembly", INDEX = "studio_index";
const STUDY = "studio_experiment", LOG = "studio_history";
export const STUDY_ENGINE = "fabric1.dynamics.v1";
export const releaseKey = z.string().regex(/^fs_[0-9a-f]{64}$/);
export const studioId = z.union([releaseKey, z.string().regex(/^sr_[0-9a-f]{32}$/)]);
export const studyId = z.string().regex(/^sx_[0-9a-f]{32}$/);

// A content digest is portable between workspaces. Bus subjects and storage
// keys are tenant-specific, including when both teams use the same example.
const keyFor = (ctx: AppContext, digest: string) => uniqueId("sr", [ctx.workspaceId, digest]);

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
    authorize(ctx, "workflows.edit", "systems:write");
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
    return (await recent<StudyInfo>(repos, ctx, LOG, 100, ref || undefined)).map((r) => r.data);
  }

  /** Persist only server-computed evidence. Idempotency covers the exact
   * engine, model, grid, design split, objective and validation cases. */
  async function run(ctx: AppContext, release: string, input: unknown) {
    authorize(ctx, "workflows.edit", "systems:write");
    const source = await version(ctx, release);
    const spec = parse(studySchema, input);
    const engine = spec.exercise ? "fabric1.hybrid.v1" : STUDY_ENGINE, workspaceId = ctx.workspaceId, refId = await keyFor(ctx, source.id);
    const id = await uniqueId("sx", [workspaceId, engine, source.id, spec]);
    const existing = await repos.documents.get<StudyRecord>(STUDY, id);
    if (existing) {
      if (existing.workspaceId !== workspaceId) throw absent();
      return { ...existing.data, replayed: true };
    }
    let analysis;
    try { analysis = study(assemble(source.book), spec); } catch (error) { return asRequestError(error); }
    const { confirmed, safe, improved, selected } = analysis;
    const data: StudyRecord = {
      id, release: source.id, engine, study: analysis, created: new Date().toISOString(),
      candidates: analysis.candidates.length, trials: analysis.trials.length, selected, confirmed, safe, improved
    };
    if (new TextEncoder().encode(JSON.stringify(data)).length > 2 * BOUNDS.bytes)
      invalid("Reduce the experiment size to store the complete results.");
    const committed = await repos.documents.commit({
      put: { kind: STUDY, id, refId, workspaceId, data, expectedRev: -1 },
      inserts: [{ kind: LOG, workspaceId, id, refId, data: studyInfo(data) }],
      events: [{
        change: "experiment.recorded", kind: "experiment", id, at: Date.parse(data.created),
        links: [{ rel: "result_of", urn: objectUrn("assembly", refId) }],
        card: { is: "run", title: "Simulation study", state: analysis.trials.every((t) => t.error) ? "failed" : "succeeded" },
        data: { confirmed, safe, improved, candidates: data.candidates, trials: data.trials, errors: analysis.trials.filter((t) => t.error).length }
      }]
    });
    if (!committed.ok) return { ...await result(ctx, id), replayed: true };
    await record(repos, ctx, "experiment", id, "experiment.recorded");
    return data;
  }

  return { list, save, version, run, result, history };
}
