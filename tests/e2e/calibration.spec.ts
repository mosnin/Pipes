import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function open(page:Page,width:number,example="cooling") {
  const errors:string[]=[];
  page.setDefaultTimeout(19000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push(req.url());});
  await page.setViewportSize({width,height:width<600?844:1000});
  await page.addInitScript((theme)=>localStorage.setItem("theme",theme),width===1280?"light":"dark");
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+example+"&view=calibration",
    {timeout:80000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:65000});
  const by=(name:string)=>ui.getByRole("button",{name,exact:true});
  async function shot(label:string) {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/calibration-"+label+"-"+width+".png",animations:"disabled"});
  }
  return {ui,by,shot,facts:ui.locator(".fit-counts")};
}

for(const width of [1440,390]) test("fits two signals against reserved traces and explains the result at "+width,async({page})=>{
  test.setTimeout(110000);
  const {ui,by,shot,facts}=await open(page,width);
  await expect(facts.locator("strong")).toHaveText(["9","2","88","58"]);
  await shot("setup");
  await by("Fit parameters").click();
  await expect(ui.locator(".fit-graph")).toBeVisible({timeout:38000});
  await expect(facts.locator("strong")).toHaveText(["66","22","1 / 9","3 / 3"]);
  const side=ui.locator(".fit-side");
  await expect(side).toContainText("Set 4 · Selected");
  await expect(side).toContainText("Confirmed");
  await expect(side).toContainText("0.0735 K");
  await expect(ui.getByLabel("Trace",{exact:true})).toContainText("Reserved 1");
  await expect(ui.locator(".fit-dot")).toHaveCount(11);
  expect(await ui.locator(".fit-controls button").evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().right<=innerWidth))).toBeTruthy();
  await shot("readings");
  if(width<600) {
    await by("View metrics").click();
    await expect(side.getByText("Root mean square error")).toBeInViewport();
    await shot("metrics");
    await by("Back to trace").click();
  }
  await by("Residuals").click();
  await expect(ui.locator(".fit-stem")).toHaveCount(11);
  await shot("residuals");
  await by("Error by prediction").click();
  await expect(ui.locator(".fit-stem")).toHaveCount(0);
  await expect(ui.locator(".fit-bound")).toHaveCount(2);
  await by("Show readings").click();
  await by("Inspect reading 2").click();
  await expect(ui.locator(".fit-cursor-values")).toContainText("0.1 hour");
  await by("Next").click();
  await expect(by("Inspect reading 3")).toHaveAttribute("aria-pressed","true");
  await by("Hide readings").click();
  await ui.getByLabel("Measured signal",{exact:true}).click();
  await page.getByRole("menuitemradio",{name:/Heat removed/}).click();
  await expect(side).toContainText("0.14867");
  const csv=page.waitForEvent("download");
  await by("Export residuals").click();
  const text=(await readFile(await (await csv).path(),"utf8")).trim().split("\n");
  expect(text).toHaveLength(12);
  expect(text[1]).toMatch(/^V1,0\.05,/);
  await by("Inspect Set 1").click();
  await expect(side).toContainText("Design only");
  await ui.getByLabel("Trace",{exact:true}).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await by("Return to selection").click();
  await by("Decision log").click();
  await expect(ui).toContainText("Passed reserved conditions");
  await by("Export evidence").click();
  const file=page.waitForEvent("download");
  await by("Study · 58 runs").click();
  const raw=await readFile(await (await file).path(),"utf8"),record=JSON.parse(raw);
  expect(record.format).toBe("fabric1.evidence.v5");
  expect(record.calibration.traces).toHaveLength(4);
  expect(record.cases.at(-1).predicted).toHaveLength(22);
  expect(raw).not.toContain("loop.removed");
  await by("Calibration").click();
  await by("Apply fitted values").click();
  await expect(ui).toContainText("Applied fitted settings");
  await by("Undo").click();
  await shot("undo");
});

test("imports aligned data, leaves an ambiguous baseline in place and supports raw input recovery",async({page})=>{
  test.setTimeout(110000);
  const {ui,by,shot,facts}=await open(page,1280);
  const field=ui.getByLabel("Observed readings"), original=await field.inputValue();
  const upload=ui.getByLabel("Choose trace file");
  await upload.setInputFiles({name:"changed.csv",mimeType:"text/csv",buffer:Buffer.from(original.replace("[k]","[f]"))});
  await expect(ui.locator(".fit [role=alert]")).toContainText("header");
  await expect(field).toHaveValue(original);
  await upload.setInputFiles({name:"aligned.tsv",mimeType:"text/tab-separated-values",buffer:Buffer.from(original.replaceAll(",","\t"))});
  await expect(field).toHaveValue(original.replaceAll(",","\t"));
  await by("Edit JSON").click();
  const spec=ui.getByLabel("Calibration JSON");
  const parsed=JSON.parse(await spec.inputValue());
  await by("Discard JSON").click();
  await field.fill("");
  await by("Edit JSON").click();
  await expect(spec).toBeVisible();
  await spec.fill("{}");
  await by("Fit parameters").click();
  await expect(ui.locator(".fit [role=alert]")).toContainText("calibration");
  parsed.calibration.traces=parsed.calibration.traces.map(()=>[[0,293.15,0]]);
  await spec.fill(JSON.stringify(parsed));
  await by("Fit parameters").click();
  await expect(ui.locator(".fit-graph")).toBeVisible({timeout:38000});
  await expect(facts.locator("strong")).toHaveText(["6","2","9 / 9","3 / 3"]);
  const side=ui.locator(".fit-side");
  await expect(side).toContainText("The original settings ranked first");
  await expect(by("Apply fitted values")).toHaveCount(0);
  await shot("ambiguous");
});
