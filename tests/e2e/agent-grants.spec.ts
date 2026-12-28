import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("manages a client grant from the workspace at " + width + "px", async ({ page, baseURL }) => {
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""), "Disposable local workspace only.");
  test.setTimeout(160000);
  page.setDefaultTimeout(18000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 920 });
  await page.addInitScript(() => { localStorage.setItem("pipes.intros", "off"); localStorage.setItem("theme", "dark"); });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = "Research worker " + width + "-" + Date.now().toString().slice(-6);
  const shot = async (view: string) => {
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
    await expect(button("Hide token")).toHaveCount(0);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/grant-" + view + "-" + width + ".png" });
  };
  await page.goto("/settings/tokens", { timeout: 65000 });
  await expect(button("New token").or(button("Create token"))).toBeVisible({ timeout: 45000 });
  if (await button("New token").count()) await button("New token").click();
  await page.getByPlaceholder("Token name").fill(name);
  await button("Expiration").click();
  await page.getByRole("menuitemradio", { name: "7 days", exact: true }).click();
  await shot("create");
  const [reply] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/settings/tokens") && r.request().method() === "POST"),
    button("Create token").click()]);
  const { data } = await reply.json();
  expect(data?.expiresAt).toBeTruthy();
  const active = () => page.evaluate(async (secret) => {
    const r = await fetch("/api/mcp?profile=guide", { method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + secret },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    return Boolean((await r.json()).result?.tools?.length);
  }, data.secret as string);
  try {
    await button("Hide token").click();
    await page.getByLabel("Filter tokens").fill(name);
    expect(await active()).toBe(true);
    await button("Review " + name).click();
    await expect(page.getByText("Never", { exact: true })).toHaveCount(0);
    await button("Next review").click();
    await page.getByRole("menuitemradio", { name: "In 7 days", exact: true }).click();
    await shot("open");
    await button("Record review").click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 30000 });
    await button("Review " + name).click();
    await expect(page.getByText("Reviewer", { exact: true })).toBeVisible();
    // A later review in a second client must invalidate this dialog,
    // including when the table has not received a focus refresh.
    if (width === 1440) {
      const updated = await page.evaluate(async (id: string) => {
        const rows = (await (await fetch("/api/settings/tokens", { cache: "no-store" })).json()).data;
        const grant = rows.find((row: { id: string }) => row.id === id);
        if (!grant) return false;
        return (await fetch("/api/settings/tokens/" + encodeURIComponent(id), { method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "review", revision: grant.revision ?? 0, days: 30 }) })).ok;
      }, data.id);
      expect(updated).toBe(true);
      await button("Pause token").click();
      await expect(page.getByText(/Another administrator changed this token/)).toBeVisible();
      await expect(button("Pause token")).toHaveCount(0);
      await expect(button("Record review")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Revoke.*hold/ })).toHaveCount(0);
      expect(await active()).toBe(true);
      await button("Done").click();
      await button("Review " + name).click();
    }
    await button("Pause token").click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 30000 });
    expect(await active()).toBe(false);
    await shot("paused");
    await button("Review " + name).click();
    await shot("resume");
    await button("Resume token").click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 30000 });
    expect(await active()).toBe(true);
    await button("Review " + name).click();
    const revoke = page.getByRole("button", { name: /Revoke.*hold/ });
    if (width > 400) {
      await revoke.hover();
      await page.mouse.down();
      await page.waitForResponse((r) => r.url().endsWith("/revoke"));
      await page.mouse.up();
    } else {
      // Assistive technology activates a control without a prior pointer hold.
      await revoke.dispatchEvent("click");
      await button("Revoke").click({ timeout: 15000 });
    }
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 30000 });
    expect(await active()).toBe(false);
    await button("Review " + name).click();
    await expect(button("Resume token")).toHaveCount(0);
    await expect(button("Record review")).toHaveCount(0);
  } finally {
    await page.evaluate((id) => fetch("/api/settings/tokens/" + encodeURIComponent(id) + "/revoke", { method: "POST" }).then((r) => r.ok), data.id);
  }
});
