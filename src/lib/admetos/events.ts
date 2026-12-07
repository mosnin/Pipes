import { after } from "next/server";
import { BUS_RETRY_DELAYS_MS, BusTokenCache, admetosBusConfig, publishToBus, type AdmetosBusConfig, type PublishDeps } from "./bus";
import { buildEnvelope, cardTitle, type AdmetosChange, type AdmetosEnvelope } from "./events-contract";
import { logAdmetos } from "./server";
import { traceIdOf, traceparentFor } from "./trace";
import { convexAdmetosStore, mockAdmetosStore } from "./store";

/**
 * Pipes' systems on the Admetos event bus (docs/admetos.md "Events"). `SystemService` calls
 * `announceSystem` after a system is created or archived; the publish runs after the response
 * (Next.js `after`), so a request never waits on, or fails because of, the bus. Nothing happens
 * unless the bus is configured and the workspace mirrors an Admetos org.
 *
 * A card carries the system's name and nothing else: never its description, nodes or comments.
 */

const tokens = new BusTokenCache();

type OrgLookup = (workspaceId: string) => Promise<string | null>;

function orgLookup(source: Record<string, string | undefined> = process.env): OrgLookup {
  const convex = source.PIPES_USE_MOCKS === "false" && Boolean(source.CONVEX_URL?.trim());
  const store = convex ? convexAdmetosStore() : mockAdmetosStore();
  return (workspaceId) => store.orgOfWorkspace(workspaceId);
}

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

/** Publish with a couple of short retries; refusals are logged and dropped. */
export async function deliver(envelope: AdmetosEnvelope, cfg: AdmetosBusConfig, deps: PublishDeps & { sleep?: (ms: number) => Promise<void> }): Promise<boolean> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt++) {
    const outcome = await publishToBus(envelope, cfg, deps);
    if (outcome.kind === "published") return true;
    if (outcome.kind === "dropped" || attempt >= BUS_RETRY_DELAYS_MS.length) {
      logAdmetos("event dropped", `${envelope.type} ${outcome.reason} trace=${traceIdOf(await traceparentFor(envelope.id))}`);
      return false;
    }
    await sleep(BUS_RETRY_DELAYS_MS[attempt]!);
  }
}

/** Fire and forget, after the response. */
export function announceSystem(change: AdmetosChange, system: { id: string; workspaceId: string; name: string }, version?: string | number): void {
  const cfg = admetosBusConfig();
  if (!cfg) return;
  const work = async () => {
    try {
      const envelope = await systemEnvelope(change, system, { orgOf: orgLookup(), version });
      if (envelope) await deliver(envelope, cfg, { fetch, now: Date.now, cache: tokens });
    } catch (error) {
      logAdmetos("event not published", error instanceof Error ? error.message : "error");
    }
  };
  try {
    after(work);
  } catch {
    // Outside a request (a script or a test): run it now, still without awaiting it.
    void work();
  }
}
