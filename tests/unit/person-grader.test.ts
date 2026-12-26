// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { signIn } from "@/lib/admetos/core";
import { linkedSubject, personGrader } from "@/lib/admetos/person-grader";
import { dbRepo } from "@/lib/admetos/store";
import { store as mockStore, type DbShape } from "@/lib/convex/store";
import { createMockRepositories } from "@/lib/repositories/mock";

/**
 * One person, one grader (Admetos ADR 0061): a person whose Pipes account is linked to Admetos is
 * named by their Admetos subject when they grade an agent's work; anyone else by Pipes' own URN.
 * The link is read from Pipes' own identity rows, the ones Sign in with Admetos writes.
 */

const ISSUER = "https://accounts.test";
const BUS = { ADMETOS_ISSUER: ISSUER, ADMETOS_CLIENT_ID: "pipes-web", ADMETOS_CLIENT_SECRET: "client-secret-placeholder", ADMETOS_EVENTS_URL: "https://events.test" };

afterEach(() => vi.unstubAllEnvs());

function emptyDb(): DbShape {
  return { users: [], workspaces: [], memberships: [], planState: [], agentTokens: [], audits: [], admetosIdentities: [], admetosSessions: [], admetosLogoutJtis: [], admetosSubscriptions: [], admetosInboundEvents: [], admetosOutbox: [], documents: [] } as unknown as DbShape;
}

describe("person graders", () => {
  it("names a linked person by their subject, and anyone else by Pipes' member URN", () => {
    expect(personGrader("u1", "usr_ada0000001")).toBe("usr_ada0000001");
    expect(personGrader("u1", null)).toBe("urn:admetos:pipes:member:u1");
    expect(personGrader("u1", "auth0|abc")).toBe("urn:admetos:pipes:member:u1");
    expect(personGrader("bad|id", null)).toBeNull();
  });

  it("reads only this issuer's live link", () => {
    const rows = [
      { issuer: "https://other.test", subject: "usr_other00001" },
      { issuer: ISSUER, subject: "usr_ada0000001", erasedAt: 5 }
    ];
    expect(linkedSubject(rows, ISSUER)).toBeNull();
    expect(linkedSubject([...rows, { issuer: ISSUER, subject: "usr_ada0000002" }], ISSUER)).toBe("usr_ada0000002");
  });

  it("resolves a person linked with proof of their old account at their first Admetos sign-in, and no one unlinked", async () => {
    vi.stubEnv("PIPES_USE_MOCKS", "true");
    for (const [k, v] of Object.entries(BUS)) vi.stubEnv(k, v);
    const db = emptyDb();
    // An account that existed before Admetos: the callback confirmed the same active legacy session.
    db.users.push({ id: "user_ada", externalId: "auth0|ada", email: "ada@example.com", name: "Ada", createdAt: "" } as never);
    db.users.push({ id: "user_bo", externalId: "auth0|bo", email: "bo@example.com", name: "Bo", createdAt: "" } as never);
    const now = Date.now();
    const linked = await signIn(dbRepo(db), { issuer: ISSUER, linkExternalId: "auth0|ada", subject: "usr_ada0000001", email: "ada@example.com", emailVerified: true, name: "Ada", sid: "sid_ada", org: { id: "org_1", slug: "acme", name: "Acme", role: "member" }, expiresAt: now + 60_000 }, now);
    expect(linked).toMatchObject({ ok: true, linked: true });
    mockStore.writeDb(db);
    const users = createMockRepositories().users;
    expect(await users.admetosSubject("user_ada")).toBe("usr_ada0000001");
    expect(await users.admetosSubject("user_bo")).toBeNull();
    expect(await users.admetosSubject("no_such_user")).toBeNull();

    // With the bus off nothing is published, so nothing is resolved.
    vi.stubEnv("ADMETOS_EVENTS_URL", "");
    expect(await users.admetosSubject("user_ada")).toBeNull();
  });
});
