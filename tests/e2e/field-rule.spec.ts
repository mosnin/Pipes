import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("tests a typed rule before and after publishing at " + width + "px", async ({ page }) => {
  test.setTimeout(100000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/rule-" + name + "-" + width + ".png" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/systems?new=1&example=rule");
  await expect(page.getByText("2 possible paths")).toBeVisible({ timeout: 30000 });
  await page.locator(".plan-node").filter({ hasText: "Check invoice amount" }).click();
  const input = page.getByLabel(/Try an input/);
  await input.fill('{"amount":999}');
  await expect(page.getByText("Selected route · standard")).toBeVisible();
  await expect(page.locator(".plan-node[data-inactive=true]")).toHaveText(/second review/);
  await input.fill('{"amount":"1000"}');
  await expect(page.getByText("Stopped · The value has the wrong type")).toBeVisible();
  await expect(page.locator(".plan-node[data-inactive=true]")).toHaveCount(0);
  await input.fill('{"amount":1000}');
  await expect(page.locator(".plan-node[data-inactive=true]")).toHaveText(/standard check/);
  await expect(page.getByText("Selected route · review")).toBeVisible();
  await page.getByText("Selected route · review").scrollIntoViewIfNeeded();
  if (width === 1440) await expect(page.locator(".plan-viewport")).toBeInViewport({ ratio: 0.98 });
  await shot("author");
  await button("Save version").click();
  await button("Run evaluation").click();
  await expect(page.getByText("2 of 2 meet target")).toBeVisible();
  await button("Publish this version").click();
  await button("Confirm publication").click();
  await button("Use example input").click();
  await expect(page.getByText("Selected route · review")).toBeVisible();
  await page.getByPlaceholder("Objective, constraints or a reference…").fill('{"amount":750}');
  await page.getByText("Selected route · standard").scrollIntoViewIfNeeded();
  await shot("launch");
  await button("Start project").click();
  await expect(page.getByText("Chose standard")).toBeVisible();
  await button("Simulate team").click();
  await expect(page.getByText("3 / 3", { exact: true })).toBeVisible();
  await expect(page.locator(".plan-node[data-inactive=true]")).toHaveCount(1);
  await shot("run");
  if (width === 1440) {
    await page.evaluate(() => { window.location.hash = "/evaluations?new=test"; });
    await page.getByPlaceholder("Support routing accuracy").fill("Invoice threshold");
    const choose = async (name: string, value: string) => {
      await button(name).click();
      await page.getByRole("menuitemradio", { name: value, exact: true }).click();
    };
    await choose("Match", "Selected route");
    await page.getByLabel("Input 1", { exact: true }).fill('{"amount":1000}');
    await choose("Expected route 1", "review");
    await button("Add case").click();
    await page.getByLabel("Input 2", { exact: true }).fill('{"amount":999}');
    await choose("Expected route 2", "standard");
    await button("Register test").click();
    await button("Launch 2 projects").click();
    await button("Confirm launch").click();
    const table = page.getByRole("table", { name: "Route precision" });
    for (const route of ["review", "standard"]) await expect(table.getByRole("row").filter({ hasText: route })).toContainText("100%");
    await shot("evidence");
  }
  expect(errors).toEqual([]);
});
