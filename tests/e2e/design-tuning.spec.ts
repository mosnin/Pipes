import {expect,test,type Page} from "@playwright/test";
import {readFile} from "node:fs/promises";

async function open(page:Page,width:number,url:string){
  test.setTimeout(245000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push("Unexpected network action");});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.setViewportSize({width,height:width>500?950:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+url+"&view=tuning",{timeout:90000,waitUntil:"domcontentloaded"});
  const studio=page.locator(".studio"),app=studio.locator(".tu");
  await expect(studio).toHaveAttribute("data-ready","true",{timeout:65000});
  const by=(name:string)=>app.getByRole("button",{name,exact:true});
  const ready=()=>expect(app).toHaveAttribute("aria-busy","false",{timeout:75000});
  const check=async(label:string)=>{
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/design-tuning-"+label+"-"+width+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    expect(await app.locator(".tu-form,.tu-layout,.tu-outcome,.tu-entry,.tu-cell,.tu-findings,.tu-option,.tu-grid,.tu-tests,.tu-round,.tu-matrix,.tu-line,.tu-main,.tu-settings")
      .evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className))).toEqual([]);
    expect(await app.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  };
  const run=async(status:string)=>{
    await by("Run search").click();
    await ready();
    await expect(app.locator(".tu-outcome")).toHaveAttribute("data-status",status);
  };
  const download=async(label:string)=>{
    const file=page.waitForEvent("download");
    await by(label).click();
    return JSON.parse(await readFile(await (await file).path(),"utf8"));
  };
  await ready();
  return {studio,app,by,ready,check,run,download};
}

for(const width of [1440,390,1024,320])test("holds the full crane load and tests a fresh midpoint at "+width,async({page})=>{
  const {studio,app,by,check,run,download}=await open(page,width,"crane");
  await expect(app.locator(".tu-entry")).toHaveCount(4);
  await check("inputs");
  await by("Edit policy.drag").click();
  await expect(app.getByLabel("Decrease by")).toHaveValue("70");
  await check("bounds");
  await by("Done").click();
  await run("held");
  await expect(by("Apply to draft")).toHaveCount(0);
  await expect(app.locator(".tu-summary strong").nth(1)).toHaveText("2 / 4");
  await by("Inspect Full load half step").click();
  await expect(app.locator(".tu-findings")).toContainText("Integrated load error");
  await check("miss");
  await by("Use for design").click();
  await expect(app.locator(".tu-promoted")).toContainText("Full load");
  await by("Reserve midpoint").click();
  await expect(by("Edit case Midpoint 1")).toBeVisible();
  await check("design");
  await run("eligible");
  await expect(app.locator(".tu-summary strong").nth(1)).toHaveText("6 / 6");
  await expect(app.locator(".tu-cell")).toHaveCount(6);
  await app.locator(".tu-changes summary").click();
  await expect(app.locator(".tu-changes")).toContainText("policy.lead");
  await check("changes");
  await app.locator(".tu-changes summary").click();
  await check("clear");
  await by("Rounds").click();
  await by("Review round 4").click();
  await app.locator(".tu-proof summary").click();
  await check("trace");
  if(width===1440){
    const data=await download("Export review");
    expect(data.expected).toMatch(/^ftn_[0-9a-f]{64}$/);
    expect(data.request.design[0].values[0].value).toBe(16);
    expect(data.request.reserved[0].values[0].value).toBe(14);
    const packet=await download("Metrics JSON");
    expect(packet).toMatchObject({format:"fabric1.tuning-metrics.v1",eligible:true,
      external_action_authorized:false,goals:5,axes:4,design:2,held_out:1});
    expect(packet.cases.map((c:number[])=>c[3])).toEqual([5,5,5,5,5,5]);
    expect(JSON.stringify(packet)).not.toMatch(/load|gain|policy|crane|ftn_/i);
  }
  if(await by("Inputs").isVisible())await by("Inputs").click();
  await by("Settings").click();
  await app.getByLabel("Maximum rounds").fill("1");
  await expect(by("Apply to draft")).toHaveCount(0);
  await by("Restore last review").click();
  await by("Apply to draft").click();
  await expect(app).toHaveCount(0);
  await expect(studio).toContainText("Integrated load error");
});

test("edits shared limits and exports joint clearances",async({page})=>{
  const {app,by,check,run,download}=await open(page,1440,"packing");
  await by("Edit east.pack.limit").click();
  await expect(app.locator(".tu-entry").first()).toContainText("west.pack.limit");
  await check("family");
  await run("eligible");
  await check("packing");
  const data=await download("Export review");
  expect(data.deltas).toEqual([2.5,4]);
  await by("Targets").click();
  await by("Add target").click();
  await expect(app.getByLabel("Maximum",{exact:true})).toBeVisible();
  await expect(by("Apply to draft")).toHaveCount(0);
  await by("Remove").click();
  await by("Cases").click();
  await expect(by("Add reserved case")).toBeDisabled();
  await expect(app).toContainText("Every available input");
  await by("Settings").click();
  await by("Edit carrier.limit").click();
  await by("Remove setting").click();
  await by("Cases").click();
  await by("Add reserved case").click();
  await app.getByLabel("Case name").fill("Alternate inlet");
  await expect(by("Edit case Alternate inlet")).toBeVisible();
  await check("case-form");
  const openFile=(json:unknown)=>app.getByLabel("Check a tuning review").setInputFiles({
    name:"design.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(json))
  });
  await openFile({...data,deltas:[2,2]});
  await expect(app.getByRole("alert")).toContainText("does not match",{timeout:45000});
  await expect(by("Apply to draft")).toHaveCount(0);
  await expect(by("Edit case Alternate inlet")).toBeVisible();
  await openFile(data);
  await expect(app.getByRole("status")).toContainText("Rechecked",{timeout:45000});
  await expect(app.locator(".tu-outcome")).toHaveAttribute("data-status","eligible");
  await expect(by("Edit carrier.limit")).toBeVisible();
  await expect(by("Apply to draft")).toBeVisible();
  await check("rechecked");
});
