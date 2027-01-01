import { expect, test, type Page } from "@playwright/test";

function client(page: Page) {
  const errors: string[] = [];
  page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  page.on("pageerror", (error) => errors.push(error.message));
  const ui = page.locator(".studio");
  const button = (name: string) => ui.getByRole("button", { name, exact: true });
  async function open(path = "") {
    await page.addInitScript(() => localStorage.setItem("theme", "dark"));
    await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + path);
    await expect(ui).toHaveAttribute("data-ready", "true", { timeout: 45000 });
  }
  async function shot(name: string) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()?.width);
    expect(errors).toEqual([]);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({ path: process.env.FABRIC1_SCREENSHOTS + "/studio-" + name + ".png", animations: "disabled" });
  }
  return { errors, button, ui, shot, open };
}

for (const width of [1440,390]) test("inspects nested components, edits an isolated instance and exports at " + width, async ({ page }) => {
  test.setTimeout(115000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  const { ui, button, shot, open } = client(page);
  await open();
  await expect(button("Choose system, Electric drivetrain")).toBeVisible();
  await shot("network-" + width);
  const enter = async (name: string) => {
    if (width < 600) await ui.locator(".st-small-map button").filter({ hasText: name }).first().click();
    else await button("Open " + name).first().click();
  };
  await enter("Cooling circuit");
  await enter("Thermal assembly");
  await expect(ui.getByRole("navigation", { name: "System boundary" })).toContainText("Thermal assembly");
  await button("Schematic").click();
  await shot("schematic-" + width);
  await button("Open Winding").click();
  await button("Add part").click();
  await button("Apply edits to").click();
  await page.getByRole("menuitemradio", { name: "This instance" }).click();
  const form = ui.locator(".st-form-side");
  await form.getByLabel("Name", { exact: true }).fill("Independent probe");
  await form.getByLabel("Value", { exact: true }).fill("33");
  await button("Create part").click();
  await expect(ui.getByRole("status")).toContainText("Added Independent probe");
  await shot("editor-" + width);
  await button("Source").click();
  const book = JSON.parse(await ui.getByLabel("System JSON", { exact: true }).inputValue());
  const pack = book.definitions.find((d: { id: string }) => d.id === "pack");
  const ref = (id: string) => pack.parts.find((p: { id: string }) => p.id === id).ref;
  expect(ref("coil")).not.toEqual(ref("shell"));
  await button("Mermaid").click();
  await expect(ui.getByLabel("Mermaid", { exact: true })).toHaveValue(/flowchart/);
  await button("Save version").click();
  await expect(ui.getByRole("status")).toContainText("sample library");
  await button("System library").click();
  await expect(ui.getByText("Saved versions", { exact: true })).toBeVisible();
  await shot("library-" + width);
});

test("creates a stock, material transfer and output, then undoes and redoes the port", async ({ page }) => {
  test.setTimeout(100000);
  const { ui, button, shot, open } = client(page);
  await open("#/studio?example=blank&view=build");
  const field = (n: string) => ui.locator(".st-form-side").getByLabel(n, { exact: true });
  const choose = async (label: string, name: string) => {
    await field(label).click();
    await page.getByRole("menuitemradio", { name, exact: true }).click();
    // The source and sink menus can offer the same stock. Wait until the
    // closing menu unmounts before opening the next selector.
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  };
  async function create(kind: string, name: string, inputs: Record<string, string>) {
    if (kind !== "Parameter") await choose("Part type", kind);
    await field("Name").fill(name);
    for (const [k,v] of Object.entries(inputs)) await field(k).fill(v);
    await button("Create part").click();
    await expect(ui.getByRole("status")).toContainText("Added " + name);
  }
  await create("Parameter", "Refill", { Unit: "item/day", Value: "12" });
  await create("Stock", "Tank", { Unit: "item", "Initial value": "2" });
  await create("Source or sink", "Reservoir", {});
  await choose("Part type", "Flow");
  await choose("From stock or source", "Reservoir · reservoir");
  await choose("To stock or sink", "Tank · tank");
  await field("Name").fill("Intake");
  await field("Unit").fill("item/day");
  await field("Rate equation").fill("refill");
  await button("Create part").click();
  await button("Ports").click();
  await field("Name").fill("Output");
  await choose("Bind to", "Tank · tank");
  await button("Create port").click();
  await button("Back to map").click();
  await expect(ui.locator(".st-timebar")).toContainText("362 item");
  await expect(ui.locator(".st-timebar")).toContainText("Linear growth");
  for (const [label, count] of [["Undo", 0], ["Redo", 1]] as const) {
    await button(label).click();
    await button("Source").click();
    expect(JSON.parse(await ui.getByLabel("System JSON", { exact: true }).inputValue()).definitions[0].ports).toHaveLength(count);
  }
  await button("Matrix").click();
  await expect(ui.getByRole("heading", { name: "Dependency matrix" })).toBeVisible();
  await shot("edited-matrix");
});

test("compares controller designs without claiming a failed holdout and generates numeric evidence", async ({ page }) => {
  test.setTimeout(120000);
  const { ui, button, open, shot } = client(page);
  await open("#/studio?example=drive&view=experiment");
  await button("Compare designs").click();
  await expect(ui.getByText("Unresolved conditions", { exact: true })).toBeVisible({ timeout: 45000 });
  await shot("comparison");
  await button("Export evidence").click();
  const ready = page.waitForEvent("download");
  await ui.getByRole("button", { name: /Study · .* runs/ }).click();
  const file = await ready;
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  const content = Buffer.concat(chunks).toString("utf8");
  expect(content).not.toMatch(/armature|shaft|motor|drivetrain/i);
  expect(JSON.parse(content)).toMatchObject({ format: "fabric1.evidence.v1", confirmed: false });
  await shot("evidence");
});
