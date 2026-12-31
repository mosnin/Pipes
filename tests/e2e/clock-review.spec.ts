import { test, expect } from "@playwright/test";
import connection from "../../connectors/mlflow/examples/connection-cases.json";
import { readFile, writeFile } from "node:fs/promises";

for (const width of [1440, 1024, 390, 320]) test("replays two clocks and connects heat to the worker pool at " + width, async ({ page }) => {
  test.setTimeout(185000);
  await page.setViewportSize({ width, height: width > 500 ? 924 : 844 });
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  page.on("request", req => { if (new URL(req.url()).pathname.startsWith("/api/")) failures.push("API"); });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const url = process.env.FABRIC1_PREVIEW ?? "/preview";
  await page.goto(url + "#/studio?example=compute&view=library&clock=radiator");
  const studio = page.locator(".studio");
  await expect(studio).toHaveAttribute("data-ready", "true", { timeout: 60000 });
  const button = (name: string) => studio.getByRole("button", { name, exact: true });
  const panel = studio.locator(".clock-review");
  const target = button("Insert checked system");
  const check = async (key: string, focus: string) => {
    await studio.locator(focus).first().evaluate(el => el.scrollIntoView({ block: el.matches(".clock-effects") ? "start" : "center" }));
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(r => requestAnimationFrame(r)); });
    if (process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/clock-" + key + "-" + width + ".png", animations: "disabled" });
    expect(await studio.evaluate(el => el.scrollTop)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    expect(await studio.locator(".clock-review,.clock-pair,.clock-study,.clock-layout,.clock-plot,.clock-grid,.clock-table,.clock-layout .st-list,.clock-key,.clock-effects .st-menu")
      .evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth + 2).map(n => n.className))).toEqual([]);
    expect(await studio.locator(".clock-pair > span:last-child").evaluateAll(nodes =>
      nodes.filter(n => n.clientHeight > parseFloat(getComputedStyle(n).lineHeight) + 1).length)).toBe(0);
    expect(failures).toEqual([]);
  };
  await expect(panel).toContainText("1 hour = 3600 s");
  await expect(panel).toContainText("240 combined steps");
  await check("setup", ".clock-grid");
  const power = button("pool.heat to load");
  const feedback = button("rise to pool.rise");
  await power.click();
  await feedback.click();
  await button("Check conversion").click();
  await expect(target).toBeVisible({ timeout: 65000 });
  const impact = panel.getByRole("table", { name: "Impact of the selected signals" });
  await expect(impact).toContainText("25,200");
  await expect(impact).toContainText("22,570");
  await check("results", ".clock-plot");
  const box = await panel.locator(".clock-plot").boundingBox();
  if (width > 1024) expect(box!.width).toBeGreaterThan(620);
  await expect(panel.locator(".clock-legend")).toContainText("22,570");
  const cursor = panel.getByRole("slider", { name: "Inspect aligned sample" });
  await cursor.press("Home");
  await expect(cursor).toHaveValue("0");
  await cursor.press("ArrowRight");
  await expect(cursor).toHaveValue("1");
  await cursor.press("End");
  await check("table", ".clock-table");
  const effects = panel.locator(".clock-effects");
  await expect(effects).toContainText("Combinations4");
  await expect(effects).toContainText("Runs8");
  await expect(effects.getByRole("table")).toContainText("22,570");
  await check("choices", ".clock-effects");
  await button("Shares").click();
  await expect(effects.getByRole("table")).toContainText("1,314");
  await button("Interactions").click();
  await expect(effects.getByRole("table")).toContainText("2,629");
  await check("pair", ".clock-subsets");
  const [ledger] = await Promise.all([page.waitForEvent("download"), button("MLflow metrics").click()]);
  const metrics = await readFile(await ledger.path(), "utf8");
  expect(JSON.parse(metrics)).toEqual(connection);
  if (process.env.FABRIC1_SCREENSHOTS)
    await writeFile(process.env.FABRIC1_SCREENSHOTS + "/clock-" + width + "-tracking.json", metrics);
  await panel.locator("summary").filter({ hasText:"Case results" }).click();
  await check("proof", ".clock-review details");
  for (const [action, id] of [["Converted JSON", "model"], ["Review JSON", "review"]]) {
    const [file] = await Promise.all([page.waitForEvent("download"), button(action).click()]);
    const body = await readFile(await file.path(), "utf8");
    const result = JSON.parse(body);
    if (id === "model") expect(result.time).toMatchObject({ unit: "s", dt: 90, stop: 7200 });
    else {
      expect(result.explanation).toMatchObject({ ok: true, sets: 4, refined: true, held: 0, orders: 2, tested: 8 });
      expect(result.installation).toMatchObject({ signals: 2, grid: { host: 2, component: 3, dt: 30 } });
      expect(result.expected).toBe("fct_a0070d661571faa8431eeed84f462c062f873040582210d9c66325d64ee94665");
    }
    if (process.env.FABRIC1_SCREENSHOTS)
      await writeFile(process.env.FABRIC1_SCREENSHOTS + "/clock-" + width + "-" + id + ".json", body);
  }
  await feedback.click();
  await expect(target).toHaveCount(0);
  await feedback.click();
  await button("Check conversion").click();
  await expect(target).toBeVisible({ timeout: 60000 });
  await target.click();
  await expect(panel).toHaveCount(0);
  await expect(studio).toContainText("Inserted rack");
  await expect(studio.locator(".st-foot")).toContainText("Δt 30");
  await check("joined", ".st-head");
  await button("Undo").click();
  await expect(studio.locator(".st-foot")).toContainText("Δt 60");
  await button("Redo").click();
  await expect(studio.locator(".st-foot")).toContainText("Δt 30");
  expect(failures).toEqual([]);
});
