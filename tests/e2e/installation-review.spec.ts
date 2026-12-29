import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("reviews deployment settings and exports the bounded report at " + width + "px", async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.addInitScript(() => {
    localStorage.setItem("pipes.intros", "off");
    localStorage.setItem("theme", "dark");
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const loaded = page.waitForResponse((r) => r.url().includes("/api/admin/release?"));
  await page.goto("/admin/release");
  const response = await loaded;
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.request().headers()["x-fabric-workspace"]).toBeTruthy();
  const region = page.getByRole("region", { name: "Deployment checks" });
  await expect(region.getByText("Admetos Accounts")).toBeVisible();
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/install-" + name + "-" + width + ".png" });
  };
  await shot("initial");
  await region.getByRole("radio", { name: "Admetos", exact: true }).click();
  await expect(region.getByText("MCP gateway")).toBeVisible();
  await region.scrollIntoViewIfNeeded();
  await shot("events");
  await region.getByRole("radio", { name: "Optional", exact: true }).click();
  await expect(region.getByText("Neo4j work graph")).toBeVisible();
  const exported = page.waitForEvent("download");
  await region.getByRole("button", { name: "Export checks" }).click();
  const file = await exported;
  const raw = await readFile(await file.path(), "utf8");
  const report = JSON.parse(raw);
  expect(Object.keys(report).sort()).toEqual(["checkedAt", "checks", "installation", "version"]);
  // A total alone would miss swapping a required control for a duplicate.
  // Keep the privacy check on each exported row, including the connection vault.
  expect(report.checks.map((c: { area: string; key: string }) => c.area + "/" + c.key).sort()).toEqual([
    "access/identity", "access/isolation", "access/origin", "access/session", "access/storage",
    "feature/assistant", "feature/audit-signing", "feature/billing", "feature/connections", "feature/graph", "feature/toolkits",
    "organization/events", "organization/gateway", "organization/lifecycle", "organization/scheduler"
  ]);
  for (const item of report.checks) {
    expect(Object.keys(item).sort()).toEqual(["area", "key", "status"]);
    expect(["configured", "incomplete", "missing", "off"]).toContain(item.status);
  }
  expect(raw).not.toMatch(/@|https?:|workspaceId|secret|userId|endpoint|wks_|org_/i);
  expect(await page.getByRole("heading", { name: "Workspace connection" }).count()).toBe(1);
  const counters = page.getByRole("region", {name:"Document recovery"});
  const recovery = (await response.json()).data.storageRecovery;
  await expect(counters).toContainText(recovery.available + " of 4 retries available");
  await expect(counters).toContainText("All workspaces on this server instance");
  await counters.scrollIntoViewIfNeeded();
  for (const [i,key] of ["timeouts","attempts","responses","unavailable","limited","cancelled"].entries()) {
    const row = counters.getByRole("row").nth(i+1).getByRole("cell");
    await expect(row.nth(1)).toHaveText(String(recovery.read[key]));
    await expect(row.nth(2)).toHaveText(String(recovery.write[key]));
  }
  expect(await counters.locator("table").evaluate(el=>el.clientWidth<=el.parentElement!.clientWidth+1)).toBe(true);
  await shot("recovery");
  const claims=page.getByRole("region",{name:"Design search claims"});
  const stats=(await response.json()).data.sweepClaims;
  await expect(claims).toContainText(stats.limits.waitMs/1000+" s window");
  await expect(claims).toContainText("Up to "+stats.limits.perGroup+" calls");
  await claims.scrollIntoViewIfNeeded();
  for(const [i,key] of ["active","waiting","submitted","joined","observed","refresh","limited","expired"].entries()){
    const row=claims.getByRole("row").nth(i+1).getByRole("cell");
    await expect(row.nth(1)).toHaveText(String(stats[key]));
  }
  expect(await claims.locator("table").evaluate(el=>el.clientWidth<=el.parentElement!.clientWidth+1)).toBe(true);
  await shot("claims");
  const refresh = page.waitForResponse((r) => r.url().includes("/api/admin/release?"));
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  expect((await refresh).status()).toBe(200);
  await expect(region).toBeVisible();
  expect(errors).toEqual([]);
});
