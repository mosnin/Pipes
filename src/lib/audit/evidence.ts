import { CompactSign } from "jose";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AccessDenied, assertCan } from "@/domain/permissions";
import { RequestIssue } from "@/domain/request-issue";
import { matchesAuthority } from "@/lib/convex/authority";
import { HttpError } from "@/lib/api/errors";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import type { AppContext, AuditRecord, RepositorySet } from "@/lib/repositories/contracts";
import { auditSigner } from "./signing";

const id = z.string().trim().min(1).max(180);
const time = z.union([z.iso.datetime({ offset: true }), z.iso.date()]).transform((s) => new Date(s).toISOString());
const filters = z.strictObject({
  actorType: z.enum(["user", "agent"]).optional(), actorId: id.optional(), systemId: id.optional(),
  actionPrefix: z.string().trim().regex(/^[a-zA-Z0-9_.:-]{1,128}$/).optional(),
  transport: z.enum(["mcp", "rest"]).optional(), outcome: z.enum(["success", "failure"]).optional(),
  since: time.optional(), until: time.optional()
});

const MAX_EVENTS = 10_000;
const MAX_PAGES = 40;
const changed = () => new RequestIssue("Activity changed while reading it. Try again with a narrower time range.", 409);
const tooLarge = () => new RequestIssue("Narrow the date range or filters to export at most 10,000 events.", 422);
const requireViewer = (ctx: AppContext) => {
  assertCan(ctx, "audit.view");
  if (ctx.actorType !== "user" || ctx.userId !== ctx.actorId || ctx.systemScope) throw new AccessDenied("audit.view");
};
export function signingInfo(ctx: AppContext) {
  requireViewer(ctx);
  const signer = auditSigner();
  return signer ? { available: true, kid: signer.kid, publicKey: signer.publicKey } : { available: false };
}

const safeCode = (value: string) => /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/.test(value) ? value : "other";
const transport = (metadata: unknown) => metadata === "mcp" || metadata === "rest" ? metadata : undefined;
const state = (v: unknown) => typeof v === "string" && ["active", "paused", "expired", "revoked", "inactive"].includes(v) ? v : undefined;
function facts(row: AuditRecord) {
  // Never spread untrusted metadata. A reviewer can look up an event by id in
  // the original workspace. Keep just the structured decision and channel.
  let meta;
  try { meta = JSON.parse(row.metadata ?? "{}"); } catch { return {}; }
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  if (row.targetType !== "agent_token" || !/^token\.(create|pause|resume|review|revoke)$/.test(row.action))
    return { transport: transport(meta.transport) };
  const date = (v: unknown) => typeof v === "string" && z.iso.datetime().safeParse(v).success ? v : undefined;
  return {
    before: state(meta.before), after: state(meta.after),
    revision: Number.isSafeInteger(meta.revision) ? meta.revision : undefined,
    reviewDueAt: date(meta.reviewDueAt), expiresAt: date(meta.expiresAt),
    mcpToolCount: Array.isArray(meta.mcpTools) && meta.mcpTools.length<=128 ? meta.mcpTools.length : undefined,
    capabilities: Array.isArray(meta.capabilities) ? AGENT_CAPABILITIES.filter((c) => meta.capabilities.includes(c)) : undefined
  };
}

export async function createEvidence(ctx: AppContext, repos: Pick<RepositorySet, "audits" | "memberships" | "rateLimits">, input: unknown) {
  requireViewer(ctx);
  const signer = auditSigner();
  if (!signer) throw new RequestIssue("Configure a dedicated audit signing key for this deployment.", 503);
  const filter = filters.parse(input);
  const at = new Date().toISOString();
  const until = filter.until && filter.until < at ? filter.until : at;
  if (filter.since && filter.since > until) throw new RequestIssue("The start must be on or before the end.");
  const { workspaceId, userId } = ctx;
  const authority = () => repos.memberships.authority(workspaceId, "Admin", userId);
  const original = await authority();
  if (!original) throw new AccessDenied("audit.view");
  const limit = await repos.rateLimits.consume({ bucket: "audit:export:" + workspaceId + ":" + userId, windowSeconds: 60, limit: 6, now: at });
  if (!limit.allowed) throw new HttpError(429, "rate_limited", "Too many exports. Try again in a minute.");
  const request = randomUUID();
  const receipt = (outcome: "success" | "failure", count: number) => repos.audits.add({
    workspaceId, actorType: "user", actorId: userId, action: "audit.export", targetType: "audit_export", targetId: request,
    outcome, metadata: JSON.stringify({ count, kid: signer.kid, until })
  });
  const events = [];
  const seen = new Set<string>();
  const cursors = new Set<string>();
  const aliases = new Map<string, number>();
  const ref = (value?: string) => {
    if (!value) return undefined;
    if (!aliases.has(value)) aliases.set(value, aliases.size + 1);
    return aliases.get(value);
  };
  let cursor: string | null = null;
  try {
    for (let pageNo = 0; ; pageNo++) {
      if (pageNo >= MAX_PAGES) throw tooLarge();
      if (pageNo && !matchesAuthority(await authority(), original)) throw new AccessDenied("audit.view");
      const page = await repos.audits.page(workspaceId, { ...filter, until, cursor, limit: 500 });
      for (const row of page.items) {
        if (events.length >= MAX_EVENTS) throw tooLarge();
        if (!row.id || seen.has(row.id) || !Number.isFinite(Date.parse(row.createdAt)) ||
          row.createdAt > until || filter.since && row.createdAt < filter.since) throw changed();
        seen.add(row.id);
        events.push({
          id: row.id, at: row.createdAt, actorType: safeCode(row.actorType), actor: ref(row.actorId),
          action: safeCode(row.action), targetType: safeCode(row.targetType), target: ref(row.targetId),
          workflow: ref(row.systemId), outcome: safeCode(row.outcome), ...facts(row)
        });
      }
      cursor = page.nextCursor;
      if (cursor == null) break;
      if (!cursor || cursors.has(cursor)) throw changed();
      cursors.add(cursor);
    }
    const payload = {
      format: "fabric1.audit.v1", workspaceId, request, cutoff: at,
      filters: { ...filter, actorId: undefined, systemId: undefined, until,
        actor: ref(filter.actorId), workflow: ref(filter.systemId) },
      count: events.length, events
    };
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    if (encoded.length > 8_000_000) throw tooLarge();
    const document = await new CompactSign(encoded)
      .setProtectedHeader({ alg: "EdDSA", typ: "fabric1-audit+jws", kid: signer.kid }).sign(signer.key);
    if (!matchesAuthority(await authority(), original)) throw new AccessDenied("audit.view");
    await receipt("success", events.length);
    return { document, request, count: events.length, kid: signer.kid };
  } catch (error) {
    await receipt("failure", events.length).catch(() => undefined);
    throw error;
  }
}
