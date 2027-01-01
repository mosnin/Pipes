import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function shared(page:Page,width:number){
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("unexpected API request");});
  await page.addInitScript((theme)=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?930:855});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=grid&view=sharing",{timeout:90000});
  const ui=page.locator(".studio"),app=ui.locator(".ss");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:60000});
  await expect(app).toBeVisible();
  const button=(name:string)=>ui.getByRole("button",{name,exact:true});
  const field=(name:string)=>ui.getByLabel(name,{exact:true});
  async function shot(note:string){
    await page.evaluate(()=>document.fonts.ready);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/sharing-"+width+"-"+note+".png"});
    const bad=await app.locator(".ss-main,.ss-top,.ss-caption,.ss-network,.ss-row,.ss-tree,.ss-edit,.ss-options,.ss-experiment,.ss-selection,.ss-roll").evaluateAll(
      els=>els.filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className));
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(bad).toEqual([]);
  }
  return {ui,app,button,field,shot};
}
for(const width of [1440,390,1024,320])test("compares nested storage, verifies two mixed cuts and adopts a draft at "+width,async({page})=>{
  const {ui,app,button,shot}=await shared(page,width);
  await expect(app.locator(".ss-branch")).toHaveCount(7);
  await expect(app.locator(".ss-branch[data-state=Stock]")).toHaveCount(1);
  await shot("installed");
  await button("Compare arrangements").click();
  const table=app.getByRole("table");
  await expect(table.locator("tbody tr")).toHaveCount(5);
  await expect(table).toContainText("116.82");
  await expect(table).toContainText("60.549");
  await button("Inspect design 3").click();
  await expect(app.locator(".ss-branch[data-state=Stock]")).toHaveCount(3);
  await expect(app.locator(".ss-branch[data-state=Idle]")).toHaveCount(2);
  await expect(app.locator(".ss-plot")).toHaveCount(3);
  await expect(app.locator(".ss-goal")).toHaveCount(4);
  await expect(app.getByRole("complementary",{name:"Edit installed storage"})).toHaveCount(0);
  if(width>=1000)await app.locator(".ss-main").evaluate(el=>el.scrollTop=0);
  await shot("mixed");
  await button("Back to current").click();
  await expect(button("Apply to draft")).toHaveCount(1);
  await button("Inspect design 2").click();
  if(width===1440){
    const file=page.waitForEvent("download");
    await button("Export JSON").click();
    const result=JSON.parse(await readFile(await(await file).path(),"utf8"));
    expect(result.total).toBe("5");
    expect(result.entries[2].result.locations[0][0]).toBe("north.clinic.energy");
    expect(result.entries[2].result.opening).toBe(160);
    expect(result.entries[2].id).not.toBe(result.entries[3].id);
  }
  await button("Use this design").click();
  await expect(app.locator(".ss-branch")).toHaveCount(3);
  await expect(ui.locator(".st-edition")).toHaveText("Edited");
  await button("Undo").click();
  await expect(app.locator(".ss-branch")).toHaveCount(7);
  await button("Half step").click();
  await button("Compare arrangements").click();
  await expect(table).toContainText("118.4");
  await button("Material balance").click();
  await expect(ui.locator(".sb-flag")).toHaveText("Reconciled");
  await button("Shared stocks").click();
  await shot("return");
});
test("edits one district, detaches a port and distinguishes a changed opening",async({page})=>{
  const {app,button,field,shot}=await shared(page,1440);
  await app.getByRole("button",{name:/^north.energy · Shared/}).click();
  await expect(button("Share clinic.charge")).toHaveAttribute("aria-pressed","true");
  await button("Share clinic.charge").click();
  await shot("detach");
  await button("Apply to draft").click();
  await expect(app.locator(".ss-branch")).toHaveCount(6);
  await expect(app.locator(".ss-branch[aria-label^='south.clinic.energy']")).toHaveCount(1);
  await button("Undo").click();
  await field("Opening · kWh").fill("200");
  await button("Apply to draft").click();
  await expect(app.locator(".ss-tree")).toContainText("200 →");
  await button("Compare arrangements").click();
  await button("Inspect design 1").click();
  await expect(app.locator(".ss-selection")).toContainText("Opening inventory differs");
  await expect(button("Use this design")).toBeDisabled();
  await shot("blocked");
});
