import {expect,test,type Page} from "@playwright/test";
import {readFile} from "node:fs/promises";
import {chooseOption} from "./choose-option";

async function open(page:Page,width:number,url:string){
  test.setTimeout(190000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push("Unexpected network action");});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.setViewportSize({width,height:width>500?950:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+url,{waitUntil:"domcontentloaded"});
  const studio=page.locator(".studio"),app=studio.locator(".sv");
  await expect(studio).toHaveAttribute("data-ready","true",{timeout:65000});
  const by=(name:string)=>app.getByRole("button",{name,exact:true});
  const ready=()=>expect(app).toHaveAttribute("aria-busy","false",{timeout:75000});
  const check=async(label:string)=>{
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/sensitivity-"+label+"-"+width+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    expect(await app.locator(".sv-target,.sv-body,.sv-custom,.sv-index,.sv-detail,.sv-row,.sv-trial,.sv-readout,.sv-plot,.sv-review,.sv-summary,.sv-cases,.sv-track,.sv-pair")
      .evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className))).toEqual([]);
    expect(await app.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  };
  async function inspect(path:string){
    await app.getByRole("searchbox",{name:"Find a setting"}).fill(path);
    await by("Inspect "+path).click();
    await ready();
    await expect(app.locator(".sv-detail")).toBeVisible();
  }
  return {studio,app,by,ready,check,inspect};
}

for(const width of [1440,390,1024,320])test("traces peak current and refuses the tracking regression at "+width,async({page})=>{
  const {studio,app,by,ready,check,inspect}=await open(page,width,"drive&view=checks");
  await studio.getByRole("button",{name:/^Sensitivity of Peak current in /}).click();
  await ready();
  await expect(app.locator(".sv-readout")).toContainText("64.019 A");
  await expect(app.locator(".sv-row")).toHaveCount(10);
  await check("ranking");
  await inspect("control.regulator.kp");
  await expect(app.locator(".sv-summary strong")).toHaveText(["+122.21","+118.43","Both directions agree"]);
  await app.locator(".sv-bin").first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(app.locator(".sv-bin").nth(1)).toHaveAttribute("aria-pressed","true");
  await expect(app.locator(".sv-time")).toContainText("Net");
  await check("slope");
  await app.getByLabel("Add to setting").fill("-0.08");
  await by("Test change").click();
  await ready();
  await expect(app.locator(".sv-review")).toHaveAttribute("data-state","blocked");
  await expect(app.locator(".sv-review")).toContainText("55.292 A");
  await expect(app.locator(".sv-review")).toContainText("Missed Tracking error");
  await expect(app.locator(".sv-review tbody tr")).toHaveCount(8);
  await expect(by("Apply to draft")).toHaveCount(0);
  await expect(app.locator(".sv-change[data-status=lost]")).toContainText("Tracking error");
  await expect(app.locator(".sv-change[data-status=met]")).toContainText("Peak current");
  await check("blocked");
  if(await app.locator(".sv-tabs").isVisible()){
    await app.getByRole("navigation",{name:"Sensitivity view"}).getByRole("button",{name:"Replays"}).click();
    await app.locator(".sv-tabs").evaluate(n=>n.scrollIntoView({block:"start"}));
  }
  await expect(app.locator("button.sv-pair")).toHaveCount(8);
  await check("comparison");
  await by("Compare thermal half step").click();
  await expect(app.locator(".sv-findings")).toContainText("thermal · Half step");
  await by("Review Base original step").click();
  if(width===1440){
    await app.getByText("Check the estimate",{exact:true}).click();
    const download=page.waitForEvent("download");
    await by("Export review").click();
    const data=JSON.parse(await readFile(await (await download).path(),"utf8"));
    expect(data.expected).toMatch(/^fsg_[0-9a-f]{64}$/);
    expect(data.trial.cases).toHaveLength(8);
    expect(data.draft).toBeUndefined();
    expect(data.check.pairs).toHaveLength(2);
    const file=page.waitForEvent("download");
    await by("Metrics JSON").click();
    const packet=JSON.parse(await readFile(await (await file).path(),"utf8"));
    expect(packet.format).toBe("fabric1.sensitivity-metrics.v1");
    expect(packet.trial.cases).toHaveLength(8);
    expect(packet.trial.planned).toBe(8);
    expect(JSON.stringify(packet)).not.toContain("motor");
    await check("probes");
    await by("Review thermal half step").click();
    await expect(app.locator(".sv-findings")).toContainText("thermal · Half step");
    await by("Review Base original step").click();
    await by("Trace Tracking error on the base system").click();
    await ready();
    await expect(app.locator(".sv-readout")).toContainText("Tracking error");
    await expect(app.locator(".sv-detail")).toContainText("control.regulator.kp");
    await expect(app.locator(".sv-review")).toHaveCount(0);
  }
});

for(const width of [1366,390])test("separates a peak tie from the final header and applies both copies at "+width,async({page})=>{
  const {studio,app,by,ready,check,inspect}=await open(page,width,"tanks&view=sensitivity");
  await ready();
  await by("Definition").click();
  await ready();
  await inspect("east.initial_volume");
  await expect(app.locator(".sv-detail")).toContainText("321 samples share this value");
  await expect(app.locator(".sv-summary")).toContainText("Directions or peak times disagree");
  await app.getByText("Contributions by copy",{exact:true}).click();
  await expect(app.locator(".sv-members tbody tr")).toHaveCount(2);
  await check("tie");
  await chooseOption(app.getByLabel("Measurement",{exact:true}),"custom");
  await ready();
  await expect(app.locator(".sv-readout")).toContainText("Final");
  await check("custom");
  await inspect("east.initial_volume");
  await expect(app.locator(".sv-summary")).toContainText("Both directions agree");
  await app.getByLabel("Change per copy").fill("0.25");
  await by("Test change").click();
  await ready();
  await expect(app.locator(".sv-review")).toHaveAttribute("data-state","clear");
  await expect(app.locator(".sv-review")).toContainText("100.05 m³");
  await check("clear");
  await by("Apply to draft").click();
  const row=studio.locator(".st-measure").filter({hasText:"Header ceiling"});
  await expect(row).toContainText("100.13 m³");
  await studio.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(studio.locator(".st-measure").filter({hasText:"Header ceiling"})).toContainText("100 m³");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
