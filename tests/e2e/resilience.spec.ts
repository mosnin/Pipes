import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function open(page:Page,width:number,query="supply&view=resilience") {
  const errors:string[]=[];
  page.setDefaultTimeout(38000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push("API access");});
  await page.setViewportSize({width,height:width<600?844:980});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1280?"light":"dark");
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+query,
    {timeout:85000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:70000});
  const by=(name:string)=>ui.getByRole("button",{name,exact:true});
  async function shot(label:string) {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    const root=ui.locator(".rr");
    if(await root.count())expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/resilience-"+label+"-"+width+".png",animations:"disabled"});
  }
  async function download(name:string) {
    const file=page.waitForEvent("download");
    await by(name).click();
    return readFile(await (await file).path(),"utf8");
  }
  return {ui,by,shot,download,summary:ui.locator(".rr-summary")};
}

for(const width of [1440,390]) test("challenges the winner and records a fresh comparison at "+width,async({page})=>{
  test.setTimeout(210000);
  const {ui,by,shot,download,summary}=await open(page,width);
  await expect(summary).toContainText("Design 3",{timeout:75000});
  await expect(summary).toContainText("Confirmed");
  await expect(ui.locator(".rr-chart")).toContainText("2.0082×");
  await expect(ui.locator(".rr-chart")).toContainText("All 5 designs");
  await shot("result");
  const time=ui.getByRole("slider",{name:"Replay time"});
  await by("Deadline").click();
  await expect(time).toHaveAttribute("aria-valuetext",/^12 day/);
  await by("Mix −").click();
  await expect(ui.locator(".rr-result aside")).toContainText("-9.2779");
  await by("Challenge 2 · Design 3").click();
  await expect(ui.locator(".rr-chart")).toContainText("1.8202×");
  const csv=await download("CSV");
  expect(csv.split("\n")).toHaveLength(562);
  expect(csv.split("\n")[0]).toBe("time,design_3,baseline");
  await by("Case 2 · 1.5116×").click();
  await expect(ui.locator(".rr-chart")).toContainText("2.6089×");
  await shot("reserved");
  await by("Design 2").click();
  await expect(ui.locator(".rr-chart")).toContainText("1.9979×");
  const proof=await download("Lean proof");
  expect(proof).toContain("def chosen : List Row := [(3,7)]");
  expect(proof).not.toContain("sorry");
  await by("Prepare test").click();
  await expect(ui.locator(".rr-plan")).toContainText("10 simulations");
  await expect(ui).toContainText("cannot confirm");
  await by("Cancel").click();
  const request=JSON.parse(await download("Download request"));
  expect(request.resilience.design).toHaveLength(3);
  await by("Decision log").click();
  await expect(ui.getByText("Resilience search",{exact:true})).toBeVisible();
  await expect(ui).not.toContainText("Failure probability");
  await by("Compare responses").click();
  await by("Export evidence").click();
  const raw=await download("Study · 118 runs");
  const packet=JSON.parse(raw);
  expect(packet).toMatchObject({format:"fabric1.evidence.v6",selected:3,confirmed:true,resilience:{
    initial:3,status:"clear",simulations:118,history:[{candidate:2,counterexample:true,added:[3,4]},{candidate:3,counterexample:false}]}});
  expect(packet.cases).toHaveLength(58);
  expect(packet.resilience.vectors).toHaveLength(7);
  expect(raw).not.toMatch(/market|factory|depot|supplier|orders|replenishment/i);
  if(width===1440) {
    await by("Save system first").click();
    await by("Record experiment").click();
    await by("Recheck results").click();
    await expect(ui).toContainText("Matched 58 cases",{timeout:49000});
    await shot("evidence");
    await by("Create review system").click();
    const origin=page.getByRole("region",{name:"Review evidence"});
    await expect(origin).toContainText("118 simulations",{timeout:50000});
    await shot("review");
  } else {
    await by("Inspect resilience").click();
    await by("Apply as draft").click();
    await expect(ui).toContainText("Applied design 3");
    await shot("draft");
  }
});

test("carries a signed mix forward, blocks validation leakage and holds the last counterexample",async({page})=>{
  test.setTimeout(180000);
  const {ui,by,shot,summary}=await open(page,1280,"supply&view=response");
  await by("Compare designs").click();
  await expect(ui).toContainText("Starting with the signed mix");
  await expect(ui.locator(".rr-plan")).toContainText("118 simulations");
  await ui.getByLabel("Max rounds",{exact:true}).fill("3");
  await expect(by("Run search")).toBeDisabled();
  await expect(ui.locator(".rr-plan")).toContainText("128");
  await ui.getByLabel("Max rounds",{exact:true}).fill("1");
  await by("Designs").click();
  await expect(ui.getByLabel(/^Values 2/)).toHaveValue("1.35");
  await shot("controls");
  await by("Shocks").click();
  await ui.getByLabel("Reserved 1 source 3",{exact:true}).fill("0");
  await expect(by("Run search")).toBeDisabled();
  await expect(ui.locator(".rr-plan")).toContainText("different disturbance");
  await ui.getByLabel("Reserved 1 source 3",{exact:true}).fill("6");
  await by("JSON").click();
  const input=ui.getByLabel("Experiment request",{exact:true});
  const spec=JSON.parse(await input.inputValue());
  expect(spec.resilience.design[1][0]).toBeCloseTo(9.424308,5);
  await input.fill("{");
  await expect(by("Run search")).toBeDisabled();
  await input.fill(JSON.stringify(spec,null,2));
  await by("Criteria").click();
  await shot("budget");
  await by("Run search").click();
  await by("Stop").click();
  await by("Run search").click();
  await expect(summary).toContainText("Design 2",{timeout:45000});
  await expect(summary).toContainText("Unresolved");
  await expect(by("Apply as draft")).toHaveCount(0);
  await expect(ui).toContainText("last challenge failed");
  await shot("hold");
  await by("Edit search").click();
  await by("Use fixed tests").click();
  await by("Run search").click();
  await expect(summary).toContainText("Confirmed",{timeout:43000});
  await expect(ui).toContainText("Only the supplied cases");
  await shot("fixed");
});
