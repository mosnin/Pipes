import "server-only";
import type { LegacyProof } from "./cookies";
import { authSecret } from "@/lib/auth/secret";

/** Read-only ownership proof. This never grants app access or issues a legacy session. */
export async function activeLegacy(headers: Headers): Promise<LegacyProof | null> {
  if (!authSecret() || !headers.get("cookie")?.includes("pipes.session_token=")) return null;
  try {
    const auth = await (await import("@/lib/auth/server")).getAuth();
    const found = await auth.api.getSession({ headers, query: { disableRefresh: true, disableCookieCache: true } });
    if (!found || !found.user.emailVerified || new Date(found.session.expiresAt).getTime() <= Date.now()) return null;
    const user = found.user as typeof found.user & { externalId?: string | null; twoFactorEnabled?: boolean | null };
    const session = found.session as typeof found.session & { mfa?: boolean | null };
    const externalId = user.externalId ?? "ba|" + user.id;
    if (!externalId || !session.id || externalId.startsWith("admetos|") || (user.twoFactorEnabled && !session.mfa)) return null;
    return { externalId, sessionId: session.id };
  } catch { return null; }
}
