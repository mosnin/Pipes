import { expect, test } from "@playwright/test";
import catalog from "../../integrations/fabric1/catalog.json";

test("discovers the reviewed catalog and calls all four families with one revocable read grant", async ({ page, baseURL }) => {
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""),
    "A disposable signed loopback workspace is required.");
  test.setTimeout(110000);
  await page.goto("/settings/tokens");
  await page.locator("[data-fabric-workspace]").first().waitFor();
  const allow = ["list_skills", "get_skill", "get_product_map", "list_models", "simulate_assembly"];
  // No grant, workspace content or user-supplied text should enter a test log.
  const results = await page.evaluate(async (allow) => {
    const workspace = document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
    const headers = { "Content-Type": "application/json", "X-Fabric-Workspace": workspace };
    const create = await fetch("/api/settings/tokens", {
      method: "POST", headers, body: JSON.stringify({
        name: "Read discovery case", capabilities: ["systems:read"], mcpTools: allow, expiresInDays: 1
      })
    });
    if (!create.ok) throw new Error("Could not create the test grant.");
    const { data } = await create.json();
    const trace = "00-02468ace02468ace02468ace02468ace-1234567890abcdef-01";
    const message = (id: number, method: string, params = {}) => ({ id, method, params, jsonrpc: "2.0" });
    const tool = (id: number, name: string, args = {}) => message(id, "tools/call", { name, arguments: args });
    const request = (body: object, path = "", grant = true) => fetch("/api/mcp" + path, {
      method: "POST", headers: { ...headers, traceparent: trace, ...(grant ? { Authorization: "Bearer " + data.secret } : {}) },
      body: JSON.stringify(body)
    });
    const list = message(1, "tools/list");
    let observation;
    try {
      const browser = await request(list, "", false);
      const first = await request(list);
      const narrow = await request(list, "?profile=guide");
      const calls = await request([
        tool(2, "get_skill", { name: "choose-readings" }),
        tool(3, "list_models"),
        tool(4, "get_product_map", { area: "projects" }),
        tool(5, "simulate_assembly", { source: "sorter", watch: { show: "targets" } }),
        tool(6, "save_assembly", { source: "sorter" }),
        list
      ]);
      if (!first.ok || !narrow.ok || !calls.ok) throw new Error("Could not run the scoped catalog check.");
      const [skill, models, map, watch, denied, last] = await calls.json();
      const descriptors = (await first.json()).result.tools;
      observation = {
        browser: browser.status, trace: first.headers.get("traceparent"), noStore: first.headers.get("cache-control"),
        descriptors, guide: (await narrow.json()).result.tools,
        same: JSON.stringify(last.result.tools) === JSON.stringify(descriptors),
        skill: skill.result?.structuredContent?.name === "choose-readings",
        models: Array.isArray(models.result?.structuredContent?.models),
        map: map.result?.structuredContent?.area === "projects",
        sorter: watch.result?.structuredContent?.items?.[0]?.id === "clear",
        denied: denied.result?.isError === true
      };
    } finally {
      const revoke = await fetch("/api/settings/tokens/" + encodeURIComponent(data.id) + "/revoke", {
        method: "POST", headers, body: "{}"
      });
      if (!revoke.ok) throw new Error("Could not revoke the test grant.");
    }
    return { ...observation, revoked: (await request(list)).status };
  }, allow);
  expect(results).toMatchObject({
    browser: 401, revoked: 401, noStore: "no-store", same: true, denied: true,
    skill: true, models: true, map: true, sorter: true
  });
  expect(results.trace).toMatch(/^00-02468ace02468ace02468ace02468ace-[0-9a-f]{16}-01$/);
  expect(results.descriptors).toEqual(catalog.descriptors.filter(tool => allow.includes(tool.name)));
  expect(results.guide).toEqual(catalog.descriptors.filter(tool => catalog.profiles.guide.includes(tool.name)));
});
