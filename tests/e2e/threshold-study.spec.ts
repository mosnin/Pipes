import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("compares a field rule with an entry decision at " + width + "px", async ({ page }) => {
  test.setTimeout(100000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/threshold-" + name + "-" + width + ".png" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/evaluations?view=answers");
  await button("Try 24 invoice decisions").click({ timeout: 30000 });
  const table = page.getByRole("table", { name: "Field rule accuracy" });
  await expect(table.getByRole("row")).toHaveCount(5);
  const held = table.getByRole("row").filter({ hasText: "Held out" });
  await expect(held).toContainText("12 / 12");
  await expect(held).toContainText("11 / 12");
  await expect(page.getByText("Calls replaced")).toBeVisible();
  await shot("report");
  expect(await table.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
  await button("Draft and test rule").click();
  await expect(page.getByText("2 of 2 meet target")).toBeVisible();
  await expect(page.getByRole("link", { name: "Source answer test" })).toBeVisible();
  await shot("evaluation");
  await button("Simulate 10 parent projects").click();
  const exceptions = page.getByRole("table", { name: "Decisions to review" });
  await expect(exceptions.getByRole("row")).toHaveCount(4);
  await expect(exceptions.getByText("Stop · missing field")).toBeVisible();
  await expect(page.getByText("7 / 10")).toBeVisible();
  await shot("shadow");
  await button("Allow tests only").click();
  await page.getByLabel("Test project limit", { exact: true }).fill("2");
  await button("Confirm test access").click();
  await expect(page.getByText(/Test only · 2 candidate/)).toBeVisible();
  await expect(page.getByText("Baseline cap")).toBeVisible();
  await page.getByLabel("Input 1", { exact: true }).fill('{"amount":1049}');
  await button("Expected route 1").click();
  await page.getByRole("menuitemradio", { name: "review", exact: true }).click();
  await shot("pair");
  await button("Register test").click();
  await expect(page.getByText(/No matching inputs found/)).toBeVisible();
  await button("Launch 2 projects").click();
  await button("Confirm launch").click();
  await expect(page.getByText(/These cases do not show a clear improvement/)).toBeVisible();
  await shot("fresh");
  await page.getByRole("link", { name: "Compare fresh cases", exact: true }).or(page.getByRole("link", { name: "Review test access", exact: true })).first().click();
  expect(errors).toEqual([]);
});

test("registers a new threshold test from an uploaded set of route labels", async ({ page }) => {
  test.setTimeout(70000);
  await page.setViewportSize({ width: 1280, height: 824 });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/evaluations?view=answers");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const link = (name: string) => page.getByRole("link", { name, exact: true });
  await button("Try 24 invoice decisions").click({ timeout: 30000 });
  await link("All tests").click();
  await link("New answer test").click();
  await page.getByPlaceholder("Support routing accuracy").fill("Claim review");
  await button("Version").click();
  await page.getByRole("menuitemradio", { name: /Invoice review/ }).click();
  await button("Match").click();
  await page.getByRole("menuitemradio", { name: "Selected route" }).click();
  await page.getByLabel("Test a field rule").check();
  await page.getByLabel("Input field", { exact: true }).fill("amount");
  await page.getByLabel("Thresholds", { exact: true }).fill("850,1000,1200");
  await expect(button("Register test")).toBeDisabled();
  const cases = Array.from({ length: 20 }, (_, i) => {
    const amount = 500 + i * 50;
    return { input: JSON.stringify({ amount }), expected: amount < 1000 ? "standard" : "review" };
  });
  await page.getByText("Import cases", { exact: true }).click();
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: "cases.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(cases))
  });
  await expect(button("Register test")).toBeEnabled();
  if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/threshold-author.png" });
  await button("Register test").click();
  await expect(page.getByText(/Comparing amount/)).toBeVisible();
  await expect(button("Launch 4 projects")).toBeVisible();
  await expect(button("Draft and test rule")).toHaveCount(0);
});
