import { expect, type Locator } from "@playwright/test";

/** Exercise the themed menu with the same stable value as the stored model. */
export async function chooseOption(trigger: Locator, value: string) {
  const page = trigger.page();
  await trigger.click();
  const menu = page.getByRole("menu").filter({ has: page.getByRole("menuitemradio") });
  await expect(menu).toBeVisible();
  const filter = menu.getByRole("searchbox");
  if (value && await filter.count()) await filter.fill(value);
  const target = menu.getByRole("menuitemradio").and(page.locator(`[data-value=${JSON.stringify(value)}]`));
  await target.click();
  await expect(menu).toBeHidden();
}
