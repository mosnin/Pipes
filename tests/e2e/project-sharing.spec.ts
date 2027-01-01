import { expect, test } from "@playwright/test";

test("reviews an optional organization link and checks both sharing and removal receipts", async ({ page, baseURL }) => {
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""), "Uses a disposable local workspace.");
  test.setTimeout(150000);
  await page.addInitScript(() => { localStorage.setItem("pipes.intros", "off"); localStorage.setItem("theme", "dark"); });
  const resize = async (width: number, name: string) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/directory-" + name + "-" + width + ".png" });
  };
  await page.goto("/projects");
  await page.locator("[data-fabric-workspace]").first().waitFor({ state: "attached" });
  const fixture = await page.evaluate(async () => {
    const workspace = document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
    const headers = { "Content-Type": "application/json", "X-Fabric-Workspace": workspace };
    const post = async (action: string, payload: object) => {
      const response = await fetch("/api/cloud", { method: "POST", headers, body: JSON.stringify({ action, ...payload }) });
      if (!response.ok) throw new Error(action + " " + response.status);
      return (await response.json()).data.id as string;
    };
    const version = await post("draft", { plan: {
      name: "Literature review", goal: "Evaluate the intervention.",
      tasks: [{ id: "source", title: "Read the primary study", failureRate: 0 },
        { id: "review", title: "Check the findings", needs: ["source"], failureRate: 0 }]
    } });
    const report = await post("evaluate", { version });
    await post("review", { version, report, decision: "publish" });
    const id = await post("launch", { version, key: crypto.randomUUID() });
    const url = "/api/cloud/directory?project=" + id;
    const view = (await (await fetch(url, { headers })).json()).data;
    const change = await fetch(url, { headers, method: "PUT", body: JSON.stringify({ enabled: true, revision: view.revision, projectRevision: view.projectRevision }) });
    const related = (await (await fetch("/api/cloud/related?focus=project:" + id, { headers })).json()).data;
    return { id, view, status: change.status, related };
  });
  expect(fixture.status).toBe(403);
  expect(fixture.view).toMatchObject({ enabled: false, manage: true, available: false, taskCards: 2 });
  expect(fixture.related).toMatchObject({ state: "off", items: [] });
  const url = "/projects/" + fixture.id + "?sharing=1";
  await page.goto(url);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(page.getByText("Connect the workspace and Admetos Events to enable sharing.")).toBeVisible({ timeout: 30000 });
  await expect(button("Share task graph")).toHaveCount(0);

  // A local tenant has no external grant. Exercise the installed and read-only UI states
  // with just the two boundary responses replaced. Delivery is covered by connected-accounts.
  const external = "urn:admetos:orbit:project:study";
  let view = { ...fixture.view, available: true };
  const changes: unknown[] = [];
  await page.route("**/api/cloud/directory?*", async (route) => {
    if (route.request().method() === "PUT") {
      const change = route.request().postDataJSON();
      changes.push(change);
      view = { ...view, enabled: change.enabled, revision: view.revision + 1, projectRevision: view.projectRevision + 1,
        changedAt: Date.now(), counts: { total: 3, pending: 0, failed: 0, sent: 3 },
        slots: change.enabled ? [1, 2].map((k) => "urn:admetos:pipes:task:" + fixture.id + ".1." + k) : [] };
    }
    return route.fulfill({ json: { ok: true, data: view } });
  });
  await page.reload();
  await button("Share task graph").click();
  const input = page.getByPlaceholder("urn:admetos:orbit:project:…");
  await input.fill(fixture.view.project);
  await expect(button("Confirm sharing")).toBeDisabled();
  await input.fill(external);
  await expect(page.getByText(/sends 3 initial cards/)).toBeVisible();
  await resize(1440, "confirm");
  await resize(390, "confirm");
  await button("Confirm sharing").click();
  await expect(page.getByText("Current cards · 3 / 3")).toBeVisible();
  await expect(button("Copy Task 1 reference")).toBeVisible();
  await resize(390, "sent");
  await resize(1440, "sent");
  if (page.context().browser()?.browserType().name() === "chromium") {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await button("Copy Task 1 reference").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(view.slots[0]);
  }
  const link = page.locator('a[href^="/map?focus=project:"]').first();
  await expect(link).toHaveAttribute("href", "/map?focus=project:" + fixture.id);
  await page.route("**/api/cloud/related?*", (route) => route.fulfill({ json: { ok: true, data: {
    state: "read", root: view.project, more: false,
    items: [{ app: "orbit", urn: external, relation: "about", direction: "out", distance: 2 }]
  } } }));
  await link.click();
  await button("Check links").click();
  await expect(page.getByText(external, { exact: true })).toBeVisible();
  await resize(1440, "related");
  await resize(390, "related");
  await page.getByRole("link", { name: "Project sharing and receipts" }).click();
  await button("Withdraw task graph").click();
  await button("Confirm withdrawal").click();
  await expect(page.getByText("Removal receipts · 3 / 3")).toBeVisible();
  expect(changes).toEqual([
    { revision: -1, projectRevision: fixture.view.projectRevision, enabled: true, related: external },
    { revision: 0, projectRevision: fixture.view.projectRevision + 1, enabled: false }
  ]);
  view = { ...view, manage: false };
  await page.reload();
  await expect(page.getByText("Removal receipts · 3 / 3")).toBeVisible();
  await expect(button("Share task graph")).toHaveCount(0);
});
