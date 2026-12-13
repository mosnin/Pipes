import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import type { AppContext } from "@/lib/repositories/contracts";
import { createRunService } from "@/domain/runs/service";
import { buildEnvelope } from "@/lib/admetos/events-contract";
import { systemEnvelope } from "@/lib/admetos/events";
import { LINKED_SUBJECT, RULE_IDS, runConformance } from "../support/admetos-conformance/index.js";
import { admetosAgent, correctionRepos, finishedRun, person, refundFlow } from "../support/run-corrections";

// Pipes' own vendored copy of the Admetos conformance kit (scripts/vendor-admetos-conformance.mjs),
// run against the manifest and the tools/list /api/mcp really answers.

const KIT = path.join(process.cwd(), "tests/support/admetos-conformance/index.js");
const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/admetos-app.json"), "utf8"));

const context = vi.fn();
vi.mock("@/lib/protocol/auth", () => ({ getProtocolContext: () => context() }));

async function toolsList(actor: "user" | "agent") {
  const repositories = createMockRepositories();
  const user = await repositories.users.provision({ externalId: "mock|conformance", email: "conformance@pipes.local", name: "Conformance" });
  const ctx: AppContext = actor === "user" ? user : { ...user, actorType: "agent", actorId: "tok_conformance", capabilities: [...AGENT_CAPABILITIES] };
  context.mockResolvedValue({ ctx, services: createBoundedServices(repositories), repositories });
  const { POST } = await import("@/app/api/mcp/route");
  const res = await POST(new Request("https://pipes.admetos.org/api/mcp", { method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
  return (await res.json()).result.tools as unknown[];
}

describe("the Admetos conformance kit", () => {
  it("is the build its header names", () => {
    const text = fs.readFileSync(KIT, "utf8");
    const header = text.match(/^(?:\/\/.*\n)+/)![0];
    expect(header).toMatch(/commit: [0-9a-f]{40}/);
    const hash = /content-sha256: ([0-9a-f]{64})/.exec(header)?.[1];
    const body = text.slice(text.indexOf("\n", text.indexOf("content-sha256:")) + 1);
    expect(createHash("sha256").update(body).digest("hex")).toBe(hash);
    expect(typeof runConformance).toBe("function");
  });

  it("passes the manifest and policy rules", async () => {
    // Agents and people get the same catalog; a person sees every tool, a token only those its capabilities allow.
    const { results } = await runConformance({ manifest, mcpTools: async () => toolsList("user"), spendingTools: [] });
    const rules = ["manifest.valid", "policy.tools-declared", "policy.irreversible-declared", "policy.spend-declared", "policy.environment-declared", "policy.declarations-match-tools"];
    for (const id of rules) expect(RULE_IDS).toContain(id);
    const ran = results.filter((r) => rules.includes(r.id));
    expect(ran.map((r) => r.id).sort()).toEqual([...rules].sort());
    for (const r of ran) expect({ id: r.id, ok: r.ok, detail: r.detail }).toEqual({ id: r.id, ok: true, detail: undefined });
    expect((await toolsList("agent")).length).toBe((await toolsList("user")).length);
  });

  it("passes the claim, object event and linked grader rules over a run a person really marked wrong", async () => {
    const { repos, events } = correctionRepos(refundFlow);
    const runs = createRunService(repos);
    const run = await finishedRun(admetosAgent, runs);
    await runs.markWrong(person, run.id);
    const ORG = "org_conformance1";
    const claims = await Promise.all(events.map((e) => buildEnvelope(e, ORG, "wks")));
    const system = await systemEnvelope("system.created", { id: "sys", workspaceId: "wks", name: "Refunds" }, { orgOf: async () => ORG });
    // A person whose account is linked to Admetos grades as their Admetos subject (ADR 0061).
    const linkedPersonClaimEvents = async (subject: string) => {
      const linked = correctionRepos(refundFlow, { [person.userId]: subject });
      const linkedRuns = createRunService(linked.repos);
      await linkedRuns.markWrong(person, (await finishedRun(admetosAgent, linkedRuns)).id);
      return Promise.all(linked.events.map((e) => buildEnvelope(e, ORG, "wks")));
    };
    const { results } = await runConformance({ manifest, claimEvents: async () => claims, objectEvents: async () => [system!, ...claims], linkedPersonClaimEvents });
    const rules = ["claims.events-valid", "objects.events-name-their-record", "claims.linked-person-graded-by-subject"];
    expect(LINKED_SUBJECT).toMatch(/^usr_/);
    const ran = results.filter((r) => rules.includes(r.id));
    expect(ran.map((r) => r.id).sort()).toEqual([...rules].sort());
    for (const r of ran) expect({ id: r.id, ok: r.ok, detail: r.detail }).toEqual({ id: r.id, ok: true, detail: undefined });
  });
});
