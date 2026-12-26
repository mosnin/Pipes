import { jwtVerify, type JWTVerifyGetKey } from "jose";
import { readMembershipVersion } from "./membership";
import { appAudience, ADMETOS_APP_ID } from "@/lib/admetos/config";
import { AGENT_CAPABILITIES, type AgentCapability } from "@/lib/protocol/tokens";

/**
 * Admetos agent tokens on the protocol API and MCP (Admetos ADR 0011, docs/admetos.md "Agent tokens").
 * An agent Govern verified arrives with a five-minute ES256 `at+jwt` from Accounts, for Pipes'
 * audience alone, naming the agent and the one org it acts in. This file is the offline check; the
 * caller maps the org to the workspace that mirrors it.
 *
 * What the agent may do here is the lesser of two things: the scopes Govern asked for (`context:read`
 * reads systems, `context:write` also changes them) and the manifest's `auth.agents.scopes`.
 */

const AGENT_SUBJECT_PREFIX = "agent:";
const AGENT_ID = /^agt_[A-Za-z0-9_]{8,64}$/;
const TTL_SECONDS = 300;
const ORG_SLUG = /^[a-z][a-z0-9-]*[a-z0-9]$/;

/** The capabilities each Admetos scope grants an agent here. */
const READ: AgentCapability[] = ["systems:read", "schema:read", "templates:read", "versions:read", "validation:read"];
const SCOPE_CAPABILITIES: Record<string, readonly AgentCapability[]> = {
  "context:read": READ,
  // Explicit secret and personal memory grants are never implied by an organization scope.
  "context:write": AGENT_CAPABILITIES.filter((c) => c !== "connections:secrets" && c !== "memory:private")
};

/** Why a bearer was refused: a stable reason, never the token. */
export class AgentTokenError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "AgentTokenError";
  }
}

export type VerifiedAgent = {
  orgId: string;
  agent: { id: string; name: string };
  scopes: string[];
  capabilities: AgentCapability[];
  canWrite: boolean;
};

/** A compact JWS. Pipes' own protocol tokens (`ptk_…`) never are. */
export function looksLikeJwt(token: string): boolean {
  return /^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

export function capabilitiesFor(scopes: readonly string[]): AgentCapability[] {
  const out = new Set<AgentCapability>();
  for (const scope of scopes) {
    if (Object.hasOwn(SCOPE_CAPABILITIES, scope)) for (const cap of SCOPE_CAPABILITIES[scope]) out.add(cap);
  }
  return AGENT_CAPABILITIES.filter((c) => out.has(c));
}

type Options = { jwks: JWTVerifyGetKey; issuer: string; now?: number };

type VerifiedPerson = Omit<VerifiedAgent, "agent"> & { subject: string; membershipVersion?: number };

export async function verifyAgentToken(token: string, opts: Options): Promise<VerifiedAgent> {
  const verified = await verifyGatewayToken(token, opts);
  if (!("agent" in verified)) throw new AgentTokenError("not_agent_token");
  return verified;
}

/** Accounts' RFC 8693 exchange (Admetos MCP). Never use browser sessions or ID tokens here. */
export async function verifyGatewayToken(token: string, opts: Options): Promise<VerifiedAgent | VerifiedPerson> {
  let verified;
  try {
    verified = await jwtVerify(token, opts.jwks, {
      issuer: opts.issuer,
      audience: appAudience(ADMETOS_APP_ID),
      algorithms: ["ES256"],
      clockTolerance: 30,
      requiredClaims: ["exp", "iat", "sub", "jti"],
      ...(opts.now ? { currentDate: new Date(opts.now) } : {})
    });
  } catch {
    throw new AgentTokenError("invalid_token");
  }
  const { payload, protectedHeader } = verified;
  if (protectedHeader.typ?.toLowerCase() !== "at+jwt") throw new AgentTokenError("not_access_token");
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (aud.length !== 1) throw new AgentTokenError("audience");
  if (typeof payload.iat !== "number" || typeof payload.exp !== "number" ||
      payload.iat > (opts.now ?? Date.now()) / 1000 + 30 || payload.exp <= payload.iat ||
      payload.exp - payload.iat > TTL_SECONDS) throw new AgentTokenError("lifetime");
  if (payload.act !== undefined || payload.sid !== undefined) throw new AgentTokenError("not_agent_token");
  const org = payload.org as { id?: unknown; slug?: unknown; name?: unknown; role?: unknown; membershipVersion?: unknown } | undefined;
  if (!org || typeof org.id !== "string" || !org.id || org.id.length > 128 || typeof org.slug !== "string" || !ORG_SLUG.test(org.slug) || typeof org.name !== "string" || !org.name.trim()) {
    throw new AgentTokenError("org_claim");
  }
  if (typeof payload.jti !== "string" || payload.jti.length < 8) throw new AgentTokenError("jti");
  const scopes = typeof payload.scope === "string" ? payload.scope.split(/\s+/).filter(Boolean) : [];
  const capabilities = capabilitiesFor(scopes);
  if (!capabilities.length) throw new AgentTokenError("no_scope");
  if (payload.agent === undefined && (org.role === "owner" || org.role === "admin" || org.role === "member")) {
    if (typeof payload.sub !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub) ||
        typeof payload.client_id !== "string" || !payload.client_id.trim() || payload.app !== undefined) {
      throw new AgentTokenError("person_claim");
    }
    const membershipVersion = readMembershipVersion(org.membershipVersion);
    if (org.membershipVersion !== undefined && !membershipVersion) throw new AgentTokenError("membership_version");
    return { orgId: org.id, subject: payload.sub, ...(membershipVersion ? { membershipVersion } : {}), scopes, capabilities, canWrite: scopes.includes("context:write") };
  }
  const agent = payload.agent as { id?: unknown; name?: unknown } | undefined;
  if (!agent || typeof agent.id !== "string" || !AGENT_ID.test(agent.id) || typeof agent.name !== "string" || !agent.name.trim() || agent.name.length > 200) {
    throw new AgentTokenError("agent_claim");
  }
  if (payload.sub !== `${AGENT_SUBJECT_PREFIX}${agent.id}`) throw new AgentTokenError("subject");
  if (org.role !== "agent") throw new AgentTokenError("org_claim");
  return { orgId: org.id, agent: { id: agent.id, name: agent.name.trim() }, scopes, capabilities, canWrite: scopes.includes("context:write") };
}
