import { test, expect } from "@playwright/test";

for (const width of [390, 1366]) test("navigate from a tool to an answer test at " + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/map");
  await page.getByRole("link", { name: "Product map" }).click();
  const choices = page.getByRole("navigation", { name: "Product areas" }).getByRole("link");
  await expect(choices.first()).toBeVisible();
  await page.getByPlaceholder("Find an area, tool or skill").fill("pipes_register_benchmark");
  await expect(choices.first()).toContainText("Answer tests");
  await page.getByPlaceholder("Find an area, tool or skill").fill("get_benchmark");
  await expect(choices).toHaveCount(4);
  await expect(choices.first()).toContainText("Answer tests");
  await expect(choices.nth(1)).toContainText("Field rules");
  await expect(choices.nth(2)).toContainText("Feedback systems");
  await expect(choices.last()).toContainText("Review cutoffs");
  await choices.first().click();
  const details = page.getByRole("region", { name: "Answer tests details" });
  await expect(details).toBeVisible();
  await details.getByRole("button", { name: "Admetos", exact: true }).click();
  await expect(details.getByText("pipes_register_benchmark", { exact: true })).toBeVisible();
  await expect(details.getByRole("link", { name: "Read guide" })).toHaveAttribute("href", "https://docs.admetos.si/pipes/answers");
  await details.getByRole("link", { name: "Open sample" }).click();
  await expect(page.getByRole("button", { name: "Run sample comparison" })).toBeVisible();
  expect(await page.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});
