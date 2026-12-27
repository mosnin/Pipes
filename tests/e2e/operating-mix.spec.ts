import {expect,test} from "@playwright/test";
import {readFileSync} from "node:fs";

for(const width of [1440,390,320,1280])test("replays a nested failure, tests the operating range and verifies a new draft at "+width,async({page})=>{
  test.setTimeout(170000);
  page.setDefaultTimeout(25000);
  const errors:string[]=[];
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  page.on("pageerror",e=>errors.push(e.message));
  await page.setViewportSize({width,height:width>1000?1030:844});
  await page.addInitScript(w=>localStorage.setItem("theme",w===1280?"light":"dark"),width);
  const base=(process.env.FABRIC1_PREVIEW??"/preview")+"#/evaluations";
  await page.goto(base+"?example=recovery&view=stress",{timeout:95000});
  const btn=(name:string)=>page.getByRole("button",{name,exact:true});
  const go=(name:string)=>page.getByRole("link",{name,exact:true});
  const field=(name:string)=>page.getByRole("spinbutton",{name,exact:true});
  const create=btn("Create checked draft");
  const summary=page.getByText(/Inspect a proposed failure/);
  await expect(page.getByRole("heading",{name:"More evidence needed"})).toBeVisible({timeout:65000});
  const shift=field("Shift (pp)");
  async function capture(stage:string,selector:string){
    await page.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(resolve));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/range-"+stage+"-"+width+".png",animations:"disabled"});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const excess=await page.locator(".mix-layout,.mix-table,.mix-body,.mix-path,.mix-track-row,.mix-proof,.mix-decision,.mix-actions").evaluateAll(
      rows=>rows.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    expect(excess).toEqual([]);
  }
  await expect(create).toBeDisabled();
  await expect(page.getByText("Path 2 limits the range")).toBeVisible();
  await expect(page.getByLabel("Inspect path")).toContainText("field");
  await capture("map",".mix-diagram");
  const [d]=await Promise.all([page.waitForEvent("download"),btn("Export study").click()]);
  const file=JSON.parse(readFileSync(await d.path(),"utf8"));
  expect(file).toMatchObject({format:"fabric1.operating-range.v1",kind:"simulation",proof:{
    verdict:"uncertain",cells:12,gains:0,losses:0,mix:[70,20,10],shift:15,proposed:{path:2,shiftLimit:10}}});
  expect(file.proof.expected).toMatch(/^[0-9a-f]{64}$/);
  await btn("Current").click();
  await expect(page.getByText("Current schedule",{exact:true})).toBeVisible();
  await btn("Proposed").click();
  await btn("All mixes").click();
  await expect(page.getByRole("heading",{name:"Target missed"})).toBeVisible();
  await expect(shift).toHaveValue("100");
  await expect(create).toBeDisabled();
  await capture("miss",".mix-path");
  await shift.fill("0");
  await expect(page.getByRole("heading",{name:"Target supported"})).toBeVisible();
  await expect(create).toBeEnabled();
  await field("Slow (%)").fill("100");
  await expect(field("Outage (%)")).toHaveValue("0");
  await expect(create).toBeDisabled();
  const chart=page.locator(".mix-diagram");
  await chart.scrollIntoViewIfNeeded();
  const box=(await chart.boundingBox())!;
  await chart.click({position:{x:box.width*.89,y:box.height*.90}});
  await expect(field("Outage (%)")).toHaveValue(/^(99|100)$/);
  await btn("Reset").click();
  await expect(shift).toHaveValue("15");
  await page.getByLabel("Inspect path").click();
  await page.getByRole("menuitemradio",{name:/Path 1/}).click();
  await expect(page.getByLabel("Inspect path")).toContainText("remote");
  await btn("Limiting path").click();
  await summary.click();
  await expect(page.getByText(/Fastest recovery/)).toContainText("Find field technician");
  const timeline=page.getByRole("list",{name:"Proposed case timeline"});
  await expect(timeline.getByRole("listitem")).toHaveCount(7);
  await expect(timeline).toContainText("Collect error history · 2");
  await expect(timeline).toContainText("Retry");
  await expect(page.getByText(/Scheduled finish/)).toContainText("past the deadline");
  await expect(page.getByText(/Fastest recovery/)).toContainText("left.");
  await capture("case",".mix-track-list");
  if(width===320||width===1440){
    await go("Locate task").click();
    await expect(page.getByRole("region",{name:"System structure"})).toContainText("Approve repair brief");
    await expect(page.getByText("Back to version",{exact:true})).toBeVisible();
    await page.goBack();
    await expect(shift).toHaveValue("15");
  }
  await btn("Use supported shift").click();
  await expect(shift).toHaveValue("10");
  await expect(create).toBeEnabled();
  await capture("pass",".mix-decision");
  await create.click();
  const recheck=go("Recheck source study");
  await expect(recheck).toBeVisible();
  await capture("candidate",".mix-proof");
  const saved=await recheck.getAttribute("href");
  await recheck.click();
  await expect(page.getByText("Saved study reproduced")).toBeVisible();
  await expect(shift).toHaveValue("10");
  await btn("All mixes").click();
  await expect(page.getByText(/Exploring a different range/)).toBeVisible();
  await btn("Restore saved range").click();
  await expect(shift).toHaveValue("10");
  if(width===1440){
    await page.goto(new URL(saved!.replace("shift=10","shift=30"),page.url()).href);
    await expect(page.getByText(/The saved study did not match/)).toBeVisible();
    await btn("Use supported shift").click();
    await expect(create).toBeDisabled();
  }
  expect(errors).toEqual([]);
});
