import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function open(page:Page,width:number,example="pumping") {
  const errors:string[]=[];
  page.setDefaultTimeout(19000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push(req.url());});
  await page.setViewportSize({width,height:width<600?844:1000});
  await page.addInitScript((theme)=>localStorage.setItem("theme",theme),width===1280?"light":"dark");
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+example+"&view=architecture",
    {timeout:80000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:65000});
  const by=(name:string)=>ui.getByRole("button",{name,exact:true});
  async function shot(label:string) {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/architecture-"+label+"-"+width+".png",animations:"disabled"});
  }
  return {ui,by,shot,facts:ui.locator(".arch-counts")};
}

for (const width of [1440,390]) test("compares nested implementations and validates the chosen design at "+width,async({page})=>{
  test.setTimeout(110000);
  const {ui,by,shot,facts}=await open(page,width);
  await expect(facts.locator("strong")).toHaveText(["3","64","54","112"]);
  await ui.locator(".arch-scope").last().click();
  await expect(ui.locator(".arch-branch")).toContainText("Pump 3");
  await shot("setup");
  await by("Search designs").click();
  await expect(ui.locator(".arch-chart")).toBeVisible({timeout:37000});
  await expect(facts.locator("strong")).toHaveText(["54 / 54","4","2","Design 40"]);
  const side=ui.locator(".arch-detail");
  await expect(side).toContainText("Confirmed");
  await expect(side).toContainText("3.103%");
  await expect(side).toContainText("307.6");
  await expect(side).toContainText("13 units");
  await shot("result");
  await by("Inspect Design 41").click();
  await expect(side).toContainText("0.7778%");
  await expect(side).toContainText("Screening only");
  await expect(side).not.toContainText("Reserved 1");
  await by("Return to selection").click();
  await side.locator("summary").last().click();
  await expect(side).toContainText("12 / 13 kW");
  await shot("chosen");
  await by("Passing").click();
  await expect(ui.locator("button.arch-row")).toHaveCount(4);
  await by("All").click();
  await expect(ui.locator("button.arch-row")).toHaveCount(10);
  await by("Next").click();
  await expect(by("Inspect Design 10")).toBeVisible();
  await by("Decision log").click();
  await expect(ui).toContainText("Passed reserved conditions");
  await by("Export evidence").click();
  const file=page.waitForEvent("download");
  await by("Study · 112 runs").click();
  const record=JSON.parse(await readFile(await (await file).path(),"utf8"));
  expect(record.format).toBe("fabric1.evidence.v4");
  expect(record.architecture.frontier).toEqual([40,41]);
  expect(record.architecture.designs[40]).toMatchObject({cost:13,choices:[2,2,1]});
  expect(record.cases).toHaveLength(112);
  await by("Architecture").click();
  await by("Apply selection as draft").click();
  await expect(ui).toContainText("11 systems");
  await by("Undo").click();
  await expect(ui).toContainText("7 systems");
  await shot("undo");
});

test("edits a library and rechecks a fixed selection on changed operating conditions",async({page})=>{
  test.setTimeout(125000);
  const {ui,by,facts,shot}=await open(page,1280);
  await by("Edit alternatives").click();
  await ui.getByLabel("Implementation ID").fill("reserve");
  await by("Add alternative").click();
  await ui.getByLabel("reserve at east.pump").check();
  await expect(ui.getByLabel("reserve at east.pump")).toBeChecked();
  await expect(ui.getByLabel("reserve at east",{exact:true})).toBeDisabled();
  await shot("editor");
  await by("Apply library").click();
  await expect(facts.locator("strong").nth(1)).toHaveText("80");
  await by("Edit alternatives").click();
  await by("Remove reserve").click();
  await by("Apply library").click();
  await expect(facts.locator("strong").nth(1)).toHaveText("64");
  await ui.getByLabel("Optimize for").click();
  await page.getByRole("menuitemradio",{name:"Lowest failure probability"}).click();
  await by("Run comparison").click();
  await expect(facts.locator("strong").last()).toHaveText("Design 41",{timeout:34000});
  await expect(ui.locator(".arch-detail")).toContainText("Confirmed");
  await by("Configure search").click();
  await ui.getByLabel("Reserved value 1.1").fill("61");
  await by("Run comparison").click();
  await expect(ui).toContainText("Each case must be distinct");
  await ui.getByLabel("Reserved value 1.1").fill("71");
  await by("Run comparison").click();
  const side=ui.locator(".arch-detail");
  await expect(side).toContainText("Unconfirmed",{timeout:34000});
  await expect(facts.locator("strong").last()).toHaveText("Design 41");
  await expect(side).toContainText("Reserved 1 · Failed");
  await by("Configure search").click();
  await ui.getByLabel("Trial limit").fill("16");
  await by("Search designs").click();
  await expect(facts).toContainText("Partial search",{timeout:25000});
  await shot("partial");
});
