import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function balance(page:Page,width:number,source="motors"){
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("network");});
  await page.addInitScript((theme)=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?920:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+source+"&view=balance",{timeout:90000});
  const ui=page.locator(".studio"),app=ui.locator(".sb");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:60000});
  await expect(app).toBeVisible();
  const button=(name:string)=>ui.getByRole("button",{name,exact:true});
  const field=(name:string)=>ui.getByLabel(name,{exact:true});
  async function panel(open:boolean){
    const toggle=button(open?"Systems & files":"Back to balance");
    if(await toggle.isVisible())await toggle.click();
  }
  async function download(name:string){
    const promise=page.waitForEvent("download");
    await button(name).click();
    return await readFile(await (await promise).path());
  }
  async function shot(note:string){
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const bad=await ui.locator(".sb,.sb-work,.sb-primary,.sb-aside,.sb-toolbar,.sb-line,.sb-diagram,.sb-tree-item,.sb-summary,.sb-history,.sb-table").evaluateAll(
      els=>els.filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className));
    expect(bad).toEqual([]);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/balance-"+width+"-"+note+".png"});
  }
  async function time(edge:string,value:string){
    const input=field("Balance "+edge);
    await input.fill(value);await input.press("Enter");
  }
  return {app,ui,button,field,panel,download,shot,time};
}

for(const width of [1440,390,1024,320])test("traces hidden material, groups two separate installations and checks a replay at "+width,async({page})=>{
  const {app,ui,button,field,panel,download,shot,time}=await balance(page,width);
  const totals=app.getByRole("group",{name:"Balance totals"});
  await expect(totals).toContainText("-3.5629");
  await expect(app.locator(".sb-caption")).toContainText("17 stores");
  await expect(app.locator(".sb-diagram")).toContainText("East · Retired");
  await expect(app.locator(".sb-diagram")).toContainText("West · Retired");
  await expect(app.locator(".sb-flag")).toHaveText("Reconciled");
  await shot("whole");
  await app.getByRole("button",{name:/^West · Retired/}).click();
  await expect(app.locator(".sb-detail")).toContainText("depot.west.test.yard");
  await button("Diagram").click();
  await panel(true);await button("Isolate depot.east").click();
  await expect(totals).toContainText("+28.051");
  await panel(true);
  await expect(button("Include depot")).toHaveCount(0);
  await button("Include depot.west").click();
  await shot("tree");await panel(false);
  await time("start","4");await time("end","8");
  await expect(totals).toContainText("+65.074");
  await expect(app.locator(".sb-summary")).toContainText("depot.east + depot.west");
  await expect(app.locator(".sb-caption")).toContainText("160 steps");
  await shot("group");
  await button("Stores").click();await button("In transit").click();
  await expect(app.locator("tbody tr")).toHaveCount(4);
  await shot("stores");
  await button("Transfers").click();await expect(app.locator("tbody tr")).toHaveCount(6);
  await button("Internal").click();await expect(app.locator("tbody tr")).toHaveCount(8);
  await button("All").click();await expect(app.locator("tbody tr")).toHaveCount(14);
  await shot("links");
  await button("Diagram").click();
  await button("Residual").click();
  await expect(app.getByRole("img",{name:/Residual in motor/})).toBeVisible();
  await field("Inspect balance time").press("ArrowLeft");
  await button("End here").click();await expect(app.locator(".sb-caption")).toContainText("159 steps");
  await time("end","8");await panel(true);
  const data=await download("Export JSON");
  const record=JSON.parse(data.toString("utf8"));
  expect(record).toMatchObject({format:"fabric1.balance.v1",result:{first:160,last:320,scope:"depot.east",also:["depot.west"]}});
  expect(record.result.totals.delta).toBeCloseTo(65.0735,3);
  expect(record.result.entries).toHaveLength(8);
  const csv=await download("CSV");
  expect(csv.toString("utf8").trim().split(/\r?\n/g)).toHaveLength(162);
  const check=async(buffer:Buffer)=>field("Select balance record").setInputFiles({name:"record.json",mimeType:"application/json",buffer});
  await check(data);
  await expect(app.getByRole("status")).toContainText("Exact match");
  await check(Buffer.from(data.toString("utf8").replace('"steps":160','"steps":161')));
  await expect(app.getByRole("status")).toContainText("Mismatch");
  await button("Remove depot.west").click();
  await panel(false);
  await expect(totals).toContainText("+40.392");
  await button("Full run").click();
  await expect(app.locator(".sb-caption")).toContainText("560 steps");
  await ui.getByRole("navigation",{name:"System boundary"}).getByRole("button",{name:"Motor exchange"}).click();
  await expect(app.locator(".sb-caption")).toContainText("17 stores");
  await shot("return");
});

test("uses one quantity per inventory and follows a delayed port to the model",async({page})=>{
  const {app,button,shot}=await balance(page,1440,"water");
  await expect(app.locator(".sb-metrics")).toContainText("-120");
  await button("Isolate delivery").click();
  await button("Transfers").click();
  await expect(app.locator("tbody")).toContainText("receive");
  await button("Stores").click();
  await button("Locate in model").click();
  await expect(button("Map")).toHaveAttribute("aria-pressed","true");
  await button("Balance").click();
  await shot("back");
});
