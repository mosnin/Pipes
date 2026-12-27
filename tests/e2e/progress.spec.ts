import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function open(page:Page,width:number,sample:string) {
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/")) errors.push("private request");});
  await page.setViewportSize({width,height:width>800?950:844});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+sample+"&view=states&panel=progress");
  const studio=page.locator(".studio");
  await expect(studio).toHaveAttribute("data-ready","true",{timeout:60000});
  const progress=studio.locator(".pr");
  await expect(progress.getByRole("heading",{name:"Recurring checkpoint"})).toBeVisible();
  const button=(name:string)=>studio.getByRole("button",{name,exact:true});
  async function menu(name:string,value:string) {
    await button(name).press("Enter");
    await page.getByRole("menuitemradio",{name:value,exact:true}).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  }
  async function shot(stage:string) {
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/progress-"+stage+"-"+width+".png",animations:"disabled"
    });
  }
  async function proof() {
    const pending=page.waitForEvent("download");
    await button("Proof JSON").click();
    return JSON.parse(await readFile(await (await pending).path(),"utf8"));
  }
  return {studio,button,menu,shot,proof,progress};
}

for(const width of [1440,390,320]) test("preserves external events across repeated transfers and gates edits on a scenario at "+width,async({page})=>{
  const {studio,button,menu,shot,proof,progress}=await open(page,width,"line");
  await expect(progress).toContainText("49 / 169");
  await expect(progress).toContainText("13 events");
  const map=progress.getByRole("group",{name:"State map by events remaining"});
  await expect(map.getByRole("button")).toHaveCount(49);
  await expect.poll(()=>map.evaluate(n=>n.scrollWidth-n.clientWidth)).toBe(0);
  await shot("initial");
  await button("Longest return").click();
  await expect(progress).toContainText("13 events · Checkpoint at S128");
  await button("Next step").press("Enter");
  await expect(progress.locator(".pr-caption")).toContainText("External · S128");
  await map.evaluate(n=>n.scrollIntoView({block:"center"}));
  await shot("map");
  await button("Inspect S0, 11 events left").click();
  await expect(progress.getByRole("heading",{name:"S0 · 11 events remaining"})).toBeVisible();
  await progress.getByRole("spinbutton",{name:"Source state"}).fill("128");
  await button("Start here").click();
  await expect(progress.locator(".pr-options")).toContainText("left.fixture.feed");
  await menu("Control policy","Prioritize short returns");
  await expect(progress.locator(".pr-status")).toHaveText("Scenario on hold");
  await expect(progress.locator(".pr-gate")).toContainText("Missed left.fixture.gauge");
  await expect(button("Apply to draft")).toBeDisabled();
  const fast=await proof();
  expect(fast.candidate).toBeUndefined();
  expect(fast.trial.after.missed).toBe(2);
  await shot("hold");
  await menu("Control policy","Keep optional steps");
  await menu("Checkpoint","Both strokes complete · formed");
  await expect(progress.locator(".pr-status")).toHaveText("Rule conflict");
  await expect(button("Apply to draft")).toHaveCount(0);
  await menu("Checkpoint","Pair transferred · pair");
  const report=await proof();
  expect(report.format).toBe("fabric1.progress.v1");
  expect(report.rank.length).toBe(169);
  expect(report.candidate.definitions[0].protocol.blocks.length).toBe(4);
  expect(report.trial.after).toMatchObject({ok:true,missed:0,blocked:2});
  await button("Review checks").click();
  await expect(progress.getByRole("region",{name:"Proposal checks"})).toBeFocused();
  await button("Apply to draft").click();
  await expect(studio).toContainText("49 of 256 combinations reached");
  await expect(studio).toContainText("4/4 rules passed");
  await button("Progress policy").click();
  await expect(progress.locator(".pr-status")).toHaveText("Already guaranteed");
  await button("Replay scenario").click();
  await expect(studio).toContainText("22 fired · 2 blocked · 0 unavailable");
  await shot("replay");
  if(width>800) {
    await button("Progress policy").click();
    await button("Undo").click();
    await expect(progress.locator(".pr-status")).toHaveText("Ready for review");
    await button("Redo").click();
    await expect(progress.locator(".pr-status")).toHaveText("Already guaranteed");
  }
});

for(const width of [1440,390]) test("shows an adverse review cycle and never suggests blocking the reviewer at "+width,async({page})=>{
  const {menu,button,progress,shot,proof}=await open(page,width,"research");
  await menu("Checkpoint","Review always finishes · guaranteed");
  await expect(progress.locator(".pr-status")).toHaveText("No guarantee");
  await expect(progress).toContainText("4 events · Loop to step 2 at S3");
  await expect(button("Apply to draft")).toHaveCount(0);
  await progress.locator(".pr-steps").getByRole("button",{name:/data.revise/}).click();
  await expect(progress.locator(".pr-caption")).toContainText("data.revise · External");
  await shot("loop");
  const report=await proof();
  expect(report.rank[0]).toBe(-1);
  expect(report.candidate).toBeUndefined();
});
