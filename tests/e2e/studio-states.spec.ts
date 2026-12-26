import { expect, test, type Page } from "@playwright/test";

async function openModel(page:Page, id:string, width:number) {
  page.setDefaultTimeout(14000);
  const errors:string[]=[];
  page.on("pageerror",(e) => errors.push(e.message));
  page.on("request",(req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  await page.setViewportSize({width,height:width<600 ? 844:950});
  await page.addInitScript(() => localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/studio?example=" + id + "&view=states");
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:50000});
  const button=(name:string) => ui.getByRole("button",{name,exact:true});
  const menu=async(label:string,name:string) => {
    await button(label).press("Enter");
    await page.getByRole("menuitemradio",{name,exact:true}).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  };
  const shot=async(name:string) => {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS + "/states-" + name + "-" + width + ".png",animations:"disabled"
    });
  };
  return { ui,button,shot,menu };
}

for (const width of [1440,390]) test("replays, branches and rechecks a safety interlock at " + width, async({page})=>{
  test.setTimeout(120000);
  const {ui,button,shot}=await openModel(page,"drive",width);
  await expect(ui.getByText("Shortest violation at S5.")).toBeVisible();
  await expect(ui.getByText("2/4 rules passed")).toBeVisible();
  await shot("violation");
  await button("Previous event").click();
  await expect(ui.getByText("State S4",{exact:true})).toBeVisible();
  await ui.locator("aside .st-row").filter({hasText:"Temperature normal"}).click();
  await expect(ui.getByText("State S1",{exact:true})).toBeVisible();
  await button("Inspect state S3").click();
  await expect(ui.getByText("State S3",{exact:true})).toBeVisible();
  await ui.locator(".st-loop-list .st-row").filter({hasText:"Every trip eventually cools"}).click();
  await expect(ui.getByText(/can postpone the goal/)).toBeVisible();
  await button("Review interlocks").click();
  await expect(ui.getByText(/when cooling.pack is hot/)).toBeVisible();
  await expect(ui.getByText("4/4 rules passed")).toBeVisible();
  await shot("interlock");
  await button("Apply to draft").click();
  await expect(ui.getByText(/5 of 12 combinations reached/)).toBeVisible();
  await expect(ui.getByText("4/4 rules passed")).toBeVisible();
  await button("Export").click();
  await expect(ui.getByLabel("FabricSystem.tla",{exact:true})).toHaveValue(/MODULE FabricSystem/);
  await button("Progress").click();
  await expect(ui.getByLabel("Progress.cfg",{exact:true})).toHaveValue(/PROPERTY Progress3/);
  await button("State graph").click();
  await expect(ui.getByLabel("drive-states.mmd",{exact:true})).toHaveValue(/stateDiagram-v2/);
  await shot("export");
  await button("Undo").click();
  await button("Reachability").click();
  await expect(ui.getByText("2/4 rules passed")).toBeVisible();
});

test("makes an independent instance and verifies its event protocol",async({page})=>{
  test.setTimeout(100000);
  const {ui,button,shot,menu}=await openModel(page,"research",1280);
  await expect(ui.getByText(/10 of 16 combinations reached/)).toBeVisible();
  await expect(ui.getByText(/can postpone the goal/)).toBeVisible();
  await shot("review");
  await button("Edit machines").click();
  await menu("System boundary","Methods review · methods");
  await menu("Apply edits to","This instance");
  await ui.locator(".st-builder-list .st-row").first().click();
  await ui.locator(".st-form-side").getByLabel("Name",{exact:true}).fill("Scheduled");
  await button("Save state").click();
  await expect(ui.locator(".st-builder-list")).toContainText("Scheduled");
  await menu("System boundary","Data review · data");
  await expect(ui.locator(".st-builder-list")).toContainText("Queued");
  await button("Check states").click();
  await expect(ui.getByText(/10 of 16 combinations reached/)).toBeVisible();
  await shot("independent");
});

test("authors a controller and progress rule in a blank system",async({page})=>{
  test.setTimeout(110000);
  const {ui,button,shot,menu}=await openModel(page,"blank",390);
  await button("Start with an on/off switch").click();
  const choose=async(name:string)=>ui.getByRole("navigation",{name:"Machine definitions"}).getByRole("button",{name}).click();
  await choose("Rules");
  await button("Add rule").click();
  const form=ui.locator(".st-form-side");
  await form.getByLabel("Name",{exact:true}).fill("Can run");
  await menu("Requirement","Must eventually reach");
  await form.getByRole("button",{name:/Add condition/}).first().click();
  await menu("State","Running");
  await shot("author");
  await button("Save rule").click();
  await button("Check states").click();
  await expect(ui.getByText("1/1 rules passed")).toBeVisible();
  await button("Edit machines").click();
  await choose("Transitions");
  await button("Add transition").click();
  await form.getByLabel("Name",{exact:true}).fill("Wait");
  await menu("To state","Idle · idle");
  await button("Save transition").click();
  await button("Check states").click();
  await expect(ui.getByText(/A loop back to S0/)).toBeVisible();
  await shot("self-loop");
});
