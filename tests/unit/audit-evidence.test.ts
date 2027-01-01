// @vitest-environment node
import { generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { compactVerify } from "jose";
import { convexWorld } from "../support/convex-world";
import * as server from "@/lib/composition/server";
import { auditCsv, csvField } from "@/lib/audit/csv";
import { auditSigner } from "@/lib/audit/signing";
import { createEvidence, signingInfo } from "@/lib/audit/evidence";
import { GET, POST } from "@/app/api/settings/audit/evidence/route";
import type { AuditRecord } from "@/lib/repositories/contracts";
import { configuration } from "@/lib/admin/configuration";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const keys = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const secret = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const pem = publicKey.export({ format: "pem", type: "spki" }).toString();
  vi.stubEnv("FABRIC_AUDIT_SIGNING_KEY", secret.replaceAll("\n", "\\n"));
  return { pem, publicKey };
};
const entry = (id: string): AuditRecord => ({
  id, createdAt: "2026-01-01T11:00:00.000Z", actorType: "user", actorId: "private-person",
  targetType: "agent_token", targetId: "private-target", outcome: "success", action: "token.review",
  systemId: "private-workflow", metadata: JSON.stringify({ revision: 3, before: "paused", after: "paused",
    capabilities: ["systems:read", "private-example"], raw: "private-note" })
});

it("only signs with a configured Ed25519 key and an active human administrator", async () => {
  const { owner, repos } = await convexWorld();
  vi.stubEnv("FABRIC_AUDIT_SIGNING_KEY", "bad");
  expect(signingInfo(owner)).toEqual({ available: false });
  await expect(createEvidence(owner, repos, {})).rejects.toMatchObject({ status: 503 });
  keys();
  const unrelated = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  expect(auditSigner(unrelated.export({ format: "pem", type: "pkcs8" }).toString())).toBeNull();
  expect(JSON.stringify(configuration(process.env))).not.toContain("BEGIN PRIVATE KEY");
  expect(() => signingInfo({ ...owner, role: "Editor" })).toThrow();
  await expect(createEvidence({ ...owner, actorType: "agent" }, repos, {})).rejects.toThrow();
  await expect(createEvidence({ ...owner, systemScope: "a" }, repos, {})).rejects.toThrow();
  await expect(createEvidence(owner, repos, { cursor: "anything" })).rejects.toThrow();
  await expect(createEvidence(owner, repos, { since: "2026-02-01", until: "2026-01-01" })).rejects.toThrow();
  await expect(createEvidence(owner, repos, { since: "not a date" })).rejects.toThrow();
});

it("keeps reading after a sparse page, preserves grant decisions, and verifies offline", async () => {
  const { pem, publicKey } = keys();
  const { owner, repos } = await convexWorld();
  const page = vi.spyOn(repos.audits, "page")
    .mockResolvedValueOnce({ items: [], nextCursor: "empty" })
    .mockResolvedValueOnce({ items: [entry("event-1")], nextCursor: "last" })
    .mockResolvedValueOnce({ items: [entry("event-2")], nextCursor: null });
  const result = await createEvidence(owner, repos, { actionPrefix: "token.", actorId: "private-person", systemId: "private-workflow" });
  expect(result.count).toBe(2);
  expect(page.mock.calls.map((p) => p[1]?.cursor)).toEqual([null, "empty", "last"]);
  expect(new Set(page.mock.calls.map((p) => p[1]?.until)).size).toBe(1);
  const { payload } = await compactVerify(result.document, publicKey);
  const output = new TextDecoder().decode(payload);
  expect(output).not.toMatch(/private-|metadata|PRIVATE KEY/);
  const body = JSON.parse(output);
  expect(body.events[0]).toMatchObject({ id: "event-1", before: "paused", after: "paused", revision: 3, capabilities: ["systems:read"] });
  expect(body.events[0].actor).toBe(body.filters.actor);
  expect(body.events[1].target).toBe(body.events[0].target);
  expect(body.events[1].workflow).toBe(body.filters.workflow);
  const dir = mkdtempSync(join(tmpdir(), "evidence-"));
  const verify = (workspace: string, dest?: string) => spawnSync(process.execPath,
    [resolve("public/verify-audit.mjs"), "record.jws", "key.pem", workspace, ...(dest ? [dest] : [])], { cwd: dir, encoding: "utf8" });
  try {
    writeFileSync(join(dir, "record.jws"), result.document);
    writeFileSync(join(dir, "key.pem"), pem);
    const good = verify(owner.workspaceId, "events.json");
    expect(good.status, good.stderr).toBe(0);
    expect(JSON.parse(good.stdout)).toMatchObject({ verified: true, count: 2, request: result.request });
    expect(JSON.parse(readFileSync(join(dir, "events.json"), "utf8"))).toEqual(body);
    expect(verify(owner.workspaceId, "events.json").status).toBe(1);
    expect(verify("other-workspace").status).toBe(1);
    writeFileSync(join(dir, "key.pem"), keys().pem);
    expect(verify(owner.workspaceId).status).toBe(1);
    writeFileSync(join(dir, "key.pem"), pem);
    const [head,,sig] = result.document.split(".");
    writeFileSync(join(dir, "record.jws"), [head, Buffer.from(JSON.stringify({ ...body, events: [...body.events].reverse() })).toString("base64url"), sig].join("."));
    expect(verify(owner.workspaceId).status).toBe(1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  expect(await repos.audits.list(owner.workspaceId, { actionPrefix: "audit.export" })).toMatchObject([{ targetId: result.request, outcome: "success" }]);
});

it("refuses duplicate events, cycling cursors, excessive ranges and membership loss", async () => {
  keys();
  const { owner, repos } = await convexWorld();
  const read = () => createEvidence(owner, repos, {});
  const page = vi.spyOn(repos.audits, "page");
  page.mockResolvedValueOnce({ items: [entry("a"), entry("a")], nextCursor: null });
  await expect(read()).rejects.toMatchObject({ status: 409 });
  page.mockResolvedValue({ items: [], nextCursor: "again" });
  await expect(read()).rejects.toMatchObject({ status: 409 });
  page.mockResolvedValueOnce({ items: Array.from({ length: 10001 }, (_, i) => entry(String(i))), nextCursor: null });
  await expect(read()).rejects.toMatchObject({ status: 422 });
  page.mockResolvedValueOnce({ items: [entry("last")], nextCursor: null });
  const auth = vi.spyOn(repos.memberships, "authority");
  const actual = await repos.memberships.authority(owner.workspaceId, "Admin", owner.userId);
  auth.mockResolvedValueOnce(actual).mockResolvedValueOnce(null);
  await expect(read()).rejects.toThrow();
  const receipts = await repos.audits.list(owner.workspaceId, { actionPrefix: "audit.export" });
  expect(receipts).toHaveLength(4);
  expect(receipts.every((r) => r.outcome === "failure")).toBe(true);
});

it("uses the signed-in workspace and leaves other activity and raw metadata behind", async () => {
  const { pem, publicKey } = keys();
  const { owner, other, repos } = await convexWorld();
  vi.spyOn(server, "getServerApp").mockResolvedValue({ ctx: owner, repositories: repos } as Awaited<ReturnType<typeof server.getServerApp>>);
  const add = (workspaceId: string) => repos.audits.add({
    workspaceId, actorType: "user", actorId: "example", action: "protocol.read", targetType: "workflow",
    outcome: "success", metadata: JSON.stringify({ transport: "mcp", untrusted: "test field" })
  });
  await add(owner.workspaceId);
  await add(other.workspaceId);
  expect(await (await GET()).json()).toMatchObject({ available: true, publicKey: pem, workspaceId: owner.workspaceId });
  const post = (body: object) => POST(new Request("https://fabric1.si/api/settings/audit/evidence", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  }));
  expect((await post({ workspaceId: other.workspaceId })).status).toBe(400);
  const response = await post({ transport: "mcp" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const { payload } = await compactVerify(await response.text(), publicKey);
  const data = new TextDecoder().decode(payload);
  expect(data).not.toContain("test field");
  expect(JSON.parse(data)).toMatchObject({ count: 1, events: [{ transport: "mcp", action: "protocol.read" }] });
  vi.spyOn(repos.rateLimits, "consume").mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 2 });
  expect((await post({})).status).toBe(429);
});

it("preserves CSV cell boundaries and treats spreadsheet input as text", () => {
  expect(csvField('notes, "quoted"')).toBe('"notes, ""quoted"""');
  expect(csvField("first\nsecond")).toBe('"first\nsecond"');
  for (const s of ["+1", "-2", "  =3", "@value", "\t4", "\r5", "＝6"]) expect(csvField(s).charAt(1)).toBe("'");
  expect(auditCsv([{ ...entry("e"), metadata: '"quoted",literal' }])).toContain('"""quoted"",literal"');
});
