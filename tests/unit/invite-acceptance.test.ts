// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as appFunctions from "../../convex/app";
import { createBoundedServices } from "@/domain/services/bounded";
import { EMAIL_UNVERIFIED, INVITE_INVALID, INVITE_TTL_MS, inviteAcceptable } from "@/lib/invites/accept";
import { createMockRepositories } from "@/lib/repositories/mock";

async function setup() {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const owner = await repos.users.provision({ externalId: "mock|owner", email: "owner@pipes.local", name: "Owner User" });
  await repos.entitlements.upsertPlanState({ workspaceId: owner.workspaceId, plan: "Pro", status: "active" });
  const person = (name: string) => repos.users.provision({ externalId: `mock|${name}`, email: `${name}@pipes.local`, name });
  const roleIn = async (userId: string) => (await repos.memberships.list(owner.workspaceId)).find((m) => m.userId === userId)?.role;
  const statusOf = async (token: string) => (await repos.invites.getByToken(token))?.status;
  return { repos, services, owner, person, roleIn, statusOf };
}

const verified = (email: string) => ({ email, emailVerified: true });

describe("who may accept an invite", () => {
  it("refuses someone else holding the link, with the error an unknown invite gets, and leaves it for the invitee", async () => {
    const { services, owner, person, roleIn, statusOf } = await setup();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    const mallory = await person("mallory");
    await expect(services.collaboration.acceptInvite(mallory, token, verified("mallory@pipes.local"))).rejects.toThrow(INVITE_INVALID);
    await expect(services.collaboration.acceptInvite(mallory, "no-such-token", verified("mallory@pipes.local"))).rejects.toThrow(INVITE_INVALID);
    expect(await roleIn(mallory.userId)).toBeUndefined();
    expect(await statusOf(token)).toBe("pending");

    const ada = await person("ada");
    await services.collaboration.acceptInvite(ada, token, verified("ada@pipes.local"));
    expect(await roleIn(ada.userId)).toBe("Editor");
  });

  it("refuses an unverified address with its own reason, the same whether or not the invite exists", async () => {
    const { services, owner, person, roleIn } = await setup();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    const ada = await person("ada");
    await expect(services.collaboration.acceptInvite(ada, token, { email: "ada@pipes.local", emailVerified: false })).rejects.toThrow(EMAIL_UNVERIFIED);
    await expect(services.collaboration.acceptInvite(ada, "no-such-token", { email: "ada@pipes.local", emailVerified: false })).rejects.toThrow(EMAIL_UNVERIFIED);
    expect(await roleIn(ada.userId)).toBeUndefined();
    // Once the address is verified the same invite goes through.
    await services.collaboration.acceptInvite(ada, token, verified("ada@pipes.local"));
    expect(await roleIn(ada.userId)).toBe("Editor");
  });

  it("matches the address trimmed and case-insensitively", async () => {
    const { repos, services, owner, person, roleIn } = await setup();
    const typed = await services.collaboration.invite(owner, "  Ada.Lovelace@Pipes.Local ", "Viewer");
    expect((await repos.invites.getByToken(typed.token))?.email).toBe("ada.lovelace@pipes.local");
    const ada = await person("ada");
    await services.collaboration.acceptInvite(ada, typed.token, verified("ADA.LOVELACE@pipes.local"));
    expect(await roleIn(ada.userId)).toBe("Viewer");

    // An invite stored with odd casing before addresses were normalized still matches.
    await repos.invites.add({ workspaceId: owner.workspaceId, email: " Bo@Example.COM", role: "Editor", token: "tok_legacy", invitedBy: owner.userId, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const bo = await person("bo");
    await services.collaboration.acceptInvite(bo, "tok_legacy", verified("bo@example.com "));
    expect(await roleIn(bo.userId)).toBe("Editor");
  });

  it("is single-use: a second acceptance is refused, by anyone", async () => {
    const { repos, services, owner, person, statusOf } = await setup();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    const ada = await person("ada");
    await services.collaboration.acceptInvite(ada, token, verified("ada@pipes.local"));
    expect(await statusOf(token)).toBe("accepted");
    await expect(services.collaboration.acceptInvite(ada, token, verified("ada@pipes.local"))).rejects.toThrow(INVITE_INVALID);
    const twin = await person("twin");
    await expect(services.collaboration.acceptInvite(twin, token, verified("ada@pipes.local"))).rejects.toThrow(INVITE_INVALID);
    expect((await repos.memberships.list(owner.workspaceId)).some((m) => m.userId === twin.userId)).toBe(false);
  });

  it("lets only one of two racing acceptances through", async () => {
    const { repos, services, owner, person } = await setup();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    const [one, two] = [await person("one"), await person("two")];
    const results = await Promise.allSettled([
      services.collaboration.acceptInvite(one, token, verified("ada@pipes.local")),
      services.collaboration.acceptInvite(two, token, verified("ada@pipes.local"))
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const joined = (await repos.memberships.list(owner.workspaceId)).filter((m) => m.userId === one.userId || m.userId === two.userId);
    expect(joined).toHaveLength(1);
  });

  it("refuses an expired invite, and invites lapse seven days after they are made", async () => {
    const { repos, services, owner, person, roleIn } = await setup();
    const before = Date.now();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    const expiresAt = Date.parse((await repos.invites.getByToken(token))!.expiresAt);
    expect(expiresAt - before).toBeGreaterThanOrEqual(INVITE_TTL_MS);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(INVITE_TTL_MS);

    await repos.invites.add({ workspaceId: owner.workspaceId, email: "ada@pipes.local", role: "Editor", token: "tok_old", invitedBy: owner.userId, expiresAt: new Date(Date.now() - 1000).toISOString() });
    const ada = await person("ada");
    await expect(services.collaboration.acceptInvite(ada, "tok_old", verified("ada@pipes.local"))).rejects.toThrow(INVITE_INVALID);
    expect(await roleIn(ada.userId)).toBeUndefined();
  });

  it("refuses a canceled invite", async () => {
    const { services, owner, person } = await setup();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    await services.collaboration.cancelInvite(owner, token);
    await expect(services.collaboration.acceptInvite(await person("ada"), token, verified("ada@pipes.local"))).rejects.toThrow(INVITE_INVALID);
  });

  it("checks the address again in the store, not only in the service", async () => {
    const { repos, services, owner, person, roleIn } = await setup();
    const { token } = await services.collaboration.invite(owner, "ada@pipes.local", "Editor");
    const mallory = await person("mallory");
    await expect(repos.invites.accept(token, mallory.userId, verified("mallory@pipes.local"))).rejects.toThrow(INVITE_INVALID);
    expect(await roleIn(mallory.userId)).toBeUndefined();
  });

  it("has no open-link or domain invite: an invite needs one full address", async () => {
    const { services, owner } = await setup();
    for (const email of ["", "   ", "@pipes.local", "pipes.local", "*@pipes.local ada"]) {
      await expect(services.collaboration.invite(owner, email, "Viewer"), JSON.stringify(email)).rejects.toThrow("Enter the email address to invite.");
    }
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(inviteAcceptable({ status: "pending", email: "", expiresAt: future }, verified(""), Date.now())).toBe(false);
    expect(inviteAcceptable({ status: "pending", email: "ada@pipes.local", expiresAt: "not a date" }, verified("ada@pipes.local"), Date.now())).toBe(false);
    expect(inviteAcceptable({ status: "pending", email: "ada@pipes.local", expiresAt: future }, null, Date.now())).toBe(false);
  });
});

describe("Convex acceptInvite", () => {
  const SECRET = "s".repeat(40);
  afterEach(() => vi.unstubAllEnvs());

  type Row = Record<string, unknown> & { _id: string };
  function fakeDb(invite: Row | null) {
    const inserts: Array<[string, Record<string, unknown>]> = [];
    const patches: Array<[string, Record<string, unknown>]> = [];
    const db = {
      query: (table: string) => ({
        withIndex: (_: string, build: (q: unknown) => unknown) => {
          const wanted: Record<string, unknown> = {};
          const q = { eq: (field: string, value: unknown) => ((wanted[field] = value), q) };
          build(q);
          return {
            first: async () => {
              if (table === "system_invites") return invite && invite.token === wanted.token ? invite : null;
              return null;
            }
          };
        }
      }),
      patch: async (id: string, value: Record<string, unknown>) => void patches.push([id, value]),
      insert: async (table: string, value: Record<string, unknown>) => void inserts.push([table, value])
    };
    return { ctx: { db }, inserts, patches };
  }

  const pending = (over: Record<string, unknown> = {}): Row => ({
    _id: "inv_1",
    workspaceId: "wks_1",
    email: "ada@pipes.local",
    role: "Editor",
    token: "tok",
    status: "pending",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...over
  });

  const accept = (ctx: unknown, args: Record<string, unknown>) =>
    (appFunctions.acceptInvite as unknown as { _handler: (c: unknown, a: Record<string, unknown>) => Promise<unknown> })._handler(ctx, { serverKey: SECRET, token: "tok", userId: "usr_1", ...args });

  it("refuses a wrong, unverified, expired, used or unknown invite the same way, writing nothing", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const cases: Array<[Row | null, Record<string, unknown>]> = [
      [pending(), { email: "mallory@pipes.local", emailVerified: true }],
      [pending(), { email: "ada@pipes.local", emailVerified: false }],
      [pending({ expiresAt: new Date(Date.now() - 1000).toISOString() }), { email: "ada@pipes.local", emailVerified: true }],
      [pending({ status: "accepted" }), { email: "ada@pipes.local", emailVerified: true }],
      [pending({ role: "Owner" }), { email: "ada@pipes.local", emailVerified: true }],
      [null, { email: "ada@pipes.local", emailVerified: true }]
    ];
    for (const [invite, args] of cases) {
      const { ctx, inserts, patches } = fakeDb(invite);
      await expect(accept(ctx, args), JSON.stringify([invite, args])).rejects.toThrow(INVITE_INVALID);
      expect(inserts).toEqual([]);
      expect(patches).toEqual([]);
    }
  });

  it("accepts the invited verified address, case-insensitively, and adds the membership", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const { ctx, inserts, patches } = fakeDb(pending({ email: "Ada@Pipes.Local" }));
    await accept(ctx, { email: " ada@pipes.LOCAL", emailVerified: true });
    expect(patches).toEqual([["inv_1", expect.objectContaining({ status: "accepted", acceptedBy: "usr_1" })]]);
    expect(inserts).toEqual([["workspace_members", expect.objectContaining({ workspaceId: "wks_1", userId: "usr_1", role: "Editor" })]]);
  });
});
