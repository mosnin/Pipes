import { vi } from "vitest";
import { convexTest } from "convex-test";
import type { FunctionReference } from "convex/server";
import schema from "../../convex/schema";
import * as transport from "@/lib/convex/httpClient";
import { createConvexRepositories } from "@/lib/repositories/convex";

const modules = {
  "./_generated/server.js": () => import("../../convex/_generated/server"),
  "./app.ts": () => import("../../convex/app"),
  "./admetos.ts": () => import("../../convex/admetos"),
  "./admetosOutbox.ts": () => import("../../convex/admetosOutbox"),
  "./transfer.ts": () => import("../../convex/transfer"),
  "./documents.ts": () => import("../../convex/documents"),
  "./agentRecords.ts": () => import("../../convex/agentRecords")
};

export async function convexWorld() {
  const t = convexTest({ schema, modules });
  const serverKey = "fake".repeat(10);
  vi.stubEnv("PIPES_CONVEX_SERVER_KEY", serverKey);
  vi.spyOn(transport, "getConvexHttpClient").mockReturnValue({
    query(fn: FunctionReference<"query">, args: object) { return t.query(fn, { ...args, serverKey }); },
    mutation(fn: FunctionReference<"mutation">, args: object) { return t.mutation(fn, { ...args, serverKey }); }
  });
  const repos = createConvexRepositories();
  const owner = await repos.users.provision({ name: "North", email: "north@example.test", externalId: "north" });
  const other = await repos.users.provision({ name: "South", email: "south@example.test", externalId: "south" });
  const { userId, workspaceId } = owner;
  const systemId = await repos.systems.create({ userId, workspaceId, name: "Routing", description: "" });
  const agent = repos.agentBuilder;
  const session = await agent.createSession({ workspaceId, systemId, title: "Test", createdBy: userId });
  const message = await agent.addMessage({ workspaceId, systemId, sessionId: session.id, body: "Review", role: "user" });
  const run = await agent.createRun({ workspaceId, systemId, sessionId: session.id, userMessageId: message.id });
  return { t, repos, owner: { ...owner, plan: "Builder" as const }, other, systemId, session, run, agent, key: { workspaceId, systemId, runId: run.id } };
}

// Explicit opt-in against an isolated, disposable provider.
export async function localProvider() {
  if (process.env.FABRIC1_LOAD !== "local" || process.env.CONVEX_URL !== "http://127.0.0.1:3210")
    throw new Error("Use a disposable loopback Convex server.");
  const repos = createConvexRepositories();
  const create = async () => {
    const externalId = "synthetic-" + crypto.randomUUID();
    return repos.users.provision({ externalId, email: externalId + "@example.test", name: "Load fixture" });
  };
  const user = await create();
  return { repos, owner: { ...user, plan: "Builder" as const }, other: await create() };
}
