import { expect, test } from "@playwright/test";

for (const width of [1440, 390, 320]) test("restores the first independent run across activations at " + width, async ({ page, baseURL }) => {
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""), "Disposable local workspace only.");
  test.setTimeout(140000);
  page.setDefaultTimeout(20_000);
  const issues: string[] = [];
  page.on("pageerror", (e) => issues.push(e.message));
  await page.setViewportSize({ width, height: width < 500 ? 850 : 960 });
  await page.addInitScript(() => { localStorage.setItem("pipes.intros", "off"); localStorage.setItem("theme", "dark"); });
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  const link = (name: string) => page.getByRole("link", { name, exact: true });
  const view = async (name: string) => {
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth <= innerWidth &&
      [...document.querySelectorAll(".delivery-grid")].every((el) => el.scrollWidth <= el.clientWidth))).toBe(true);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/activation-" + name + "-" + width + ".png" });
    expect(issues).toEqual([]);
  };
  await page.goto("/agents?tab=loops", { timeout: 65000 });
  await page.getByLabel("Loop name", { exact: true }).fill("Support quality " + width);
  await page.getByLabel("Objective", { exact: true }).fill("Measure the resolution of support requests.");
  let reveal!: () => void;
  const gate = new Promise<void>((resolve) => { reveal = resolve; });
  // Loading the measurements must not shift an open menu outside the viewport.
  await page.route("**/api/loops/*?measure=1**", async (route) => {
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
  }, { times: 1 });
  await click("Save draft loop");
  await page.waitForURL("**/loops/loop_*");
  const url = page.url();
  await click("Follow-up window");
  const menu = page.getByRole("menuitemradio", { name: "5 starts", exact: true });
  await expect(menu).toBeVisible();
  reveal();
  await expect(page.getByText("Runs on this version", { exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(menu).toBeInViewport();
  await menu.click();
  await click("Activate");
  await link("Activation review").click();
  await expect(page.getByText("Waiting for the first run.")).toBeVisible();
  const decision = page.url();
  await link("Loop overview").click();
  await page.getByLabel("Run input", { exact: true }).fill("Synthetic request");
  await click("Start run");
  await page.waitForURL("**/runs/run_*");
  const run = new URL(page.url()).pathname;
  await link("Activation review").click();
  await expect(page).toHaveURL(decision);
  await expect(link("Open run")).toHaveAttribute("href", run);
  await view("first");
  await page.goto(url);
  await click("Pause");
  await expect(page.locator(".cloud-head .cloud-state")).toHaveText("paused");
  await click("Activate");
  await expect(link("Activation review")).not.toHaveAttribute("href", new URL(decision).pathname + new URL(decision).search);
  await link("Activation review").click();
  await expect(page.getByText("Waiting for the first run.")).toBeVisible();
  await expect(page.getByText(/Too few starts/)).toBeVisible();
  await view("next");
  await link("Previous activation").click();
  await expect(page).toHaveURL(decision);
  await expect(link("Open run")).toHaveAttribute("href", run);
  await expect(link("Latest activation")).toBeVisible();
  await view("restored");
});
