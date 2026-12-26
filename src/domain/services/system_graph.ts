import { assertCan } from "@/domain/permissions";
import { RunError } from "@/domain/runs/engine";
import type { Actor } from "@/domain/runs/types";
import { levelView } from "@/domain/systemgraph/levels";
import { normalizeContent, ShapeError } from "@/domain/systemgraph/normalize";
import { dependencies, FlattenError, validateGraph, type Flat, type GraphProblem, type Library, type SgGraph } from "@/domain/systemgraph/recursion";
import { systemVersionIds, type SystemGraphContent } from "@/domain/systemgraph/version";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";

/**
 * The system graph store (spec section 4, roadmap S3). One head per Pipes
 * system holds the draft and points at the published version; versions are
 * inserted once, keyed by the hash of their content, and never written again,
 * as loop versions are. A draft may hold problems (so work in progress can be
 * saved); publishing refuses any error. A graph may refer to other systems in
 * the same workspace, through their published versions, and never to itself
 * at any depth (rule R1).
 */

export const SYSTEM_GRAPH_KIND = "system_graph";
export const SYSTEM_VERSION_KIND = "system_version";

export type SystemGraphHead = {
  systemId: string;
  workspaceId: string;
  draft: SystemGraphContent;
  publishedVersionId?: string;
  versionCount: number;
  updatedBy: Actor;
  updatedAt: string;
  rev: number;
};

export type SystemGraphVersion = {
  id: string;
  systemId: string;
  workspaceId: string;
  seq: number;
  content: SystemGraphContent;
  contentHash: string;
  publishedBy: Actor;
  publishedAt: string;
};

const COMMIT_ATTEMPTS = 3;
const MAX_REFERENCED = 50;
const notFound = () => new RunError("not_found", "System not found.");
const actorOf = (ctx: AppContext): Actor => ({ type: ctx.actorType, id: ctx.actorId });

export function createSystemGraphService(repos: RepositorySet) {
  /** The system must exist in the caller's workspace and in the token's scope; anything else is not found. */
  async function ensureSystem(ctx: AppContext, systemId: string) {
    const id = String(systemId ?? "");
    if (ctx.systemScope && ctx.systemScope !== id) throw notFound();
    const system = await repos.systems.get(id).catch(() => null);
    if (!system || system.workspaceId !== ctx.workspaceId) throw notFound();
    return id;
  }

  async function head(ctx: AppContext, systemId: string): Promise<SystemGraphHead | null> {
    const doc = await repos.documents.get<SystemGraphHead>(SYSTEM_GRAPH_KIND, systemId);
    return doc && doc.workspaceId === ctx.workspaceId ? doc.data : null;
  }

  async function version(ctx: AppContext, systemId: string, versionId: string): Promise<SystemGraphVersion | null> {
    // The content hash is portable. The document key includes the workflow to avoid collisions
    // when two workflows publish identical graphs. Continue to read earlier hash-only keys.
    const doc = (await repos.documents.get<SystemGraphVersion>(SYSTEM_VERSION_KIND, systemId + "/" + versionId))
      ?? await repos.documents.get<SystemGraphVersion>(SYSTEM_VERSION_KIND, versionId);
    return doc && doc.workspaceId === ctx.workspaceId && doc.data.systemId === systemId ? doc.data : null;
  }

  /**
   * The library a graph is checked and flattened against: its own templates,
   * the published graphs of the systems it refers to (and theirs, breadth
   * first, up to a bound), and its own graph under its own id, so a reference
   * back to it shows as the cycle it is.
   */
  async function library(ctx: AppContext, systemId: string, content: SystemGraphContent): Promise<Library> {
    const systems: Record<string, SgGraph> = { [systemId]: content.graph };
    const queue = [...dependencies(content.graph).systems];
    for (const t of Object.values(content.templates)) queue.push(...dependencies(t.body).systems);
    while (queue.length && Object.keys(systems).length <= MAX_REFERENCED) {
      const id = queue.shift()!;
      if (id in systems) continue;
      const h = await head(ctx, id);
      const v = h?.publishedVersionId ? await version(ctx, id, h.publishedVersionId) : null;
      if (!v) continue;
      systems[id] = v.content.graph;
      queue.push(...dependencies(v.content.graph).systems);
    }
    return { systems, templates: content.templates };
  }

  function read(input: unknown): SystemGraphContent {
    try {
      return normalizeContent(input);
    } catch (error) {
      if (error instanceof ShapeError) throw new RunError("bad_request", error.message);
      throw error;
    }
  }

  return {
    /** The draft, the published version and the draft's problems. */
    async get(ctx: AppContext, systemId: string): Promise<{ head: SystemGraphHead | null; published: SystemGraphVersion | null; problems: GraphProblem[] }> {
      assertCan(ctx, "workflows.view");
      const id = await ensureSystem(ctx, systemId);
      const h = await head(ctx, id);
      if (!h) return { head: null, published: null, problems: [] };
      const published = h.publishedVersionId ? await version(ctx, id, h.publishedVersionId) : null;
      return { head: h, published, problems: validateGraph(h.draft.graph, await library(ctx, id, h.draft)) };
    },

    /** The graph seen from level k: nodes deeper than k collapsed into their ancestor at k. */
    async view(ctx: AppContext, systemId: string, options: { level: number; which?: "draft" | "published" }): Promise<{ view: Flat; versionId?: string }> {
      assertCan(ctx, "workflows.view");
      const id = await ensureSystem(ctx, systemId);
      const h = await head(ctx, id);
      if (!h) throw new RunError("not_found", "This system has no graph yet.");
      const v = options.which === "draft" ? null : h.publishedVersionId ? await version(ctx, id, h.publishedVersionId) : null;
      if (options.which === "published" && !v) throw new RunError("not_found", "This system has no published graph yet.");
      const content = v ? v.content : h.draft;
      const level = Number.isInteger(options.level) && options.level >= 1 ? Math.min(options.level, 64) : 1;
      try {
        return { view: levelView(content.graph, await library(ctx, id, content), level), ...(v ? { versionId: v.id } : {}) };
      } catch (error) {
        if (error instanceof FlattenError) throw new RunError("conflict", error.message);
        throw error;
      }
    },

    /** Save the draft. Problems are returned, not refused, so unfinished work can be kept. */
    async saveDraft(ctx: AppContext, systemId: string, input: unknown, expectedRev?: number): Promise<{ head: SystemGraphHead; problems: GraphProblem[] }> {
      assertCan(ctx, "workflows.edit");
      const id = await ensureSystem(ctx, systemId);
      const draft = read(input);
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const before = await head(ctx, id);
        if (expectedRev !== undefined && (before?.rev ?? -1) !== expectedRev) throw new RunError("conflict", "The graph changed. Reload it before saving.");
        const after: SystemGraphHead = {
          systemId: id,
          workspaceId: ctx.workspaceId,
          draft,
          ...(before?.publishedVersionId ? { publishedVersionId: before.publishedVersionId } : {}),
          versionCount: before?.versionCount ?? 0,
          updatedBy: actorOf(ctx),
          updatedAt: new Date().toISOString(),
          rev: (before?.rev ?? 0) + 1
        };
        const result = await repos.documents.commit({ put: { kind: SYSTEM_GRAPH_KIND, id, workspaceId: ctx.workspaceId, refId: id, data: after, expectedRev: before ? before.rev : -1 } });
        if (result.ok) return { head: after, problems: validateGraph(draft.graph, await library(ctx, id, draft)) };
      }
      throw new RunError("conflict", "The graph changed while saving. Try again.");
    },

    /** Publish the draft. Refused while it has errors; the same content publishes as the version it already is. */
    async publish(ctx: AppContext, systemId: string, expectedRev?: number): Promise<{ version: SystemGraphVersion; created: boolean }> {
      assertCan(ctx, "workflows.edit");
      const id = await ensureSystem(ctx, systemId);
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const h = await head(ctx, id);
        if (!h) throw new RunError("not_found", "This system has no graph to publish. Save a draft first.");
        if (expectedRev !== undefined && h.rev !== expectedRev) throw new RunError("conflict", "The draft changed. Review it before publishing.");
        const errors = validateGraph(h.draft.graph, await library(ctx, id, h.draft)).filter((p) => p.severity === "error");
        if (errors.length) throw new RunError("bad_request", `The graph has ${errors.length} problem${errors.length === 1 ? "" : "s"} to fix before it can be published. First: ${errors[0].message}`);
        const ids = await systemVersionIds(h.draft);
        const seen = await version(ctx, id, ids.versionId);
        if (seen && seen.systemId === id) {
          if (h.publishedVersionId === seen.id) return { version: seen, created: false };
          const moved = await repos.documents.commit({ put: { kind: SYSTEM_GRAPH_KIND, id, workspaceId: ctx.workspaceId, refId: id, data: { ...h, publishedVersionId: seen.id, rev: h.rev + 1, updatedAt: new Date().toISOString() }, expectedRev: h.rev } });
          if (moved.ok) return { version: seen, created: false };
          continue;
        }
        const at = new Date().toISOString();
        const v: SystemGraphVersion = { id: ids.versionId, systemId: id, workspaceId: ctx.workspaceId, seq: h.versionCount + 1, content: h.draft, contentHash: ids.contentHash, publishedBy: actorOf(ctx), publishedAt: at };
        const result = await repos.documents.commit({
          put: { kind: SYSTEM_GRAPH_KIND, id, workspaceId: ctx.workspaceId, refId: id, data: { ...h, publishedVersionId: v.id, versionCount: v.seq, rev: h.rev + 1, updatedAt: at }, expectedRev: h.rev },
          inserts: [{ kind: SYSTEM_VERSION_KIND, id: id + "/" + v.id, workspaceId: ctx.workspaceId, refId: id, data: v }]
        });
        if (result.ok) return { version: v, created: true };
      }
      throw new RunError("conflict", "The graph changed while publishing. Try again.");
    },

    /** Every published version, newest first. */
    async history(ctx: AppContext, systemId: string): Promise<SystemGraphVersion[]> {
      assertCan(ctx, "workflows.view");
      const id = await ensureSystem(ctx, systemId);
      const docs = await repos.documents.list<SystemGraphVersion>(SYSTEM_VERSION_KIND, { workspaceId: ctx.workspaceId, refId: id });
      return docs.map((d) => d.data).sort((a, b) => b.seq - a.seq);
    }
  };
}

export type SystemGraphService = ReturnType<typeof createSystemGraphService>;
