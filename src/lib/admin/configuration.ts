import { admetosConfig, appOrigin, gatewayBase, secureServiceUrl } from "../admetos/config";
import { MIN_SECRET_LENGTH } from "../admetos/cookies";
import { connectionsConfig } from "../admetos/connection-settings";
import { admetosBusConfig } from "../admetos/bus";
import { admetosConsumerConfig } from "../admetos/inbound";
import { serverSecretFrom } from "../convex/serverSecret";
import { auditSigner } from "../audit/signing";
import { graphConfig } from "../cloud/aura";

type Source = Record<string, string | undefined>;
export type Area = "access" | "organization" | "feature";
export type Setup = {
  key: string;
  area: Area;
  name: string;
  status: "configured" | "missing" | "off" | "incomplete";
  note: string;
};

/**
 * The same production criteria for the operator review and the CLI. Deliberately
 * return only application-authored strings. A local setting never proves that a
 * provider has been provisioned, that credentials work or that a grant is live.
 */
export function configuration(source: Source) {
  const rows: Setup[] = [];
  const defined = (key: string) => Boolean(source[key]?.trim());
  const keyLength = (key: string) => source[key]?.trim().length ?? 0;
  function check(area: Area, key: string, name: string, keys: string[], ok: boolean, action: string, configured: string) {
    const present = keys.some(defined);
    const status = ok ? "configured" : present ? "incomplete" : area === "feature" ? "off" : "missing";
    rows.push({ key, name, area, status, note: ok ? configured : action });
  }
  const account = admetosConfig(source);
  const identity = Boolean(account && secureServiceUrl(account.issuer));
  const origin = secureServiceUrl(appOrigin(source), true);
  const storeKey = serverSecretFrom(source);
  const storage = Boolean(storeKey && secureServiceUrl(source.CONVEX_URL) && source.PIPES_USE_MOCKS === "false");
  const session = keyLength("ADMETOS_SESSION_SECRET") >= MIN_SECRET_LENGTH;
  const bus = admetosBusConfig({ ...source, NODE_ENV: "production" });
  const webhook = Boolean(bus && admetosConsumerConfig(source));
  const gateway = (() => {
    try { return secureServiceUrl(gatewayBase(source)); } catch { return false; }
  })();
  const secrets = [account?.clientSecret, storeKey, ...[
    "ADMETOS_SESSION_SECRET", "ADMETOS_WEBHOOK_SECRET_KEY", "PIPES_ENCRYPTION_KEY", "CRON_SECRET", "FABRIC_GRAPH_KEY"
  ].map((key) => source[key]?.trim())].filter(Boolean);
  const distinct = secrets.length === new Set(secrets).size;
  const billing = ["CREEM_API_KEY", "CREEM_WEBHOOK_SECRET", "CREEM_PRODUCT_BUILDER", "CREEM_PRODUCT_PRO"];
  const payments = billing.every(defined) && source.CREEM_TEST_MODE !== "1";

  check("access", "origin", "Public address", ["NEXT_PUBLIC_APP_URL"], origin,
    "Set the HTTPS application origin without a path.", "Check the registered callback and sign-out addresses.");
  check("access", "identity", "Admetos Accounts", ["ADMETOS_ISSUER", "ADMETOS_CLIENT_ID", "ADMETOS_CLIENT_SECRET"], identity,
    "Set the HTTPS issuer and both client credentials.", "Test a member sign-in and sign-out with the registered client.");
  check("access", "session", "Session protection", ["ADMETOS_SESSION_SECRET"], session,
    "Give the session key at least 32 random characters.", "Check expiry, session revocation and back-channel logout.");
  check("access", "storage", "Durable storage", ["CONVEX_URL", "PIPES_CONVEX_SERVER_KEY", "PIPES_CONVEX_SECRET", "ADMETOS_CONVEX_SECRET"], storage,
    "Turn mocks off and set the HTTPS Convex URL and server key.", "Verify the same server key, issuer and indexes in Convex.");
  check("access", "isolation", "Key separation", ["ADMETOS_SESSION_SECRET", "ADMETOS_CLIENT_SECRET", "PIPES_CONVEX_SERVER_KEY"], distinct && secrets.length >= 3 && identity && session && Boolean(storeKey),
    distinct ? "Provide individual client, storage and session secrets." : "Separate the reused secrets and plan any key migration.",
    "Supplied keys differ. Keep a recovery procedure for each one.");
  check("organization", "events", "Admetos events", ["ADMETOS_EVENTS_URL"], Boolean(bus),
    "Set the HTTPS Events URL and the Accounts credentials.", "Verify publish, subscribe and read grants for the installation.");
  check("organization", "lifecycle", "Access revocation", ["ADMETOS_WEBHOOK_SECRET_KEY"], webhook,
    "Set a base64 key containing 32 bytes and configure Events.", "Test delivery and inspect the local subscriptions below.");
  check("organization", "gateway", "MCP gateway", ["ADMETOS_MCP_BASE_URL"], gateway,
    "Supply a valid HTTPS gateway address.", "Test discovery and an authorized read through the organization gateway.");
  check("organization", "scheduler", "Scheduled operations", ["CRON_SECRET"], keyLength("CRON_SECRET") >= 16,
    "Use a scheduler credential of at least 16 random characters.", "Check schedules, safety limits and observation cleanup.");
  check("feature", "toolkits", "Workspace tool access", ["ADMETOS_CONNECTIONS_URL"], identity && Boolean(connectionsConfig({...source,NODE_ENV:"production"})),
    "Set the HTTPS Connections origin and Accounts client for guarded tasks.", "Verify connections:read in the installation and test a revoked toolkit in an isolated project.");
  check("feature", "connections", "Connection vault", ["PIPES_ENCRYPTION_KEY", "PIPES_SESSION_SECRET"], keyLength("PIPES_ENCRYPTION_KEY") >= 32,
    "Use a dedicated encryption key. Migrate existing connections before changing it.", "Test a restricted connection without exporting its credentials.");
  check("feature", "audit-signing", "Audit signing", ["FABRIC_AUDIT_SIGNING_KEY"], Boolean(auditSigner(source.FABRIC_AUDIT_SIGNING_KEY ?? "")),
    "Configure a separate Ed25519 signing key for audit exports.", "Confirm the public fingerprint and verify a signed sample independently.");
  check("feature", "graph", "Neo4j work graph", ["NEO4J_URI", "NEO4J_DATABASE", "NEO4J_USERNAME", "NEO4J_PASSWORD", "FABRIC_GRAPH_KEY"], Boolean(graphConfig(source)),
    "Supply the Aura service, database, credentials and separate graph key.", "Check a synthetic projection and its removal.");
  check("feature", "assistant", "Editor assistant", ["OPENAI_API_KEY"], defined("OPENAI_API_KEY"),
    "Set a model credential to enable the provider.", "Check a limited proposal and its measured cost.");
  check("feature", "billing", "Live billing", billing, payments,
    "Supply live product IDs, API credentials and a webhook secret.", "Verify a signed receipt and a duplicate delivery.");
  const enabled = (area: Area) => rows.filter((row) => row.area === area).every((row) => row.status === "configured");
  return {
    version: 1 as const,
    accessConfigured: enabled("access"),
    organizationConfigured: enabled("access") && enabled("organization"),
    providerReadiness: { convexConfigured: storage, authConfigured: identity && session && storage && origin, billingConfigured: payments, aiConfigured: defined("OPENAI_API_KEY") },
    rows
  };
}

export type InstallationConfig = ReturnType<typeof configuration>;
