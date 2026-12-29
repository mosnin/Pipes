import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "parallel" });

for (const width of [1440, 390]) test("keeps a draft available when the next view cannot load at " + width, async ({ page }) => {
  test.setTimeout(130000);
  const other: string[] = [];
  const visits: string[] = [];
  await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const url = process.env.FABRIC1_PREVIEW ?? "/preview";
  page.on("request", r => {
    const path = new URL(r.url()).pathname;
    if (r.resourceType() === "document") visits.push(path);
    if (r.method() !== "GET" || path.startsWith("/api/")) other.push(path);
  });
  const studio = page.locator(".studio[data-ready=true]");
  const click = (name: string) => studio.getByRole("button", { name, exact: true }).click();
  await page.goto(url + "#/studio", { waitUntil: "domcontentloaded", timeout: 60000 });
  await studio.waitFor({ timeout: 45000 });
  await click("Add part");
  const form = studio.locator(".st-form-side");
  await form.getByLabel("Name", { exact: true }).fill("Last unsaved reading");
  await form.getByLabel("Value", { exact: true }).fill("31");
  await click("Create part");
  await expect(studio).toContainText("Added Last unsaved reading");
  await click("Source");
  const full = await studio.getByLabel("System JSON", { exact: true }).inputValue();
  const source = JSON.parse(full);
  expect(full).toContain("Last unsaved reading");
  await click("Map");
  const dropped: string[] = [];
  const js = /\/_next\/static\/chunks\/[^/]+\.js(?:\?.*)?$/;
  await page.route(js, route => {
    dropped.push(new URL(route.request().url()).pathname);
    return route.abort("failed");
  });
  await click("Structure");
  const warning = studio.getByRole("alert").filter({ hasText: "Couldn’t open this view" });
  await expect(warning).toBeVisible();
  expect(dropped.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
    path: process.env.FABRIC1_SCREENSHOTS + "/view-recovery-" + width + ".png", animations: "disabled"
  });
  await page.unroute(js);
  const [download] = await Promise.all([page.waitForEvent("download"), click("Download model")]);
  expect(download.suggestedFilename()).toBe(source.root + ".json");
  expect(JSON.parse(await readFile(await download.path(), "utf8"))).toEqual(source);
  await click("Back to map");
  await expect(warning).toHaveCount(0);
  await click("Source");
  await expect(studio.getByLabel("System JSON", { exact: true })).toHaveValue(full);
  await click("Save version");
  await expect(studio).toContainText("sample library");
  expect(visits).toHaveLength(1);
  expect(other).toEqual([]);
});
