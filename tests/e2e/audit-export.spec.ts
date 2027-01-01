import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

for (const width of [1440, 390]) test("verifies a downloaded workspace audit at " + width + "px", async ({ page, baseURL }) => {
  test.skip(!process.env.FABRIC1_AUDIT_EXAMPLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""), "Disposable local signer only.");
  test.setTimeout(170000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 920 });
  await page.addInitScript(() => { localStorage.setItem("pipes.intros", "off"); localStorage.setItem("theme", "dark"); });
  const dir = mkdtempSync(path.join(tmpdir(), "audit-download-"));
  const shot = async (name: string) => {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/audit-" + name + "-" + width + ".png" });
  };
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  async function download(name: string, filename: string, link = true) {
    const item = link ? page.getByRole("link", { name, exact: true }) : button(name);
    const [event] = await Promise.all([page.waitForEvent("download", { timeout: 50000 }), item.click()]);
    await event.saveAs(path.join(dir, filename));
  }
  try {
    await page.goto("/settings/audit", { timeout: 65000 });
    await page.getByLabel("Action starts with").fill("token.");
    await expect(page.getByText("token.review", { exact: true }).first()).toBeVisible({ timeout: 40000 });
    await shot("list");
    await button("Export").click();
    await expect(button("Download signed record")).toBeVisible({ timeout: 35000 });
    await shot("download");
    await download("Export CSV", "events.csv");
    expect(readFileSync(path.join(dir, "events.csv"), "utf8")).toMatch(/"token\.review"/);
    await download("Public key", "trusted.pem");
    await download("Offline verifier", "verify-audit.mjs");
    expect(readFileSync(path.join(dir, "verify-audit.mjs"))).toEqual(readFileSync(path.resolve("public/verify-audit.mjs")));
    await download("Download signed record", "events.jws", false);
    await expect(page.getByText(/Verify the file before archiving/)).toBeVisible();
    const workspace = await page.getByRole("dialog").locator("dd").first().innerText();
    const result = spawnSync(process.execPath, ["verify-audit.mjs", "events.jws", "trusted.pem", workspace, "events.json"],
      { cwd: dir, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    const events = JSON.parse(readFileSync(path.join(dir, "events.json"), "utf8"));
    expect(events.count).toBeGreaterThan(0);
    expect(events.events.every((event: { action: string; metadata?: string }) => event.action.startsWith("token.") && !event.metadata)).toBe(true);
    await shot("verified");
    await button("Done").click();
    await page.getByLabel("Action starts with").fill("audit.export");
    await expect(page.getByText("audit.export", { exact: true }).first()).toBeVisible();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
