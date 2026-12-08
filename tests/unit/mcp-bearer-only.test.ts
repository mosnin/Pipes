import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";

// /api/mcp takes its caller from the Authorization bearer alone: a signed-in person's session
// cookie never answers for it, whatever else the request carries.

const serverApp = vi.fn();
vi.mock("@/lib/composition/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/composition/server")>()), getServerApp: () => serverApp() }));

async function signedIn() {
  const repos = createMockRepositories();
  const ctx = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  serverApp.mockResolvedValue({ ctx, services: createBoundedServices(repos), repositories: repos });
}

const call = (headers: Record<string, string>) =>
  new Request("https://pipes.admetos.org/api/mcp", { method: "POST", headers: { "content-type": "application/json", cookie: "session=signed-in", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });

describe("/api/mcp is bearer only", () => {
  beforeEach(() => serverApp.mockReset());

  it.each([[{}], [{ authorization: "Basic dXNlcjpwYXNz" }], [{ authorization: "Token pat_123" }], [{ authorization: "Bearer " }]])("refuses %j beside a session cookie", async (headers) => {
    await signedIn();
    const { POST } = await import("@/app/api/mcp/route");
    const res = await POST(call(headers));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("oauth-protected-resource");
    expect(serverApp).not.toHaveBeenCalled();
  });
});
