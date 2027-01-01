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
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  async function shot(label:string) {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/observation-"+label+"-"+width+".png",animations:"disabled"});
  }
  return {ui,by,shot,facts:ui.locator(".dm-totals")};
}

for(const width of [1440,390,1280,780]){
  test("dispatches a verified measurement policy at "+width,async({page})=>{
    test.setTimeout(168000);
    const {ui,by,shot,facts}=await open(page,width);
    const manual=width!==390, hold=width===1280, decline=width===780;
    await expect(facts).toBeVisible();
    if(manual) {
      await ui.getByLabel(/^Observed value/).fill("301.5");
      await by("Record reading").click();
    }
    await by("Create system").click();
    const setup=page.getByRole("region",{name:"Create measurement system"});
    if(manual)await expect(setup).toContainText("stay here");
    await by("Save source").click();
    await by("Draft measurement system").click();
    const plan=page.getByRole("region",{name:"Measurement plan"});
    await expect(plan).toContainText("4 models · 8 paths",{timeout:45000});
    await expect(plan).toContainText("At most 3 credits");
    await expect(by("Start project")).toHaveCount(0);
    const viewport=page.locator(".plan-viewport");
    await expect(viewport).toBeVisible();
    await expect.poll(()=>viewport.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await shot("draft");
    if(manual){
      const [download]=await Promise.all([page.waitForEvent("download"),by("Export measurements").click()]);
      const file=JSON.parse(await readFile(await download.path(),"utf8"));
      expect(file).toMatchObject({format:"fabric1.decision.v1",spec:{budget:3},readings:[]});
      expect(file.source).toMatch(/^fs_[0-9a-f]{64}$/);
      expect(file.spec.worlds).toHaveLength(4);
    }
    for(const step of ["Run evaluation","Publish this version","Confirm publication","Start project"])await by(step).click();
    await expect(by("Claim task")).toBeVisible();
    await expect(plan).toContainText("0 / 3 credits");
    const form=(n:string)=>page.getByLabel(n,{exact:true});
    const report=async(index:number,value:string)=>{
      await by("Claim task").click();
      await expect(page.getByLabel("Select route")).toHaveCount(0);
      await expect(by("Submit reading")).toBeDisabled();
      await form("Independent trial ID").fill("session_"+index);
      await form("Evidence reference").fill("record_"+index);
      await form("Measurement value").fill(value);
      await form("Actual cost (USD)").fill("0.003");
      await shot("reading-"+index);
      await by("Submit reading").click();
      await expect(plan).toContainText("record_"+index);
    };
    if(manual) {
      await report(1,hold?"303":decline?"305":"301.5");
      await expect(plan).toContainText("1 / 3 credits");
      if(hold) {
        await expect(plan).toContainText("No compatible model");
        await expect(page.getByText(/No model explains the reading/).first()).toBeVisible();
        await expect(by("Claim task")).toHaveCount(0);
        await expect(by("Approve")).toHaveCount(0);
        await shot("hold");
        return;
      }
      await expect(plan).toContainText(decline?"Remaining models M2, M3":"Remaining models M1, M4");
      await report(2,decline?"18.68":"4.2");
    }else await by("Simulate team").click();
    await expect(by("Approve")).toBeVisible();
    await expect(plan).toContainText("3 / 3 credits");
    await expect(plan.locator(".obs-readout")).toHaveCount(2);
    await expect(page.locator(".cloud-panel").last()).toContainText(manual?decline?"Review A3":"Review A4":"Review A1");
    await form("Decision notes").fill(decline?"No second record on file.":"Verified original evidence.");
    await shot("review");
    await by(decline?"Reject":"Approve").click();
    await expect(by("Approve")).toHaveCount(0);
    if(decline) {
      await expect(page.getByText(/Approval rejected/).first()).toBeVisible();
      await expect(page.getByText("Result from",{exact:true})).toHaveCount(0);
    }else{
      await expect(page.getByText("Result from",{exact:true})).toBeVisible();
      await expect(page.getByText("Verified original evidence.",{exact:true}).first()).toBeVisible();
      await expect(page.getByText("merged",{exact:true})).toBeVisible();
    }
    await shot("finished");
  });
}
