import { expect, test } from "@playwright/test";

test("sets a workspace policy, counts calls and clears local measurements", async ({ page, baseURL }) => {
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""), "Uses a disposable local test workspace.");
  test.setTimeout(150000);
  await page.addInitScript(() => { localStorage.setItem("pipes.intros", "off"); localStorage.setItem("theme", "dark"); });
  await page.goto("/monitor?tab=service");
  const recording = page.getByRole("switch", { name: "Measure service calls" });
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(recording).toBeVisible({ timeout: 45000 });
  const screenshot = async (name: string) => {
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/health-" + name + ".png" });
  };
  const resize = async (width: number) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
    await screenshot(String(width));
  };
  if (await recording.isChecked()) {
    await recording.click();
    await save.click();
    await expect(page.getByText("Monitoring stopped.", { exact: false })).toBeVisible();
  }
  await recording.click();
  await expect(page.getByRole("switch", { name: "Share totals with Admetos" })).toBeDisabled();
  await page.getByLabel("P95 latency limit", { exact: true }).click();
  await page.getByRole("menuitemradio").first().click();
  await save.click();
  await expect(page.getByText("Monitoring enabled.", { exact: false })).toBeVisible();
  try {
    const results = await page.evaluate(async () => {
      const workspace = document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
      const headers = { "Content-Type": "application/json", "X-Fabric-Workspace": workspace };
      const invalid = await fetch("/api/cloud", { method: "POST", headers, body: JSON.stringify({ action: "unknown" }) });
      const token = await fetch("/api/settings/tokens", { method: "POST", headers, body: JSON.stringify({
        name: "monitoring fixture", capabilities: ["systems:read"]
      }) }).then((r) => r.json());
      if (!token.ok) return { error: "Use a locally provisioned Builder workspace." };
      try {
        const parent = "00-" + "42".repeat(16) + "-" + "01".repeat(8) + "-01";
        const mcp = await fetch("/api/mcp", {
          method: "POST", headers: { ...headers, traceparent: parent, authorization: "Bearer " + token.data.secret },
          body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_workflows", arguments: {} } })
        });
        const body = await mcp.json();
        return { invalid: invalid.status, ok: mcp.ok && !!body.result && !body.result.isError,
          trace: mcp.headers.get("traceparent")?.split("-")[1] === parent.split("-")[1] };
      } finally {
        await fetch("/api/settings/tokens/" + encodeURIComponent(token.data.id) + "/revoke", { method: "POST", headers });
      }
    });
    expect(results).toMatchObject({ invalid: 400, ok: true, trace: true });
    await expect.poll(async () => page.evaluate(async () => {
      const workspace = document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
      const response = await fetch("/api/cloud/metrics", { headers: { "X-Fabric-Workspace": workspace } });
      const data = (await response.json()).data;
      return [data.current, ...data.closed].reduce((a, r) => ({ mcp: a.mcp + (r?.mcp ?? 0), invalid: a.invalid + (r?.invalid ?? 0) }), { mcp: 0, invalid: 0 });
    }), { timeout: 15000 }).toEqual({ mcp: 1, invalid: 1 });
    await page.reload();
    await expect(page.getByRole("table", { name: "Service intervals" })).toBeVisible({ timeout: 25000 });
    await resize(1440);
    await resize(390);
  } finally {
    await recording.click();
    await save.click();
    await expect(page.getByText("Monitoring stopped.", { exact: false })).toBeVisible();
    await expect(page.getByRole("table", { name: "Service intervals" })).toHaveCount(0);
  }
});
