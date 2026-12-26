import { after } from "next/server";
import { acknowledge, DIRECTORY, isTaskEvent, permits, reference, type Directory } from "@/domain/cloud/directory";
import { canDeliver, METRICS, type Metrics } from "@/domain/cloud/metrics";
import { authorityFor } from "@/lib/convex/authority";
import { store } from "@/lib/convex/store";
import { BusTokenCache, admetosBusConfig } from "./bus";
import { buildEnvelope, cardTitle, type AdmetosChange, type AdmetosEnvelope } from "./events-contract";
import { drainOutbox, rowsOutboxStore, settleRow, type DrainResult, type OutboxStore } from "./outbox";
import { logAdmetos } from "./server";

/**
 * Pipes' systems on the Admetos event bus (docs/admetos.md "Events"). A system created or archived
 * is written to the outbox in the same transaction as the change (src/lib/admetos/outbox.ts):
 * Convex in provider mode (convex/admetosOutbox.ts, drained by its scheduler and a cron), the mock
 * store otherwise. Nothing is written unless the bus is configured and the workspace mirrors an
 * Admetos org.
 *
 * A card carries the system's name and nothing else: never its description, nodes or comments.
 */

const tokens = new BusTokenCache();

type EnvSource = Record<string, string | undefined>;
type OrgLookup = (workspaceId: string) => Promise<string | null>;

const convexMode = (source: EnvSource) => source.PIPES_USE_MOCKS === "false" && Boolean(source.CONVEX_URL?.trim());

/** Build the envelope for one change, or null when it is not published. Never throws. */
export async function systemEnvelope(
  change: AdmetosChange,
  system: { id: string; workspaceId: string; name: string },
  deps: { orgOf: OrgLookup; now?: number; version?: string | number }
): Promise<AdmetosEnvelope | null> {
  const orgId = await deps.orgOf(system.workspaceId);
  if (!orgId) return null;
  return buildEnvelope({ change, kind: "system", id: system.id, card: { is: "document", title: cardTitle(system.name, "System") }, at: deps.now ?? Date.now(), version: deps.version }, orgId, system.workspaceId);
}

/** The mock store's outbox. */
export function mockOutboxStore(): OutboxStore {
  const adapter = rowsOutboxStore(
    () => store.readDb().admetosOutbox,
    (rows) => {
      const db = store.readDb();
      db.admetosOutbox = rows;
      store.writeDb(db);
    }
  );
  return { ...adapter,
    async settle(eventId, claimId, settlement) {
      const db = store.readDb();
      const row = db.admetosOutbox.find((r) => r.eventId === eventId);
      if (!row || !settleRow(row, claimId, settlement)) return false;
      const ref = reference(row.envelope);
      if (ref && row.status !== "pending") {
        const entry = db.documents.find((d) => d.kind === DIRECTORY && d.id === ref.project && d.workspaceId === row.workspaceId);
        const data = entry && acknowledge(entry.data as Directory, row.envelope, row.status);
        if (entry && data) entry.data = data;
      }
      store.writeDb(db);
      return true;
    },
    async claim(now, limit) {
    const db = store.readDb();
    const eligible = db.admetosOutbox.filter((row) => {
      if (row.status === "pending" && isTaskEvent(row.envelope.type)) {
        const ref = reference(row.envelope);
        const workspace = db.workspaces.find((w) => w.id === row.workspaceId);
        const data = db.documents.find((d) => d.kind === DIRECTORY && d.id === ref?.project && d.workspaceId === row.workspaceId)?.data as Directory | undefined;
        const member = db.memberships.find((m) => m.workspaceId === row.workspaceId && m.userId === data?.grant.userId);
        return permits(data, authorityFor(workspace, member, "Admin", data?.grant.userId), row.envelope, workspace?.admetosOrgId);
      }
      if (row.status !== "pending" || row.envelope.type !== "com.admetos.pipes.monitor.window_closed") return true;
      const id = row.workspaceId;
      const state = db.documents.find((d) => d.kind === METRICS && d.id === id && d.workspaceId === id)?.data as Metrics | undefined;
      const user = state?.authority?.userId;
      const member = db.memberships.find((m) => m.workspaceId === id && m.userId === user);
      const grant = authorityFor(db.workspaces.find((w) => w.id === id), member, "Admin", user);
      return canDeliver(state, grant, row.envelope.subject, row.orgId, now);
    });
    if (eligible.length !== db.admetosOutbox.length) store.writeDb({ ...db, admetosOutbox: eligible });
    return adapter.claim(now, limit);
  } };
}

/**
 * Drains the mock store's outbox after the response (Next.js `after`), so a request never waits
 * on the bus. Convex drains its own outbox, so this does nothing in provider mode. A row this does
 * not get to (a crash, an outage) stays pending and the next drain sends it.
 */
export function drainSoon(source: EnvSource = process.env): Promise<DrainResult | null> | void {
  const cfg = admetosBusConfig(source);
  if (!cfg || convexMode(source)) return;
  const work = async () => {
    try {
      const outbox = mockOutboxStore();
      const result = await drainOutbox(outbox, cfg, { fetch, now: Date.now, cache: tokens });
      await outbox.prune(Date.now());
      return result;
    } catch (error) {
      logAdmetos("outbox drain failed", error instanceof Error ? error.message : "error");
      return null;
    }
  };
  try {
    after(work);
  } catch {
    // Outside a request (a script or a test): run it now and hand back the promise.
    return work();
  }
}
