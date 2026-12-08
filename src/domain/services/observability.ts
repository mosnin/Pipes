import { assertCan } from "@/domain/permissions";
import { aggregate, expandedView, inWindow } from "@/domain/observability/aggregate";
import { compareShapes, observedShape, workflowShape } from "@/domain/observability/compare";
import { ingest, type IngestResult } from "@/domain/observability/ingest";
import { fromJournal } from "@/domain/observability/sources/journal";
import { fromLangfuse } from "@/domain/observability/sources/langfuse";
import { fromOtlp } from "@/domain/observability/sources/otlp";
import { bindByName, normalizeBusEvent, normalizeObservation, TraceShapeError, type BusEvent, type Observation } from "@/domain/observability/trace";
import { RUN_EVENT_KIND } from "@/domain/rails/journal";
import type { RunEvent } from "@/domain/rails/types";
import { RunError } from "@/domain/runs/engine";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";

/**
 * Observations of a system (ADR 0006, roadmap S4). Ingest reads one of four
 * sources, binds every observation to the system it was sent for, drops
 * payload by construction (the readers keep only trace-model fields) and
 * stores each observation once, keyed by its id. Reading returns the
 * aggregated observed graph for a window, compared with the designed
 * workflow, and, for one trace, Langfuse's expanded view.
 */

export const OBSERVATION_KIND = "observation";
export const BUS_LINEAGE_KIND = "bus_lineage";
export const NAME_BINDING_KIND = "observation_names";

export const INGEST_LIMITS = { batch: 5000, stored: 50_000, names: 500 } as const;

export type IngestSource = "pipes" | "journal" | "otlp" | "langfuse" | "bus";

const notFound = () => new RunError("not_found", "System not found.");
const badRequest = (message: string) => new RunError("bad_request", message);

export function createObservabilityService(repos: RepositorySet) {
  async function ensureSystem(ctx: AppContext, systemId: unknown) {
    const id = String(systemId ?? "");
    if (ctx.systemScope && ctx.systemScope !== id) throw notFound();
    const system = await repos.systems.get(id).catch(() => null);
    if (!system || system.workspaceId !== ctx.workspaceId) throw notFound();
    return id;
  }

  async function names(systemId: string): Promise<Record<string, string>> {
    return (await repos.documents.get<{ names: Record<string, string> }>(NAME_BINDING_KIND, systemId))?.data.names ?? {};
  }

  async function stored(ctx: AppContext, systemId: string): Promise<Observation[]> {
    const docs = await repos.documents.list<Observation>(OBSERVATION_KIND, { workspaceId: ctx.workspaceId, refId: systemId });
    return docs.map((d) => d.data);
  }

  /** Reads a batch from its source; any observation naming another system is refused rather than re-bound. */
  async function read(ctx: AppContext, systemId: string, source: IngestSource, payload: unknown): Promise<Observation[]> {
    switch (source) {
      case "pipes":
        if (!Array.isArray(payload)) throw badRequest("observations must be a list.");
        return payload.map((o, i) => normalizeObservation(o, `observations[${i}]`));
      case "otlp":
        return fromOtlp(payload);
      case "langfuse":
        return fromLangfuse(payload);
      case "journal": {
        const runId = String((payload as { runId?: unknown })?.runId ?? "");
        const events = (await repos.documents.list<RunEvent>(RUN_EVENT_KIND, { workspaceId: ctx.workspaceId, refId: runId })).map((d) => d.data);
        const started = events.find((e) => e.type === "run.started");
        if (!started || started.data.systemId !== systemId) throw new RunError("not_found", "Run not found.");
        const bundle = await repos.systems.getBundle(systemId);
        return fromJournal(events, { systemId, nodeTypes: Object.fromEntries(bundle.nodes.map((n) => [n.id, n.type])) });
      }
      default:
        throw badRequest("source must be pipes, journal, otlp, langfuse or bus.");
    }
  }

  return {
    async record(ctx: AppContext, systemId: string, input: { source: IngestSource; payload: unknown }): Promise<IngestResult & { observations: number }> {
      assertCan(ctx, "workflows.edit");
      const id = await ensureSystem(ctx, systemId);
      if (input?.source === "bus") throw badRequest("Bus events go to recordLineage.");
      let batch: Observation[];
      try {
        batch = await read(ctx, id, input?.source, input?.payload);
      } catch (error) {
        if (error instanceof TraceShapeError) throw badRequest(error.message);
        throw error;
      }
      if (batch.length > INGEST_LIMITS.batch) throw badRequest(`A batch holds at most ${INGEST_LIMITS.batch} observations.`);
      const foreign = batch.find((o) => o.binding.systemId !== undefined && o.binding.systemId !== id);
      if (foreign) throw badRequest(`Observation ${foreign.id} names another system.`);
      const mapping = await names(id);
      const bound = batch.map((o) => bindByName({ ...o, binding: { ...o.binding, systemId: id } }, mapping));
      const existing = await stored(ctx, id);
      if (existing.length + bound.length > INGEST_LIMITS.stored) throw new RunError("quota_exceeded", `A system keeps at most ${INGEST_LIMITS.stored} observations.`);
      const { result } = ingest(new Map(existing.map((o) => [o.id, o])), bound);
      for (const o of result.added) await repos.documents.put({ kind: OBSERVATION_KIND, id: `${id}:${o.id}`, workspaceId: ctx.workspaceId, refId: id, data: o });
      return { ...result, observations: existing.length + result.added.length };
    },

    /** Bus events, reduced to lineage (id, type, source, time, cause, correlation, binding); their data is never read. */
    async recordLineage(ctx: AppContext, systemId: string, events: unknown): Promise<{ added: number; duplicates: number }> {
      assertCan(ctx, "workflows.edit");
      const id = await ensureSystem(ctx, systemId);
      if (!Array.isArray(events) || events.length > INGEST_LIMITS.batch) throw badRequest(`events must be a list of at most ${INGEST_LIMITS.batch}.`);
      let parsed: BusEvent[];
      try {
        parsed = events.map((e, i) => normalizeBusEvent(e, `events[${i}]`));
      } catch (error) {
        if (error instanceof TraceShapeError) throw badRequest(error.message);
        throw error;
      }
      const seen = new Set((await repos.documents.list<BusEvent>(BUS_LINEAGE_KIND, { workspaceId: ctx.workspaceId, refId: id })).map((d) => d.data.id));
      let added = 0;
      for (const e of parsed) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        added += 1;
        await repos.documents.put({ kind: BUS_LINEAGE_KIND, id: `${id}:${e.id}`, workspaceId: ctx.workspaceId, refId: id, data: e });
      }
      return { added, duplicates: parsed.length - added };
    },

    /** A person's confirmed mapping from observation names to nodes; applied to observations ingested afterwards. */
    async bindNames(ctx: AppContext, systemId: string, mapping: unknown): Promise<{ names: Record<string, string> }> {
      assertCan(ctx, "workflows.edit");
      const id = await ensureSystem(ctx, systemId);
      if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw badRequest("names must be an object of observation name to node id.");
      const entries = Object.entries(mapping as Record<string, unknown>);
      if (entries.length > INGEST_LIMITS.names) throw badRequest(`At most ${INGEST_LIMITS.names} names.`);
      const nodes = new Set((await repos.systems.getBundle(id)).nodes.map((n) => n.id));
      for (const [name, node] of entries) if (typeof node !== "string" || !nodes.has(node)) throw badRequest(`${name} maps to ${String(node)}, which is not a node of this system.`);
      const value = Object.fromEntries(entries) as Record<string, string>;
      await repos.documents.put({ kind: NAME_BINDING_KIND, id, workspaceId: ctx.workspaceId, refId: id, data: { names: value } });
      return { names: value };
    },

    /** The observed graph over a window, compared with the designed workflow; with `traceId`, that trace expanded. */
    async graph(ctx: AppContext, systemId: string, query: { from?: string; to?: string; traceId?: string } = {}) {
      assertCan(ctx, "workflows.view");
      const id = await ensureSystem(ctx, systemId);
      for (const t of [query.from, query.to]) if (t !== undefined && !Number.isFinite(Date.parse(t))) throw badRequest("from and to must be times.");
      const window = inWindow(await stored(ctx, id), { from: query.from, to: query.to });
      const lineage = (await repos.documents.list<BusEvent>(BUS_LINEAGE_KIND, { workspaceId: ctx.workspaceId, refId: id })).map((d) => d.data);
      const observed = aggregate(window, lineage);
      const bundle = await repos.systems.getBundle(id);
      const comparison = compareShapes(workflowShape(bundle.nodes, bundle.pipes), observedShape(observed));
      return { observed, comparison, ...(query.traceId ? { trace: { aggregated: aggregate(window.filter((o) => o.traceId === query.traceId)), expanded: expandedView(window, query.traceId) } } : {}) };
    }
  };
}
