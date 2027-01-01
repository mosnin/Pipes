import { test, expect, type Page } from "@playwright/test";

async function insert(page: Page, name: string) {
  await page.getByRole("button", { name: /^Insert node/ }).click();
  const palette = page.getByRole("dialog", { name: "Insert node" });
  await palette.getByRole("textbox", { name: "Search nodes" }).fill(name);
  await palette.getByRole("option").getByText(name, { exact: true }).click();
  await expect(palette).toBeHidden();
}

test("two sessions exchange edits and revalidate the same workflow without reloading", async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  test.skip(!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""), "Isolated development workspace only.");
  const contextA = await browser.newContext({ baseURL });
  const contextB = await browser.newContext({ baseURL });
  try {
    for (const c of [contextA, contextB]) {
      await c.addInitScript(() => localStorage.setItem("pipes.intros", "off"));
    }
    const [pageA, pageB] = await Promise.all([contextA.newPage(), contextB.newPage()]);
    await Promise.all([pageA, pageB].map((p) => p.goto("/api/auth/login?returnTo=/dashboard")));

    await pageA.getByRole("button", { name: "New workflow" }).first().click();
    await pageA.getByLabel("Name").fill("Realtime System");
    await pageA.getByRole("button", { name: "Create workflow" }).click();
    await expect(pageA).toHaveURL(/\/systems\//, { timeout: 60_000 });
    await pageB.goto(pageA.url());
    await expect(pageB.getByText("0 nodes · 0 pipes", { exact: true })).toBeVisible();
    const navigations: string[] = [];
    for (const p of [pageA, pageB]) {
      p.on("framenavigated", (f) => { if (f === p.mainFrame()) navigations.push(f.url()); });
    }

    await insert(pageA, "Agent");
    await expect(pageB.getByText("1 node · 0 pipes", { exact: true })).toBeVisible({ timeout: 30_000 });
    await pageB.getByRole("tab", { name: /Validation/ }).click();
    await expect(pageB.getByText(/is not connected\./).first()).toBeVisible();
    await insert(pageB, "Output");
    await expect(pageA.locator(".react-flow__node")).toHaveCount(2, { timeout: 30_000 });
    await expect(pageB.locator(".react-flow__node")).toHaveCount(2);
    expect(navigations).toEqual([]);
  } finally {
    await Promise.all([contextA.close(), contextB.close()]);
  }
});
