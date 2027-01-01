/**
 * The two cookies Sign in with Admetos sets, both sealed with AES-256-GCM
 * under ADMETOS_SESSION_SECRET (WebCrypto only):
 *
 * - the flow cookie: state, nonce and PKCE verifier for one sign-in in flight,
 *   scoped to the Admetos routes and short-lived;
 * - the session cookie: only the id of a server-side session row, so a session
 *   can be ended from the server (sign-out, back-channel logout, linking).
 *
 * Tampered, expired or foreign values open to null, never to an error.
 *
 * The legacy Auth0 session cookie (`src/lib/auth/sessionCookie.ts`) is sealed
 * the same way, as kind "user", under its own secret.
 */

export const FLOW_COOKIE = "pipes_admetos_flow";
export const SESSION_COOKIE = "pipes_admetos_session";
export const FLOW_TTL_SECONDS = 600;
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export type LegacyProof = { externalId: string; sessionId: string };
export type FlowState = { state: string; nonce: string; verifier: string; returnTo: string; link?: LegacyProof };
export type SessionCookie = { sessionId: string };

export const MIN_SECRET_LENGTH = 32;

export type SealedKind = "flow" | "session" | "user";

async function keyFrom(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < MIN_SECRET_LENGTH) throw new Error("A cookie secret must be at least 32 characters");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pipes-admetos-cookie:${secret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toB64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromB64url(value: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(value, "base64url");
  const out = new Uint8Array(new ArrayBuffer(buf.length));
  out.set(buf);
  return out;
}

/** `<iv>.<ciphertext>`. `kind` is sealed in, so a flow cookie never opens as a session. */
export async function seal(kind: SealedKind, payload: object, secret: string, ttlSeconds: number, now = Date.now()): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const plaintext = new TextEncoder().encode(JSON.stringify({ k: kind, v: payload, exp }));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(secret), plaintext);
  return `${toB64url(iv)}.${toB64url(new Uint8Array(ciphertext))}`;
}

export async function openSealed(kind: SealedKind, value: string | undefined, secret: string, now: number): Promise<Record<string, unknown> | null> {
  if (!value) return null;
  try {
    const [iv, ciphertext] = value.split(".");
    if (!iv || !ciphertext) return null;
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await keyFrom(secret), fromB64url(ciphertext));
    const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as { k?: unknown; v?: unknown; exp?: unknown };
    if (parsed.k !== kind || typeof parsed.exp !== "number" || parsed.exp <= Math.floor(now / 1000)) return null;
    return parsed.v && typeof parsed.v === "object" ? (parsed.v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function openFlow(value: string | undefined, secret: string, now = Date.now()): Promise<FlowState | null> {
  const v = await openSealed("flow", value, secret, now);
  if (!v) return null;
  const { state, nonce, verifier, returnTo } = v;
  if (typeof state !== "string" || typeof nonce !== "string" || typeof verifier !== "string" || typeof returnTo !== "string") return null;
  if (v.link !== undefined) {
    const link = v.link as Partial<LegacyProof>;
    if (!link || !link.externalId || !link.sessionId || typeof link.externalId !== "string" || typeof link.sessionId !== "string") return null;
    return { state, nonce, verifier, returnTo, link: { externalId: link.externalId, sessionId: link.sessionId } };
  }
  return { state, nonce, verifier, returnTo };
}

export async function openSessionCookie(value: string | undefined, secret: string, now = Date.now()): Promise<SessionCookie | null> {
  const v = await openSealed("session", value, secret, now);
  return v && typeof v.sessionId === "string" ? { sessionId: v.sessionId } : null;
}

export function cookieOptions(maxAge: number, path = "/") {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path,
    maxAge
  };
}
