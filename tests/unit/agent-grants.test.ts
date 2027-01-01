// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { afterDays, grantStatus, issuerMatches, reviewDue } from "@/domain/permissions/grants";
import { createBoundedServices } from "@/domain/services/bounded";
import { hashAgentToken } from "@/lib/protocol/tokens";
import { getProtocolContext } from "@/lib/protocol/auth";
import { createMockRepositories } from "@/lib/repositories/mock";
import { convexWorld } from "../support/convex-world";
import { PATCH } from "@/app/api/settings/tokens/[tokenId]/route";
import * as server from "@/lib/composition/server";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("supports dated legacy grants and refuses unknown or superseded membership lifetimes", () => {
  const member = { id: "m2", createdAt: "2026-12-26T17:00:00.000Z" };
  expect(issuerMatches({ createdAt: member.createdAt }, member)).toBe(true);
  expect(issuerMatches({ createdAt: "" }, member)).toBe(false);
  expect(issuerMatches({ createdAt: "2025-10-01T17:00:00.000Z" }, member)).toBe(false);
  expect(issuerMatches({ createdAt: member.createdAt, membershipId: "m1" }, member)).toBe(false);
  expect(issuerMatches({ createdAt: member.createdAt, membershipId: "m2" }, undefined)).toBe(false);
});

it("fails closed at the exact deadline and keeps the review date independent", () => {
  const t = Date.now();
  const expiry = new Date(t).toISOString();
  expect(grantStatus({}, t)).toBe("active");
  expect(grantStatus({ expiresAt: "invalid" }, t)).toBe("expired");
  expect(grantStatus({ expiresAt: expiry }, t - 1)).toBe("active");
  expect(grantStatus({ expiresAt: expiry, pausedAt: expiry }, t)).toBe("expired");
  expect(grantStatus({ revokedAt: expiry, expiresAt: expiry }, t)).toBe("revoked");
  expect(grantStatus({ reviewDueAt: expiry }, t)).toBe("active");
  expect(reviewDue({ reviewDueAt: expiry }, t)).toBe(true);
  expect(reviewDue({ reviewDueAt: afterDays(t, 7) }, t)).toBe(false);
});

it("checks local tokens again on REST and MCP under pause, expiration and revocation", async () => {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const ctx = await repos.users.provision({ externalId: "mock|owner", name: "Owner", email: "operator@example.test" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const owner = { ...ctx, plan: "Builder" as const };
  const protocol = services.protocol;
  const opts = { name: "Read plans", capabilities: ["systems:read" as const] };
  await expect(protocol.createToken(owner, { ...opts, expiresInDays: -1 })).rejects.toThrow(/expiration/);
  const created = await protocol.createToken(owner, { ...opts, expiresInDays: 1 });
  const { id, secret } = created;
  const check = (path = "mcp") => getProtocolContext(new Request("https://fabric1.si/api/" + path,
    { headers: { authorization: "Bearer " + created.secret } }));
  expect((await check()).ctx.actorId).toBe(id);
  vi.spyOn(server, "getServerApp").mockResolvedValue({ ctx: owner, services, repositories: repos } as Awaited<ReturnType<typeof server.getServerApp>>);
  const update = (body: object) => PATCH(new Request("https://fabric1.si/api/settings/tokens/" + id, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  }), { params: Promise.resolve({ tokenId: id }) });
  const pause = { action: "pause", revision: 0 };
  expect((await update({ ...pause, userId: "other" })).status).toBe(400);
  expect((await update({ action: "review", revision: 0, days: 2 })).status).toBe(400);
  expect((await update(pause)).status).toBe(200);
  await expect(check()).rejects.toMatchObject({ code: "AUTH_INVALID" });
  await expect(check("protocol/systems")).rejects.toMatchObject({ code: "AUTH_INVALID" });
  expect(await repos.agentTokens.authenticate(hashAgentToken(secret))).toBeNull();
  expect((await update({ action: "resume", revision: 0 })).status).toBe(409);
  expect((await update({ action: "resume", revision: 1 })).status).toBe(200);
  expect((await check()).ctx.actorId).toBe(id);
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(created.expiresAt!));
  await expect(check()).rejects.toMatchObject({ code: "AUTH_INVALID" });
  expect(await repos.agentTokens.authenticate(hashAgentToken(secret))).toBeNull();
  clock.mockRestore();
  await protocol.revokeToken(owner, id);
  await expect(check()).rejects.toMatchObject({ code: "AUTH_INVALID" });
});

it("keeps reviews and suspensions atomic, scoped and attributed to a person", async () => {
  const { repos, owner, other } = await convexWorld();
  const service = createBoundedServices(repos).protocol;
  const { id, secret } = await service.createToken(owner, { name: "Study", capabilities: ["runs:write"], expiresInDays: 30 });
  const pause = { action: "pause" as const, revision: 0 };
  const review = { action: "review" as const, revision: 1, days: 7 as const };
  await expect(service.changeGrant(other, id, pause)).rejects.toThrow();
  await expect(service.changeGrant({ ...owner, role: "Editor" }, id, pause)).rejects.toThrow();
  await expect(service.changeGrant({ ...owner, actorType: "agent" }, id, pause)).rejects.toThrow();
  const request = { tokenId: id, userId: owner.userId, workspaceId: owner.workspaceId, change: pause };
  expect(await repos.agentTokens.change({ ...request, userId: other.userId })).toBe("unavailable");
  const outcomes = await Promise.all([repos.agentTokens.change(request), repos.agentTokens.change(request)]);
  expect(outcomes.sort()).toEqual(["changed", "conflict"]);
  expect(await repos.agentTokens.authenticate(hashAgentToken(secret))).toBeNull();
  await service.changeGrant(owner, id, review);
  const token = (await service.listTokens(owner)).find((t) => t.id === id)!;
  expect(token).toMatchObject({ reviewedBy: owner.userId, revision: 2 });
  expect(token.reviewDueAt).toBe(afterDays(Date.parse(token.reviewedAt!), 7));
  expect(grantStatus(token, Date.now())).toBe("paused");
  await expect(service.changeGrant(owner, id, { action: "resume", revision: 1 })).rejects.toMatchObject({ status: 409 });
  await service.changeGrant(owner, id, { action: "resume", revision: 2 });
  expect(await repos.agentTokens.authenticate(hashAgentToken(secret))).toMatchObject({ id });
  await service.revokeToken(owner, id);
  await service.revokeToken(owner, id);
  await expect(service.changeGrant(owner, id, { action: "resume", revision: 4 })).rejects.toThrow();
  const audits = (await service.listAudits(owner, { actionPrefix: "token." })).filter((a) => a.targetId === id);
  expect(audits.map((a) => a.action).sort()).toEqual(["token.create", "token.pause", "token.resume", "token.review", "token.revoke"]);
  expect(JSON.stringify([token, audits])).not.toContain(secret);
  expect(JSON.stringify([token, audits])).not.toContain("tokenHash");
});

it("binds the token to the original membership and checks the current role without reading every user", async () => {
  const { repos, owner, other } = await convexWorld();
  await repos.memberships.add(owner.workspaceId, other.userId, "Admin");
  const service = createBoundedServices(repos).protocol;
  const member = { ...owner, role: "Admin" as const, userId: other.userId, actorId: other.userId };
  const { id, secret } = await service.createToken(member, { name: "Copy", capabilities: ["systems:read"] });
  const list = vi.spyOn(repos.memberships, "list");
  const authorize = () => repos.agentTokens.authenticate(hashAgentToken(secret));
  expect(await authorize()).toMatchObject({ id, role: "Admin" });
  await repos.memberships.updateRole(owner.workspaceId, other.userId, "Viewer");
  expect(await authorize()).toMatchObject({ id, role: "Viewer" });
  await repos.memberships.remove(owner.workspaceId, other.userId);
  expect(await authorize()).toBeNull();
  await repos.memberships.add(owner.workspaceId, other.userId, "Admin");
  expect(await authorize()).toBeNull();
  expect(list).not.toHaveBeenCalled();
  const current = (await service.listTokens(owner)).find((t) => t.id === id)!;
  expect(grantStatus(current, Date.now())).toBe("inactive");
  await expect(service.changeGrant(owner, id, { action: "review", revision: 0, days: 7 })).rejects.toThrow();
  await service.revokeToken(owner, id);
});
