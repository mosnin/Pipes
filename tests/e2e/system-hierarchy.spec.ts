import { test, expect, type Page } from "@playwright/test";

async function example(page: Page, width: number) {
  test.setTimeout(130000);
  page.setDefaultTimeout(15000);
  await page.setViewportSize({width,height:width > 600 ? 950 : 844});
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", e => {if (e.type() === "error" && e.text().includes("same key")) errors.push(e.text());});
  page.on("request", req => { if (/^\/api\//.test(new URL(req.url()).pathname)) errors.push(req.url()); });
  await page.addInitScript(() => localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/systems?network=research");
  await expect(page.locator(".sys-level")).toBeVisible({timeout:60000});
  const by = (name:string) => page.getByRole("button",{name,exact:true});
  const link = (name:string) => page.getByRole("link",{name,exact:true});
  const level = page.locator(".sys-level");
  const shot = async (step:string) => {
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS + "/nested-" + width + "-" + step + ".png"});
  };
  return { by, link, level, shot };
}

for (const width of [1440,390]) {
  test("inspects, edits and saves a nested research team at " + width, async ({page}) => {
    const {by,link,level,shot} = await example(page,width);
    await expect(level.locator(".sys-band")).toHaveCount(17);
    await shot("root");
    await by("Open instance effect.review").click();
    await by("Matrix").click();
    await by("Primary review → Replication / 1 barrier").click();
    await expect(level.getByRole("status")).toContainText("1 barrier");
    await shot("matrix");
    await by("Structure").click();
    await by("Open instance effect.review.replica").click();
    await expect(level.locator(".sys-entry strong")).toHaveCount(4);
    await link("New version").click();
    await expect(by("Save draft")).toBeEnabled();
    await by("Duplicate delivery").click();
    await expect(page.locator(".join-row")).toHaveCount(4);
    await by("Remove unit1").click();
    await page.getByLabel("Instance label delivery").fill("Implementation");
    await by("Connections").click();
    await by("Wait only").last().click();
    await expect(page.locator(".cloud-checks")).toHaveCount(2);
    await shot("connect");
    await by("Preview").click();
    await expect(level.locator(".sys-list")).toContainText("Implementation");
    await expect(level.locator(".sys-edges")).toContainText("1 barrier");
    await by("JSON").click();
    const raw = page.locator(".join-body textarea");
    const definition = JSON.parse(await raw.inputValue());
    expect(definition.wiring.parts[1].label).toBe("Implementation");
    const cycle = {...definition, wiring:{...definition.wiring, links:[...definition.wiring.links,{ from:"council", to:"effect", mode:"wait" }]}};
    await raw.fill(JSON.stringify(cycle));
    await by("Apply JSON").click();
    await expect(page.locator(".join-body").getByRole("alert")).toContainText("Circular");
    await raw.fill(JSON.stringify({...definition, name:"Parallel research lab"}));
    await by("Apply JSON").click();
    await by("Save draft").click();
    await expect(page.locator(".cloud-head h1")).toHaveText("Parallel research lab");
    await expect(level.locator(".sys-edges")).toContainText("1 barrier");
    await expect(level.locator(".sys-band")).toHaveCount(17);
    await shot("rewired");
  });

  test("tracks work at three levels without crossing the last approval at " + width, async ({page}) => {
    const {by,level,shot} = await example(page,width);
    await page.getByPlaceholder("Objective, constraints or a reference…").fill("Evaluate both proposed approaches.");
    await by("Start project").click();
    await by("Simulate team").click();
    await expect(level.getByRole("button",{name:"Whole system",exact:true})).toHaveAttribute("aria-current","page");
    await expect(level).toContainText("27 complete");
    await by("Open instance delivery.review.replica").click();
    await expect(level).toContainText("4 complete");
    await expect(level).toContainText("4 attempts");
    await shot("cost");
    await page.getByLabel("Decision notes",{exact:true}).fill("Both evidence streams reviewed.");
    await by("Approve").click();
    await expect(by("Approve")).toHaveCount(0);
    await by("Whole system").click();
    await expect(level).toContainText("28 complete");
    await shot("completed");
  });
}
