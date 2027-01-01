import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("compares held-back traces and retests a queue at " + width + "px", async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const shot = async (name: string) => {
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/" + name + "-" + width + ".png" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/evaluations");
  await button("Schedule replay").click();
  await button("Try 24 sample projects").click();
  await expect(page.getByText("24 / 24", { exact: true })).toBeVisible();
  await expect(page.getByText("Held back (8)", { exact: true })).toBeVisible();
  await expect(page.locator(".schedule-bars")).toHaveCount(5);
  await expect(page.locator(".schedule-chart")).toContainText("Trace related incidents");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await shot("queue");
  await button("Draft and evaluate").click();
  await expect(page.getByText(/256 held-out cases/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Replay source version" })).toBeVisible();
  await shot("queue-test");
  await button("Publish this version").click();
  await button("Confirm publication").click();
  await expect(page).toHaveURL(/launch=1/);
  await expect(page.getByRole("link", { name: "Replay source version" })).toBeVisible();
  expect(errors).toEqual([]);
});
