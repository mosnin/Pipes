import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("reviews a procedure and prepares Operate handoffs at " + width + "px", async ({ page }) => {
  test.setTimeout(100000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/procedure-" + name + "-" + width + ".png" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/systems?new=1&import=1" + (width === 390 ? "&example=sop" : ""));
  await expect(page.getByText("Import a system", { exact: true })).toBeVisible({ timeout: 30000 });
  if (width !== 390) await button("Try checklist").click();
  await button("Review import").click();
  await expect(page.locator(".plan-node")).toHaveCount(3);
  const options = page.getByRole("checkbox", { name: "Ask agents to prepare evidence" });
  await options.check();
  await expect(page.locator(".plan-node")).toHaveCount(6);
  await shot("assisted");
  await options.uncheck();
  await expect(page.locator(".plan-node")).toHaveCount(3);
  await button("Use in editor").click();
  await button("Save version").click();
  await expect(page.getByText("Prepare an Operate handoff")).toHaveCount(0);
  await button("Run evaluation").click();
  await button("Publish this version").click();
  await button("Confirm publication").click();
  await page.getByText("Prepare an Operate handoff").click();
  async function readProcess() {
    const [download] = await Promise.all([page.waitForEvent("download"),
      page.getByRole("link", { name: "Download process" }).click()]);
    const stream = await download.createReadStream();
    const content = [];
    for await (const chunk of stream) content.push(chunk);
    const args = JSON.parse(Buffer.concat(content).toString());
    expect(args.listId).toBe("sample_list");
    expect(args.sourceUrn).toBeUndefined();
    expect(args.steps).toHaveLength(3);
    return args.steps.filter((step: { gate?: object }) => step.gate);
  }
  await expect(page.getByText("3 steps · 3 human gates")).toBeVisible();
  expect(await readProcess()).toHaveLength(3);
  await shot("transfer");
  await button("Process type").click();
  await page.getByRole("menuitemradio", { name: "Project supervision" }).click();
  expect(await readProcess()).toHaveLength(2);
  await page.getByPlaceholder("Objective, constraints or a reference…").fill("Review supplier access.");
  await button("Start project").click();
  for (let i = 0; i < 3; i++) {
    await page.getByLabel("Decision notes", { exact: true }).fill("Checked step " + (i + 1));
    await button("Approve").click();
    await expect(page.getByText((i + 1) + " / 3", { exact: true })).toBeVisible();
  }
  await expect(button("Approve")).toHaveCount(0);
  await shot("decided");
  expect(errors).toEqual([]);
});
