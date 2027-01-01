import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) test("edits and replays an isolated graph at " + width + "px", async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const shot = async (name: string) => {
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/" + name + "-" + width + ".png" });
  };
  const intersections = () => page.locator(".react-flow").evaluate((canvas) => {
    const cards = Array.from(canvas.querySelectorAll(".react-flow__node")).map((node) => node.getBoundingClientRect());
    const hits: string[] = [];
    for (const path of Array.from(canvas.querySelectorAll<SVGPathElement>(".react-flow__edge-path"))) {
      const matrix = path.getScreenCTM()!;
      for (let s = 0; s < path.getTotalLength(); s += 2) {
        const { x, y } = path.getPointAtLength(s).matrixTransform(matrix);
        if (cards.some((r) => x > r.left + 1 && x < r.right - 1 && y > r.top + 1 && y < r.bottom - 1)) {
          hits.push(path.id);
          break;
        }
      }
    }
    return hits;
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const inspect = page.getByRole("complementary", { name: "Workflow inspector" });
  const nodes = page.locator(".react-flow__node");
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/dashboard");
  await expect(nodes).toHaveCount(6, { timeout: 30000 });
  await button("Insert step").click();
  await expect(dialog.getByRole("heading", { name: "Insert step" })).toBeVisible();
  await shot("insert");
  await dialog.getByLabel("Find a step").fill("Decision");
  await dialog.getByRole("button", { name: "Decision", exact: true }).click();
  await expect(nodes).toHaveCount(7);
  await button("Edit step").click();
  await dialog.getByLabel("Step title").fill("Billing question");
  await dialog.getByLabel("Instructions").fill("Check the billing category.");
  await button("Save changes").click();
  await expect(inspect.getByRole("heading", { name: "Billing question" })).toBeVisible();
  await button("Connect").click();
  await dialog.getByLabel("Next step").click();
  await page.getByRole("menuitemradio", { name: "Reusable Billing Flow" }).click();
  await button("Connect").last().click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(6);
  await button("Undo").click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(5);
  await button("Redo").click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(6);
  await button("Simulate").click();
  await expect(inspect.getByText(/6 of 6 reachable pipes in 2 examples/)).toBeVisible();
  await inspect.getByLabel("Example route").click();
  await page.getByRole("menuitemradio", { name: /Reusable Billing Flow/ }).click();
  await expect(inspect.getByRole("listitem")).toHaveCount(4);
  await expect(inspect.getByRole("listitem").last()).toContainText("Reusable Billing Flow");
  await expect.poll(intersections).toEqual([]);
  await shot("billing");
  const [download] = await Promise.all([page.waitForEvent("download"), button("Export workflow").click()]);
  const file = JSON.parse(await (await import("node:fs/promises")).readFile(await download.path(), "utf8"));
  expect(file).toMatchObject({ version: "pipes_schema_v1", agentTokens: [], workspaces: [], users: [] });
  expect(file.nodes).toHaveLength(7);
  expect(file.pipes).toHaveLength(6);
  await button("Undo").click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(5);
  await inspect.getByRole("tab", { name: "History" }).click();
  await inspect.getByRole("link", { name: /Support triage router/ }).first().click();
  await expect(page.getByText(/Simulated run.*Read only/)).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(6);
  await expect(button("Insert step")).toHaveCount(0);
  await expect(inspect.getByRole("listitem")).toHaveCount(4);
  await expect.poll(intersections).toEqual([]);
  await shot("history");
  await page.getByRole("link", { name: "Open draft" }).click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(5);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width);
  expect(errors).toEqual([]);
});
