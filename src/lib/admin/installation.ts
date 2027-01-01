import { ADMETOS_EVENTS_PATH, appOrigin } from "../admetos/config";
import { admetosConsumerConfig, CONSUMED_EVENT_TYPES, openSecret, secretAad } from "../admetos/inbound";
import type { AdmetosStore } from "../admetos/store";
import type { DocumentsRepository } from "../repositories/contracts";

export type InstallationFacts = {
  organization: "linked" | "missing" | "unknown" | "local";
  publisher: "configured" | "missing" | "unknown" | "local";
  subscriptions: "complete" | "incomplete" | "unconfigured" | "unknown" | "local";
  expected: number;
  readable: number;
};

type ReviewStore = Pick<AdmetosStore, "orgOfWorkspace" | "subscriptions">;

/** A read-only cross-check. A stored webhook is no evidence of bus delivery.
 * Never create, delete, refresh or return a subscription as a side effect. */
export async function installationFacts(
  workspaceId: string, store: ReviewStore, documents: Pick<DocumentsRepository, "eventsReady">,
  source: Record<string, string | undefined> = process.env
): Promise<InstallationFacts> {
  const facts: InstallationFacts = {
    organization: "local", publisher: "local", subscriptions: "local", readable: 0, expected: CONSUMED_EVENT_TYPES.length
  };
  if (source.PIPES_USE_MOCKS !== "false" || !source.CONVEX_URL?.trim()) return facts;
  const [organization, publisher] = await Promise.allSettled([
    Promise.resolve().then(() => store.orgOfWorkspace(workspaceId)),
    Promise.resolve().then(() => documents.eventsReady?.())
  ]);
  const orgId = organization.status === "fulfilled" ? organization.value : null;
  facts.organization = organization.status === "rejected" ? "unknown" : orgId ? "linked" : "missing";
  facts.publisher = publisher.status === "rejected" || publisher.value === undefined ? "unknown" : publisher.value ? "configured" : "missing";
  const cfg = admetosConsumerConfig(source);
  if (!orgId || !cfg) {
    facts.subscriptions = !cfg ? "unconfigured" : "unknown";
    return facts;
  }
  try {
    const endpoint = appOrigin(source) + ADMETOS_EVENTS_PATH;
    const held = await store.subscriptions(orgId);
    const ids = new Set<string>();
    for (const filter of CONSUMED_EVENT_TYPES) {
      const rows = held.filter((row) => row.orgId === orgId && row.filter === filter);
      if (rows.length !== 1) continue;
      const row = rows[0];
      if (row.endpoint !== endpoint || !row.subscriptionId || ids.has(row.subscriptionId)) continue;
      ids.add(row.subscriptionId);
      if (await openSecret(cfg.secretKey, row.sealedSecret, secretAad(orgId, row.subscriptionId))) facts.readable++;
    }
    facts.subscriptions = facts.readable === facts.expected ? "complete" : "incomplete";
  } catch {
    facts.subscriptions = "unknown";
    facts.readable = 0;
  }
  return facts;
}
