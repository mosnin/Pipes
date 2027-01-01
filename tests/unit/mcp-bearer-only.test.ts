import { beforeEach, describe, expect, it, vi } from "vitest";
import { readBearer } from "@/lib/protocol/bearer";
import { getProtocolContext } from "@/lib/protocol/auth";
import { POST } from "@/app/api/mcp/route";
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

  const invalid = [
    "", "Basic dXNlcjpwYXNz", "Token pat_123", "Bearer ", "Bearer\tvalue",
    "Bearer a b", "Bearer a, Bearer b", "Bearer a=extra"
  ];
  const refused: Record<string, string>[] = [{}, ...invalid.map(authorization => ({ authorization }))];
  it.each(refused)("refuses %j beside a session cookie", async (headers) => {
    await signedIn();
    const res = await POST(call(headers));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("oauth-protected-resource");
    await expect(getProtocolContext(call(headers), "mcp")).rejects.toMatchObject({ status: 401 });
    expect(serverApp).not.toHaveBeenCalled();
  });

  it("opens a browser context for REST only in the absence of explicit credentials", async () => {
    await signedIn();
    const request = (headers: HeadersInit) => new Request("https://pipes.local/api/protocol/systems", { headers });
    for (const authorization of invalid) {
      await expect(getProtocolContext(request({ authorization }))).rejects.toMatchObject({ status: 401 });
    }
    expect(serverApp).not.toHaveBeenCalled();
    await getProtocolContext(request({ cookie: "session=signed-in" }));
    expect(serverApp).toHaveBeenCalledTimes(1);
  });

  it("allows the RFC 6750 alphabet, case-insensitive scheme and space separator", () => {
    for (const prefix of ["Bearer ", "bEaReR   "]) {
      const value = "aZ09._~-+/==";
      expect(readBearer(call({ authorization: prefix + value }))).toBe(value);
    }
  });
});
