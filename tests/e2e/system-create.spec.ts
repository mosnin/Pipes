import { test, expect } from "@playwright/test";

test("opens a new workflow from the signed-in local dashboard", async ({ page }) => {
  await page.goto("/api/auth/login?returnTo=/dashboard");
  await expect(page.getByRole("heading", { name: "Workflows", exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Workflows", level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "New workflow" }).first().click();
  await page.getByLabel("Name").fill("E2E System");
  await page.getByRole("button", { name: "Create workflow" }).click();
  await expect(page).toHaveURL(/\/systems\//, { timeout: 60_000 });
  await expect(page.getByText("0 nodes · 0 pipes", { exact: true })).toBeVisible();
  const created = page.url();
  await page.reload();
  await expect(page).toHaveURL(created);
  await expect(page.getByText("E2E System", { exact: true }).first()).toBeVisible();
});
