import { test, expect } from "@playwright/test";

test("editor shell renders", async ({ page }) => {
  await page.goto("/api/auth/login?returnTo=/dashboard");
  await page.getByRole("button", { name: "New workflow" }).first().click();
  await page.getByLabel("Name").fill("Editor Smoke");
  await page.getByRole("button", { name: "Create workflow" }).click();
  const panel = page.getByRole("complementary", { name: "Workflow inspector" });
  const toggle = page.getByRole("button", { name: "Inspector", exact: true });
  await expect(panel.getByRole("heading", { name: "Inspector", exact: true })).toBeVisible({ timeout: 60000 });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(panel).toBeVisible();
});

test("keeps the editor's simulation and checks aligned on the sample workflow", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pipes.intros", "off"));
  await page.goto("/api/auth/login?returnTo=/systems/sys_support_router");
  const inspector = page.getByRole("complementary", { name: "Workflow inspector" });
  await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 30000 });
  await inspector.getByText("Simulation", { exact: true }).click();
  await expect(inspector.getByText(/4 of 4 reachable pipes/)).toBeVisible();
  await inspector.getByLabel("Example route").click();
  await page.getByRole("menuitemradio", { name: /Inbound Request/ }).click();
  await expect(inspector.getByRole("listitem")).toHaveCount(5);
  await inspector.getByRole("button", { name: "Reusable Billing Flow" }).click();
  await expect(inspector.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Reusable Billing Flow");
});
