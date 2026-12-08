import { describe, expect, it } from "vitest";
import type { Role } from "@/domain/pipes_schema_v1/schema";
import { canGrantRole } from "@/domain/permissions";
import { store } from "@/lib/convex/store";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import type { AppContext } from "@/lib/repositories/contracts";

async function setup() {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const owner = await repos.users.provision({ externalId: "mock|owner", email: "owner@pipes.local", name: "Owner User" });
  await repos.entitlements.upsertPlanState({ workspaceId: owner.workspaceId, plan: "Pro", status: "active" });
  /** A member of the owner's workspace holding `role`, as the context a request of theirs gets. */
  const member = async (name: string, role: Role): Promise<AppContext> => {
    const user = await repos.users.provision({ externalId: `mock|${name}`, email: `${name}@pipes.local`, name });
    await repos.memberships.add(owner.workspaceId, user.userId, role);
    return { ...owner, userId: user.userId, actorId: user.userId, role };
  };
  const recipient = async (name: string) => repos.users.provision({ externalId: `mock|${name}`, email: `${name}@pipes.local`, name });
  const roleIn = async (userId: string) => (await repos.memberships.list(owner.workspaceId)).find((m) => m.userId === userId)?.role;
  return { repos, services, owner, member, recipient, roleIn };
}

/** What the identity provider says about `name`, who signed up as `${name}@pipes.local`. */
const verified = (name: string) => ({ email: `${name}@pipes.local`, emailVerified: true });

describe("who may grant which role", () => {
  it("lets Owners and Admins grant up to their own role, never Owner, and nobody else anything", () => {
    expect(["Admin", "Editor", "Commenter", "Viewer"].every((r) => canGrantRole("Owner", r))).toBe(true);
    expect(["Admin", "Editor", "Commenter", "Viewer"].every((r) => canGrantRole("Admin", r))).toBe(true);
    for (const granter of ["Owner", "Admin", "Editor", "Commenter", "Viewer"] as Role[]) expect(canGrantRole(granter, "Owner")).toBe(false);
    for (const granter of ["Editor", "Commenter", "Viewer"] as Role[]) for (const r of ["Admin", "Editor", "Commenter", "Viewer"]) expect(canGrantRole(granter, r)).toBe(false);
    expect(canGrantRole("Owner", "Superuser")).toBe(false);
    expect(canGrantRole("Owner", undefined)).toBe(false);
  });
});

describe("invites", () => {
  it("refuses an invite that would grant Owner, whoever sends it", async () => {
    const { services, owner, member } = await setup();
    await expect(services.collaboration.invite(owner, "new@pipes.local", "Owner")).rejects.toThrow("cannot invite");
    await expect(services.collaboration.invite(await member("admin", "Admin"), "new@pipes.local", "Owner")).rejects.toThrow("cannot invite");
  });

  it("refuses an unknown role sent by a client", async () => {
    const { services, owner } = await setup();
    await expect(services.collaboration.invite(owner, "new@pipes.local", "Superuser" as Role)).rejects.toThrow("cannot invite");
  });

  it("lets Owners and Admins invite Admins, and refuses Editors and below any invite", async () => {
    const { services, owner, member, recipient, roleIn } = await setup();
    const fromOwner = await services.collaboration.invite(owner, "a1@pipes.local", "Admin");
    const fromAdmin = await services.collaboration.invite(await member("admin", "Admin"), "a2@pipes.local", "Admin");
    for (const role of ["Editor", "Commenter", "Viewer"] as Role[]) {
      await expect(services.collaboration.invite(await member(`m-${role}`, role), "x@pipes.local", "Admin")).rejects.toThrow("Insufficient permissions.");
      await expect(services.collaboration.invite(await member(`v-${role}`, role), "x@pipes.local", "Viewer")).rejects.toThrow("Insufficient permissions.");
    }
    const a1 = await recipient("a1");
    const a2 = await recipient("a2");
    await services.collaboration.acceptInvite(a1, fromOwner.token, verified("a1"));
    await services.collaboration.acceptInvite(a2, fromAdmin.token, verified("a2"));
    expect(await roleIn(a1.userId)).toBe("Admin");
    expect(await roleIn(a2.userId)).toBe("Admin");
  });

  it("refuses at acceptance an Owner invite that is already stored, and grants nothing", async () => {
    const { repos, services, owner, recipient, roleIn } = await setup();
    await repos.invites.add({ workspaceId: owner.workspaceId, email: "x@pipes.local", role: "Owner", token: "tok_owner", invitedBy: owner.userId, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const x = await recipient("x");
    await expect(services.collaboration.acceptInvite(x, "tok_owner", verified("x"))).rejects.toThrow("Invite invalid.");
    expect(await roleIn(x.userId)).toBeUndefined();
  });

  it("refuses at acceptance an invite whose inviter can no longer grant its role", async () => {
    const { repos, services, owner, member, recipient, roleIn } = await setup();
    const admin = await member("admin", "Admin");
    const { token } = await services.collaboration.invite(admin, "y@pipes.local", "Admin");
    await repos.memberships.updateRole(owner.workspaceId, admin.userId, "Editor");
    const y = await recipient("y");
    await expect(services.collaboration.acceptInvite(y, token, verified("y"))).rejects.toThrow("Invite invalid.");
    expect(await roleIn(y.userId)).toBeUndefined();
  });

  it("refuses at acceptance an invite with no recorded inviter", async () => {
    const { services, owner, recipient } = await setup();
    const db = store.readDb();
    db.invites.push({ id: "inv_orphan", workspaceId: owner.workspaceId, email: "z@pipes.local", role: "Editor", token: "tok_orphan", status: "pending", createdAt: "", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    store.writeDb(db);
    await expect(services.collaboration.acceptInvite(await recipient("z"), "tok_orphan", verified("z"))).rejects.toThrow("Invite invalid.");
  });
});

describe("role changes", () => {
  it("never grants Owner, and only Owners and Admins change roles", async () => {
    const { services, owner, member, roleIn } = await setup();
    const editor = await member("editor", "Editor");
    const viewer = await member("viewer", "Viewer");
    await expect(services.collaboration.updateMemberRole(owner, viewer.userId, "Owner")).rejects.toThrow();
    await expect(services.collaboration.updateMemberRole(editor, viewer.userId, "Editor")).rejects.toThrow("Insufficient permissions.");
    await expect(services.collaboration.updateMemberRole(owner, viewer.userId, "Superuser" as Role)).rejects.toThrow("cannot give");
    await services.collaboration.updateMemberRole(await member("admin", "Admin"), viewer.userId, "Admin");
    expect(await roleIn(viewer.userId)).toBe("Admin");
  });
});
