import { TRACE_QUEUE } from "@/domain/cloud/kinds";
import { assertCan } from "@/domain/permissions";
import { aggregate, expandedView, inWindow } from "@/domain/observability/aggregate";
import { compareShapes, observedShape, workflowShape } from "@/domain/observability/compare";
import { ingest, type IngestResult } from "@/domain/observability/ingest";
import { operations } from "@/domain/observability/operations";
import { fromJournal } from "@/domain/observability/sources/journal";
import { fromLangfuse } from "@/domain/observability/sources/langfuse";
import { fromOtlp } from "@/domain/observability/sources/otlp";
import { bindByName, normalizeBusEvent, normalizeObservation, TraceShapeError, type BusEvent, type Observation } from "@/domain/observability/trace";
import { cutoff, retentionDays } from "@/domain/observability/retention";
import { dayOf, dayStart, planSweep, remainder, traceStarts, viewOf, type DayRollup } from "@/domain/observability/rollup";
import { RUN_EVENT_KIND } from "@/domain/rails/journal";
import type { RunEvent } from "@/domain/rails/types";
import { RunError } from "@/domain/runs/engine";
import type { AppContext, RepositorySet, StoredDocument } from "@/lib/repositories/contracts";

/**
 * Observations of a system (ADR 0006, roadmap S4). Ingest reads one of four
 * sources, binds every observation to the system it was sent for, drops
 * payload by construction (the readers keep only trace-model fields) and
 * stores each observation once, keyed by its id. Reading returns the
 * aggregated observed graph for a window, compared with the designed
 * workflow, and, for one trace, Langfuse's expanded view.
 *
 * Retention: each workspace keeps raw observations and bus lineage for its
 * `observationRetentionDays` (the trust settings' retention policy, thirty
 * days unless set). Expired rows are swept by a cron pass and before every
 * ingest, never read once expired, and not accepted when they arrive already
 * expired. The per-system cap holds whatever the window.
 *
 * Rollups: before the sweep deletes a trace or an event it is rolled into its
 * UTC day (domain/observability/rollup.ts), one document per system and day,
 * written before the rows go. The cutoff is the start of a UTC day, so a day
 * is rolled whole and once; ingest refuses rows of a rolled trace, event or
 * day, and the observed graph reads rollups plus the raw rows none covers.
 */

export const OBSERVATION_KIND = "observation";
export const BUS_LINEAGE_KIND = "bus_lineage";
export const NAME_BINDING_KIND = "observation_names";
export const ROLLUP_KIND = "observation_rollup";

export const INGEST_LIMITS = { batch: 5000, stored: 50_000, names: 500 } as const;

export type IngestSource = "pipes" | "journal" | "otlp" | "langfuse" | "bus";

/** The audit action the trust settings store the retention policy under (WorkspaceGovernanceService). */
export const RETENTION_POLICY_ACTION = "governance.retention_policy.updated";

type Clock = { now?: Date | string };
const nowOf = (clock?: Clock) => new Date(clock?.now ?? Date.now());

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

  /** The workspace's window in days, read the way the trust settings read it: the latest policy, else the default. */
  async function windowDays(workspaceId: string): Promise<number> {
    const rows = await repos.audits.list(workspaceId, { actionPrefix: RETENTION_POLICY_ACTION, limit: 1 });
    try {
      return retentionDays(rows.length ? (JSON.parse(rows[0].metadata ?? "{}") as { observationRetentionDays?: unknown }).observationRetentionDays : undefined);
    } catch {
      return retentionDays(undefined);
    }
  }

  /** The instant before which rows are expired: the window's cutoff, at the start of its UTC day. */
  async function cutoffFor(workspaceId: string, clock?: Clock): Promise<string> {
    return dayStart(cutoff(nowOf(clock), await windowDays(workspaceId)));
  }

  async function rollupsOf(workspaceId: string, systemId: string): Promise<DayRollup[]> {
    return (await repos.documents.list<DayRollup>(ROLLUP_KIND, { workspaceId, refId: systemId })).map((d) => d.data);
  }

  /**
   * Rolls and deletes each system's expired traces and bus events: new day
   * rollups are written first, then every expired raw row is removed. A pass
   * interrupted between the two is finished by the next one, which finds the
   * rows already rolled and only deletes them. `systemId` limits it to one system.
   */
  async function sweepWorkspace(workspaceId: string, clock?: Clock, systemId?: string): Promise<{ observations: number; lineage: number; rolled: number; cutoff: string }> {
    const at = await cutoffFor(workspaceId, clock);
    const filter = { workspaceId, ...(systemId ? { refId: systemId } : {}) };
    const obsDocs = await repos.documents.list<Observation>(OBSERVATION_KIND, filter);
    const busDocs = await repos.documents.list<BusEvent>(BUS_LINEAGE_KIND, filter);
    const systems = new Set([...obsDocs, ...busDocs].map((d) => d.refId ?? ""));
    let observations = 0;
    let lineage = 0;
    let rolled = 0;
    for (const system of systems) {
      const own = <T>(docs: StoredDocument<T>[]) => docs.filter((d) => (d.refId ?? "") === system);
      const plan = planSweep(await rollupsOf(workspaceId, system), own(obsDocs).map((d) => d.data), own(busDocs).map((d) => d.data), at);
      for (const r of plan.rollups) await repos.documents.put({ kind: ROLLUP_KIND, id: `${system}:${r.day}`, workspaceId, refId: system, data: r });
      rolled += plan.rollups.length;
      for (const o of plan.deleteObservations) await repos.documents.remove(OBSERVATION_KIND, `${system}:${o.id}`);
      for (const e of plan.deleteEvents) await repos.documents.remove(BUS_LINEAGE_KIND, `${system}:${e.id}`);
      observations += plan.deleteObservations.length;
      lineage += plan.deleteEvents.length;
    }
    return { observations, lineage, rolled, cutoff: at };
  }

  /** Raw observations no rollup covers, of traces that started at or after `after`. */
  async function stored(ctx: Pick<AppContext, "workspaceId">, systemId: string, after?: string): Promise<Observation[]> {
    const docs = (await repos.documents.list<Observation>(OBSERVATION_KIND, { workspaceId: ctx.workspaceId, refId: systemId })).map((d) => d.data);
    const starts = traceStarts(docs);
    return remainder(await rollupsOf(ctx.workspaceId, systemId), docs.filter((o) => after === undefined || starts.get(o.traceId)! >= after)).observations;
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

  async function persist(ctx: Pick<AppContext, "workspaceId">, id: string, batch: Observation[], clock?: Clock) {
    if (batch.length > INGEST_LIMITS.batch) throw badRequest(`A batch holds at most ${INGEST_LIMITS.batch} observations.`);
    const foreign = batch.find((o) => o.binding.systemId !== undefined && o.binding.systemId !== id);
    if (foreign) throw badRequest(`Observation ${foreign.id} names another system.`);
    const mapping = await names(id);
    const bound = batch.map((o) => bindByName({ ...o, binding: { ...o.binding, systemId: id } }, mapping));
    const { cutoff: at } = await sweepWorkspace(ctx.workspaceId, clock, id);
    const rollups = await rollupsOf(ctx.workspaceId, id);
    const existing = await stored(ctx, id);
    // A row is refused when it started before the cutoff, or would join a trace or a day already rolled.
    const rolledTraces = new Set(rollups.flatMap((r) => r.traces));
    const rolledDays = new Set(rollups.map((r) => r.day));
    const candidates = bound.filter((o) => o.startTime >= at && !rolledTraces.has(o.traceId));
    const starts = traceStarts([...existing, ...candidates]);
    const current = candidates.filter((o) => !rolledDays.has(dayOf(starts.get(o.traceId)!)));
    const { result } = ingest(new Map(existing.map((o) => [o.id, o])), current);
    if (existing.length + result.added.length > INGEST_LIMITS.stored) throw new RunError("quota_exceeded", `A system keeps at most ${INGEST_LIMITS.stored} observations.`);
    for (const o of result.added) await repos.documents.put({ kind: OBSERVATION_KIND, id: `${id}:${o.id}`, workspaceId: ctx.workspaceId, refId: id, data: o });
    return { ...result, observations: existing.length + result.added.length, expired: bound.length - current.length };
  }

  /** A marker is acknowledged only after the entire trace has passed through retention and deduplication.
   * A crash or competing reader may reapply a batch. Stable observation ids make that harmless. */
  async function collect(workspaceId: string, systemId: string, clock?: Clock) {
    type Marker = { nodes: [string, string][] };
    const repo = repos.documents;
    const limit = 12;
    const rows = repo.recent ? await repo.recent<Marker>(TRACE_QUEUE, workspaceId, limit + 1, systemId, true)
      : (await repo.list<Marker>(TRACE_QUEUE, { workspaceId, refId: systemId })).slice(0, limit + 1);
    const pending = rows.filter((r) => r.workspaceId === workspaceId && r.refId === systemId);
    if (!pending.length) return { collected: 0, more: false };
    const entries = await Promise.all(pending.slice(0, limit).map(async (row) => {
      const journal = await repo.list<RunEvent>(RUN_EVENT_KIND, { workspaceId, refId: row.id });
      const events = journal.filter((d) => d.workspaceId === workspaceId && d.refId === row.id && d.data.runId === row.id).map((d) => d.data);
      if (events.find((e) => e.type === "run.started")?.data.systemId !== systemId) return null;
      return { id: row.id, observations: fromJournal(events, { systemId, nodeTypes: Object.fromEntries(row.data.nodes) }) };
    }));
    const batch: Observation[] = [];
    const ready: string[] = [];
    for (const entry of entries) {
      if (!entry || !entry.observations.length || batch.length + entry.observations.length > INGEST_LIMITS.batch) continue;
      batch.push(...entry.observations);
      ready.push(entry.id);
    }
    if (batch.length) {
      await persist({ workspaceId }, systemId, batch, clock);
      for (const run of ready) await repo.remove(TRACE_QUEUE, run);
    }
    return { collected: ready.length, more: ready.length < pending.length };
  }

  return {
    async record(ctx: AppContext, systemId: string, input: { source: IngestSource; payload: unknown }, clock?: Clock): Promise<IngestResult & { observations: number; expired: number }> {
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
      return persist(ctx, id, batch, clock);
    },

    /** Bus events, reduced to lineage (id, type, source, time, cause, correlation, binding); their data is never read. */
    async recordLineage(ctx: AppContext, systemId: string, events: unknown, clock?: Clock): Promise<{ added: number; duplicates: number; expired: number }> {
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
      const { cutoff: at } = await sweepWorkspace(ctx.workspaceId, clock, id);
      const rollups = await rollupsOf(ctx.workspaceId, id);
      const rolledDays = new Set(rollups.map((r) => r.day));
      const rolledEvents = new Set(rollups.flatMap((r) => Object.keys(r.events)));
      const seen = new Set((await repos.documents.list<BusEvent>(BUS_LINEAGE_KIND, { workspaceId: ctx.workspaceId, refId: id })).map((d) => d.data.id));
      let added = 0;
      let expired = 0;
      for (const e of parsed) {
        if (e.time < at || rolledDays.has(dayOf(e.time)) || rolledEvents.has(e.id)) {
          expired += 1;
          continue;
        }
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        added += 1;
        await repos.documents.put({ kind: BUS_LINEAGE_KIND, id: `${id}:${e.id}`, workspaceId: ctx.workspaceId, refId: id, data: e });
      }
      return { added, duplicates: parsed.length - added - expired, expired };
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
    /** The cron pass: sweeps every workspace that holds observations or lineage. */
    async sweepAll(clock?: Clock): Promise<{ workspaces: number; observations: number; lineage: number; rolled: number }> {
      const pending = await repos.documents.list(TRACE_QUEUE, { allWorkspaces: true });
      const queues = new Map(pending.filter((d) => d.refId).map((d) => [JSON.stringify([d.workspaceId, d.refId]), d]));
      for (const { workspaceId, refId } of queues.values()) {
        const system = await repos.systems.get(refId!).catch(() => null);
        if (system?.workspaceId === workspaceId) await collect(workspaceId, refId!, clock).catch(() => undefined);
      }
      const kinds = [OBSERVATION_KIND, BUS_LINEAGE_KIND];
      const workspaces = new Set<string>();
      for (const kind of kinds) for (const d of await repos.documents.list(kind, { allWorkspaces: true })) workspaces.add(d.workspaceId);
      let observations = 0;
      let lineage = 0;
      let rolled = 0;
      for (const w of workspaces) {
        const swept = await sweepWorkspace(w, clock);
        observations += swept.observations;
        lineage += swept.lineage;
        rolled += swept.rolled;
      }
      return { workspaces: workspaces.size, observations, lineage, rolled };
    },

    /** The workspace's window and the instant before which rows are gone. */
    async retention(ctx: AppContext, clock?: Clock): Promise<{ days: number; cutoff: string }> {
      assertCan(ctx, "workflows.view");
      const days = await windowDays(ctx.workspaceId);
      return { days, cutoff: dayStart(cutoff(nowOf(clock), days)) };
    },

    async graph(ctx: AppContext, systemId: string, query: { from?: string; to?: string; traceId?: string } = {}, clock?: Clock) {
      assertCan(ctx, "workflows.view");
      const id = await ensureSystem(ctx, systemId);
      for (const t of [query.from, query.to]) if (t !== undefined && !Number.isFinite(Date.parse(t))) throw badRequest("from and to must be times.");
      // A failed collection never takes the historical graph down. Unacknowledged markers stay queued.
      const collection = await collect(ctx.workspaceId, id, clock).catch(() => ({ collected: 0, more: true }));
      // Expired rows are rolled up first, so the view is rollups plus current raw rows, with no overlap.
      const { cutoff: kept } = await sweepWorkspace(ctx.workspaceId, clock, id);
      const all = await stored(ctx, id, kept);
      const window = inWindow(all, { from: query.from, to: query.to });
      const lineage = (await repos.documents.list<BusEvent>(BUS_LINEAGE_KIND, { workspaceId: ctx.workspaceId, refId: id })).map((d) => d.data).filter((e) => e.time >= kept);
      // The observed graph covers whole UTC days of trace start: the rolled ones and the raw ones.
      const observed = viewOf(await rollupsOf(ctx.workspaceId, id), all, lineage, { from: query.from, to: query.to });
      const bundle = await repos.systems.getBundle(id);
      const comparison = compareShapes(workflowShape(bundle.nodes, bundle.pipes), observedShape(observed));
      // Operations need a window of positive length: the one asked for, else the span of what was observed.
      const span = { start: query.from ?? window.map((o) => o.startTime).sort()[0], end: query.to ?? window.map((o) => o.endTime).sort().at(-1) };
      const ops = span.start && span.end && Date.parse(span.end) > Date.parse(span.start) ? operations(all, { start: new Date(span.start).toISOString(), end: new Date(span.end).toISOString() }) : null;
      return { observed, comparison, operations: ops, collection, ...(query.traceId ? { trace: { aggregated: aggregate(window.filter((o) => o.traceId === query.traceId)), expanded: expandedView(window, query.traceId) } } : {}) };
    }
  };
}
