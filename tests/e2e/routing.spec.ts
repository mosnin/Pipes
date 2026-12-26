import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("selects, checks, publishes and runs one path at " + width + "px", async ({ page }) => {
  test.setTimeout(100000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/routes-" + name + "-" + width + ".png" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/systems?new=1&example=routing");
  await expect(page.getByText("3 possible paths")).toBeVisible({ timeout: 30000 });
  await button("Preview path").click();
  await page.getByRole("menuitemradio", { name: /2 \/ technical/ }).click();
  await expect(page.locator(".plan-node[data-inactive=true]")).toHaveCount(2);
  await expect(page.getByText("Chose technical")).toBeVisible();
  await shot("preview");
  await button("Save version").click();
  await button("Run evaluation").click();
  await expect(page.getByText("3 of 3 meet target")).toBeVisible();
  await expect(page.getByRole("table", { name: "Path checks" }).getByRole("row")).toHaveCount(4);
  await shot("evaluation");
  await button("Publish this version").click();
  await button("Confirm publication").click();
  await page.getByPlaceholder("Objective, constraints or a reference…").fill("Technical issue. The printer jams.");
  await button("Start project").click();
  await button("Simulate team").click();
  await expect(page.getByText("3 / 3", { exact: true })).toBeVisible();
  await expect(page.getByText("Chose technical")).toBeVisible();
  await expect(page.locator(".plan-node[data-inactive=true]")).toHaveCount(2);
  await shot("ran");
  if (width === 1440) {
    await page.evaluate(() => { window.location.hash = "/evaluations?new=test"; });
    await page.getByPlaceholder("Support routing accuracy").fill("Request routing");
    const choose = async (name: string, value: string) => {
      await button(name).click();
      await page.getByRole("menuitemradio", { name: value, exact: true }).click();
    };
    await choose("Match", "Selected route");
    await page.getByLabel("Input 1", { exact: true }).fill("billing issue");
    await choose("Expected route 1", "billing");
    await button("Add case").click();
    await page.getByLabel("Input 2", { exact: true }).fill("Technical receipt");
    await choose("Expected route 2", "billing");
    await button("Register test").click();
    await button("Launch 2 projects").click();
    await button("Confirm launch").click();
    const table = page.getByRole("table", { name: "Route precision" });
    await expect(table.getByRole("row").filter({ hasText: "billing" })).toContainText("100%");
    await expect(table.getByRole("row").filter({ hasText: "technical" })).toContainText("0%");
    await shot("precision");
  }
  expect(errors).toEqual([]);
});

test("turns an ordinary task into a decision without writing a definition", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/systems?new=1");
  await page.locator(".plan-node").filter({ hasText: "Define the decision" }).click();
  await page.getByText("Branching and merges").click();
  const names = page.getByPlaceholder("standard, exception");
  await names.fill("routine, investigation");
  await button("Create branches").click();
  await expect(page.getByText("2 possible paths")).toBeVisible();
  await expect(page.locator(".plan-node")).toHaveCount(8);
  await names.fill("normal, escalation");
  await button("Rename routes").click();
  await expect(page.getByText("If escalation")).toBeVisible();
  await expect(button("Save version")).toBeEnabled();
});
