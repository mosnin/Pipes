import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function open(page:Page,width:number,example="cooling") {
  const errors:string[]=[];
  page.setDefaultTimeout(19000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push(req.url());});
  await page.setViewportSize({width,height:width<600?844:1000});
  await page.addInitScript((theme)=>localStorage.setItem("theme",theme),width===1280?"light":"dark");
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+example+"&view=decisions",
    {timeout:80000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:65000});
  const by=(name:string)=>ui.getByRole("button",{name,exact:true});
  async function shot(label:string) {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/decisions-"+label+"-"+width+".png",animations:"disabled"});
  }
  return {ui,by,shot,facts:ui.locator(".dm-totals")};
}

for(const width of [1440,390]) test("compares adaptive and fixed test panels, records and replays a decision at "+width,async({page})=>{
  test.setTimeout(105000);
  const {ui,by,shot,facts}=await open(page,width);
  const summary=facts.locator("strong"),review=ui.locator(".dm-aside");
  const read=ui.getByLabel(/^Observed value/);
  await expect(summary).toHaveText(["4 / 4","3","5","3 / 3"]);
  await shot("intervals");
  await by("Inspect test 3").click();
  await expect(read).toHaveAttribute("aria-label",/T1/);
  await by("Show recommendation").click();
  await by("Branches").click();
  await expect(ui.locator(".dm-outcome")).toHaveCount(6);
  await by("Explore range 2").click();
  await expect(ui.locator(".dm-root")).toContainText("Test 2");
  await shot("branches");
  await by("Explore range 1").click();
  await expect(ui.locator(".dm")).toContainText("All remaining models admit");
  await by("Back one level").click();
  await by("Actions").click();
  await expect(ui.locator(".dm-matrix tbody tr")).toHaveCount(4);
  await by("Intervals").click();
  await read.fill("303");
  await by("Record reading").click();
  await expect(review).toContainText("Unexpected reading");
  await expect(by("Export for Information Pro")).toHaveCount(0);
  await by("Undo reading").click();
  await read.fill("301.5");
  await expect(ui.locator(".dm-windows")).toContainText("M1, M4");
  await by("Record reading").click();
  await expect(summary).toHaveText(["2 / 4","2","2","2 / 3"]);
  await expect(by("Simulate reading")).toHaveCount(0);
  await expect(review).toContainText("T2 · Heat removed");
  await by("Checks").first().click();
  await by("Decisions").click();
  await expect(summary).toHaveText(["2 / 4","2","2","2 / 3"]);
  await read.fill("4.2");
  await by("Record reading").click();
  await expect(review).toContainText("load 22.1");
  await expect(review).toContainText("Common action");
  await expect(summary).toHaveText(["1 / 4","0","0","0 / 3"]);
  await shot("common");
  const download=async(label:string)=>{
    const [file]=await Promise.all([page.waitForEvent("download"),by(label).click()]);
    return JSON.parse(await readFile(await file.path(),"utf8"));
  };
  const info=await download("Export for Information Pro");
  expect(info).toMatchObject({schema:"information.decision.v1",histories:{model_4:{signals:{},valid:["action_4"]}}});
  expect(Object.keys(info.histories)).toEqual(["model_4"]);
  expect(JSON.stringify(info)).not.toContain("301.5");
  const data=await download("Export plan");
  expect(data.readings).toEqual([[0,301.5],[1,4.2]]);
  await by("Reset readings").click();
  await by("Simulate reading").click();
  await expect(read).toHaveCount(0);
  await expect(review).toContainText("Synthetic readings");
  await by("Simulate reading").click();
  await expect(review).toContainText("load 19.9");
  await expect((await download("Export plan")).synthetic).toBe(0);
  const file=ui.getByLabel("Choose decision file");
  await file.setInputFiles({name:"record.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
  await expect(review).toContainText("Imported readings");
  await expect(review).toContainText("load 22.1");
  await shot("replayed");
});

test("edits the plan, enforces the budget and explains a decision with indistinguishable models",async({page})=>{
  const {ui,by,shot,facts}=await open(page,1280);
  await by("Edit plan").click();
  const budget=ui.getByLabel("Test budget in credits");
  await budget.fill("2");
  await by("Tests").click();
  await shot("setup");
  await by("Plan tests").click();
  await expect(facts.locator("strong")).toHaveText(["4 / 4","3","5","2 / 2"]);
  await expect(by("Record reading")).toHaveCount(0);
  await by("Change budget").click();
  await budget.fill("3");
  await by("Tests").click();
  await by("Remove Test 3").click();
  await by("Calculate plan").click();
  await expect(ui.locator(".dm-aside")).toContainText("No guaranteed action");
  await expect(ui.locator(".dm")).toContainText("M2, M3 share no compatible action");
  await shot("conflict");
  await by("Edit plan").click();
  await by("JSON").click();
  const entry=ui.getByLabel("Decision JSON");
  const spec=JSON.parse(await entry.inputValue());
  await entry.fill(JSON.stringify({...spec,actions:[spec.actions[0]],target:{...spec.target,min:292,max:310}}));
  await by("Plan tests").click();
  await expect(facts.locator("strong")).toHaveText(["4 / 4","0","0","3 / 3"]);
  await expect(ui.locator(".dm-aside")).toContainText("No more tests");
  await shot("common-all");
});
